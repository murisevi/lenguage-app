import { z } from 'zod';
import {
  findReinforcementNodes,
  TranslateResponseSchema,
  TutorExplanationSchema,
  WritingFeedbackSchema,
  type ContextExplanation,
  type FeedbackProvider,
  type LanguagePack,
  type ParsedTranslateRequest,
  type ParsedTutorExplainRequest,
  type ParsedWritingFeedbackRequest,
  type TranslateResponse,
  type TutorExplanation,
  type WritingFeedback,
  type WritingIssue,
} from '@lenguage/core';

/**
 * Live language-model calls for writing feedback, the contextual tutor and sentence translation.
 * Gemini, Anthropic and OpenAI are tried in that order when their keys are set; every answer is
 * clamped to the contract limits and validated before use, and the language pack's offline rules
 * answer feedback/tutor requests when no provider is configured or all fail.
 */
export interface AiEnvironment {
  GEMINI_API_KEY?: string;
  GEMINI_MODEL?: string;
  ANTHROPIC_API_KEY?: string;
  ANTHROPIC_MODEL?: string;
  OPENAI_API_KEY?: string;
  OPENAI_MODEL?: string;
}

export interface AiOptions {
  env?: AiEnvironment;
  fetchImpl?: typeof fetch;
  /** Per-provider request timeout in ms (default 12_000). */
  timeoutMs?: number;
  /** Total request budget across fallback providers in ms (default 25_000). */
  totalBudgetMs?: number;
}

export const DEFAULT_PROVIDER_TIMEOUT_MS = 12_000;
export const DEFAULT_TOTAL_BUDGET_MS = 25_000;

export const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';
export const DEFAULT_ANTHROPIC_MODEL = 'claude-haiku-5-5';
export const DEFAULT_OPENAI_MODEL = 'gpt-4o-mini';

type JsonSchema = Record<string, unknown>;
type ProviderCall = (system: string, user: string, schema: JsonSchema, timeoutMs: number) => Promise<unknown>;

const ISSUE_KINDS = ['word_order', 'gender', 'inflection', 'spelling', 'vocabulary', 'naturalness', 'other'] as const;

function clampText(text: string, max: number): string {
  const trimmed = text.trim();
  if (trimmed.length <= max) return trimmed;
  if (max <= 1) return trimmed.slice(0, max);
  return `${trimmed.slice(0, max - 1).trimEnd()}…`;
}

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new DOMException('AI provider request timed out', 'TimeoutError')), ms);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

function providers({
  env = process.env as AiEnvironment,
  fetchImpl = fetch,
}: AiOptions): [Exclude<FeedbackProvider, 'local_heuristic'>, ProviderCall][] {
  const post = async (url: string, headers: Record<string, string>, body: unknown, timeoutMs: number) => {
    const attemptDeadline = Date.now() + timeoutMs;
    const res = await withTimeout(
      fetchImpl(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      }),
      timeoutMs
    );
    if (!res.ok) throw new Error(`${url} answered ${res.status}`);
    const remaining = Math.max(1, attemptDeadline - Date.now());
    return (await withTimeout(res.json(), remaining)) as unknown;
  };
  const list: [Exclude<FeedbackProvider, 'local_heuristic'>, ProviderCall][] = [];

  if (env.GEMINI_API_KEY) {
    const key = env.GEMINI_API_KEY;
    const model = env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL;
    list.push(['gemini', async (system, user, _schema, timeoutMs) => {
      const data = (await post(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        { 'x-goog-api-key': key },
        {
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: 'user', parts: [{ text: user }] }],
          // The prompt lists the keys and every answer is validated, so a schema is not sent here.
          generationConfig: { responseMimeType: 'application/json', temperature: 0.2 },
        },
        timeoutMs
      )) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
      return JSON.parse(data.candidates?.[0]?.content?.parts?.[0]?.text ?? '');
    }]);
  }

  if (env.ANTHROPIC_API_KEY) {
    const key = env.ANTHROPIC_API_KEY;
    const model = env.ANTHROPIC_MODEL || DEFAULT_ANTHROPIC_MODEL;
    list.push(['anthropic', async (system, user, schema, timeoutMs) => {
      const data = (await post(
        'https://api.anthropic.com/v1/messages',
        { 'x-api-key': key, 'anthropic-version': '2026-10-21' },
        {
          model,
          max_tokens: 16000,
          // Short corrections: low effort keeps latency down; the JSON schema guarantees the shape.
          output_config: { effort: 'low', format: { type: 'json_schema', schema } },
          system,
          messages: [{ role: 'user', content: user }],
        },
        timeoutMs
      )) as { stop_reason?: string; content?: { type: string; text?: string }[] };
      if (data.stop_reason === 'refusal' || data.stop_reason === 'max_tokens') {
        throw new Error(`Anthropic stopped with ${data.stop_reason}`);
      }
      const text = data.content?.find((block) => block.type === 'text')?.text ?? '';
      return JSON.parse(text);
    }]);
  }

  if (env.OPENAI_API_KEY) {
    const key = env.OPENAI_API_KEY;
    const model = env.OPENAI_MODEL || DEFAULT_OPENAI_MODEL;
    list.push(['openai', async (system, user, schema, timeoutMs) => {
      const data = (await post(
        'https://api.openai.com/v1/chat/completions',
        { Authorization: `Bearer ${key}` },
        {
          model,
          response_format: { type: 'json_schema', json_schema: { name: 'answer', strict: true, schema } },
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: user },
          ],
        },
        timeoutMs
      )) as { choices?: { message?: { content?: string } }[] };
      return JSON.parse(data.choices?.[0]?.message?.content ?? '');
    }]);
  }
  return list;
}

async function firstValid<T>(
  options: AiOptions,
  system: string,
  user: string,
  schema: JsonSchema,
  parse: (value: unknown) => T | undefined
): Promise<{ provider: Exclude<FeedbackProvider, 'local_heuristic'>; value: T } | undefined> {
  const perProviderTimeout = Math.max(1, options.timeoutMs ?? DEFAULT_PROVIDER_TIMEOUT_MS);
  const totalBudget = Math.max(1, options.totalBudgetMs ?? DEFAULT_TOTAL_BUDGET_MS);
  const deadline = Date.now() + totalBudget;

  for (const [provider, call] of providers(options)) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) break;
    const attemptTimeout = Math.min(perProviderTimeout, remaining);
    try {
      const value = parse(await call(system, user, schema, attemptTimeout));
      if (value !== undefined) return { provider, value };
    } catch {
      // Try the next provider within the remaining budget, then fall back.
    }
  }
  return undefined;
}

const strictObject = (properties: Record<string, JsonSchema>): JsonSchema => ({
  type: 'object',
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});

function grammarCatalog(pack: LanguagePack | undefined): string {
  return pack?.grammarNotes.map((note) => `- ${note.id}: ${note.titleEs}`).join('\n') ?? '';
}

// ============================================================================
// Writing feedback
// ============================================================================

const ModelFeedbackSchema = z.object({
  correctedText: z.string().trim().min(1),
  naturalAlternative: z.string().optional().default(''),
  explanation: z.string().trim().min(1),
  isCorrect: z.boolean(),
  issues: z.array(z.object({
    kind: z.enum(ISSUE_KINDS),
    original: z.string(),
    correction: z.string(),
    noteEs: z.string(),
  })),
  grammarNoteIds: z.array(z.string()),
});

const FEEDBACK_JSON_SCHEMA = strictObject({
  correctedText: { type: 'string' },
  naturalAlternative: { type: 'string' },
  explanation: { type: 'string' },
  isCorrect: { type: 'boolean' },
  issues: {
    type: 'array',
    items: strictObject({
      kind: { type: 'string', enum: [...ISSUE_KINDS] },
      original: { type: 'string' },
      correction: { type: 'string' },
      noteEs: { type: 'string' },
    }),
  },
  grammarNoteIds: { type: 'array', items: { type: 'string' } },
});

function clampWritingFeedback(feedback: WritingFeedback): WritingFeedback {
  const correctedText = clampText(feedback.correctedText, 4000);
  const altCandidate = feedback.naturalAlternative ? clampText(feedback.naturalAlternative, 4000) : '';
  const naturalAlternative = altCandidate && altCandidate !== correctedText ? altCandidate : undefined;
  const issues: WritingIssue[] = feedback.issues.slice(0, 12).map((issue) => ({
    kind: issue.kind,
    original: clampText(issue.original, 400),
    correction: clampText(issue.correction, 400),
    noteEs: clampText(issue.noteEs, 600),
  }));
  const reinforceNodeIds = [...new Set(feedback.reinforceNodeIds.map((id) => id.trim()).filter(Boolean))].slice(0, 12);
  const grammarNoteIds = [...new Set(feedback.grammarNoteIds.map((id) => id.trim()).filter(Boolean))].slice(0, 12);

  return WritingFeedbackSchema.parse({
    correctedText,
    ...(naturalAlternative ? { naturalAlternative } : {}),
    explanation: clampText(feedback.explanation, 2000),
    isCorrect: feedback.isCorrect,
    issues,
    reinforceNodeIds,
    grammarNoteIds,
    provider: feedback.provider,
  });
}

function feedbackPrompts(req: ParsedWritingFeedbackRequest, pack: LanguagePack | undefined) {
  const language = pack ? `${pack.name} (${pack.id})` : req.languageId;
  const explain = req.explanationLanguage === 'es' ? 'español' : 'inglés';
  const system = [
    `Eres un tutor de ${language} para un estudiante hispanohablante de nivel A0–A1.`,
    'Corrige su respuesta escrita con precisión y brevedad. Responde solo con un objeto JSON con estas claves:',
    '- correctedText: la respuesta con los errores corregidos y el mínimo de cambios; si ya es correcta, cópiala igual.',
    '- naturalAlternative: cómo lo diría un nativo, o cadena vacía si coincide con correctedText.',
    `- explanation: 1–3 frases en ${explain} sobre el error más importante; si no hay errores, una frase de confirmación.`,
    `- issues: un elemento por error real (original, corrección y nota en ${explain}); vacío si es correcta. No cuentes como error una alternativa de estilo.`,
    '- isCorrect: true solo si no hay errores.',
    '- grammarNoteIds: los identificadores de esta lista que expliquen los errores (ninguno si no aplica):',
    grammarCatalog(pack),
  ].join('\n');
  const user = [
    `Consigna: ${req.prompt}`,
    req.contextText ? `Texto de referencia: ${req.contextText}` : '',
    `Respuesta del estudiante: ${req.learnerResponse}`,
  ].filter(Boolean).join('\n');
  return { system, user };
}

function localFeedback(req: ParsedWritingFeedbackRequest, pack: LanguagePack | undefined): Omit<WritingFeedback, 'reinforceNodeIds'> {
  const review = pack?.reviewWriting?.(req.learnerResponse);
  if (!review) {
    return {
      correctedText: req.learnerResponse.trim(),
      explanation: 'Respuesta guardada. Este idioma todavía no tiene revisión local y no hay un proveedor de IA configurado.',
      isCorrect: false,
      issues: [],
      grammarNoteIds: [],
      provider: 'local_heuristic',
    };
  }
  const explanation = review.explanation?.trim()
    ? review.explanation.trim()
    : [
        review.issues.length
          ? `Se detectaron ${review.issues.length} ajustes en las reglas locales. Revisa el detalle debajo.`
          : 'No se encontraron errores en las reglas revisadas (orden V2, género en/et, presente y grafía æ/ø/å). La revisión local solo cubre esas reglas.',
        ...review.tips,
      ]
        .filter(Boolean)
        .join(' ');
  return {
    correctedText: review.correctedText,
    explanation,
    isCorrect: review.issues.length === 0,
    issues: review.issues,
    grammarNoteIds: review.grammarNoteIds,
    provider: 'local_heuristic',
  };
}

export async function generateWritingFeedback(
  req: ParsedWritingFeedbackRequest,
  pack: LanguagePack | undefined,
  options: AiOptions = {}
): Promise<WritingFeedback> {
  const { system, user } = feedbackPrompts(req, pack);
  const knownNotes = new Set(pack?.grammarNotes.map((note) => note.id));
  const live = await firstValid(options, system, user, FEEDBACK_JSON_SCHEMA, (value) => ModelFeedbackSchema.safeParse(value).data);
  const base: Omit<WritingFeedback, 'reinforceNodeIds'> = live
    ? {
        correctedText: live.value.correctedText.trim(),
        naturalAlternative: live.value.naturalAlternative.trim() && live.value.naturalAlternative.trim() !== live.value.correctedText.trim()
          ? live.value.naturalAlternative.trim()
          : undefined,
        explanation: live.value.explanation.trim(),
        isCorrect: live.value.isCorrect && live.value.issues.length === 0,
        issues: live.value.issues as WritingIssue[],
        grammarNoteIds: [...new Set(live.value.grammarNoteIds.filter((id) => knownNotes.has(id)))],
        provider: live.provider,
      }
    : localFeedback(req, pack);
  const reinforceNodeIds = pack
    ? findReinforcementNodes((text) => pack.tokenizeSentence(text), req.learnerResponse, base.correctedText, base.issues)
    : [];
  return clampWritingFeedback({ ...base, reinforceNodeIds });
}

// ============================================================================
// Contextual tutor
// ============================================================================

const ModelExplanationSchema = z.object({
  structure: z.string().optional().default(''),
  explanation: z.string().trim().min(1),
  grammarNoteIds: z.array(z.string()),
  examples: z.array(z.object({ target: z.string(), translationEs: z.string() })),
});

const EXPLANATION_JSON_SCHEMA = strictObject({
  structure: { type: 'string' },
  explanation: { type: 'string' },
  grammarNoteIds: { type: 'array', items: { type: 'string' } },
  examples: { type: 'array', items: strictObject({ target: { type: 'string' }, translationEs: { type: 'string' } }) },
});

function clampTutorExplanation(exp: TutorExplanation): TutorExplanation {
  const structure = exp.structure ? clampText(exp.structure, 200) : undefined;
  return TutorExplanationSchema.parse({
    focus: clampText(exp.focus, 200),
    ...(structure ? { structure } : {}),
    explanation: clampText(exp.explanation, 2500),
    grammarNoteIds: [...new Set(exp.grammarNoteIds.map((id) => id.trim()).filter(Boolean))].slice(0, 8),
    examples: exp.examples.slice(0, 4).map((example) => ({
      target: clampText(example.target, 500),
      translationEs: clampText(example.translationEs, 500),
    })),
    provider: exp.provider,
  });
}

function localExplanation(req: ParsedTutorExplainRequest, pack: LanguagePack | undefined): ContextExplanation {
  return pack?.explainInContext?.(req) ?? {
    focus: req.focus,
    explanation: 'Este idioma todavía no tiene un tutor local y no hay un proveedor de IA configurado.',
    grammarNoteIds: [],
    examples: [],
  };
}

export async function explainInContext(
  req: ParsedTutorExplainRequest,
  pack: LanguagePack | undefined,
  options: AiOptions = {}
): Promise<TutorExplanation> {
  const local = localExplanation(req, pack);
  const explain = req.explanationLanguage === 'es' ? 'español' : 'inglés';
  const system = [
    `Eres un tutor de ${pack ? pack.name : req.languageId} para un estudiante hispanohablante de nivel A0–A1.`,
    `Explica en ${explain}, en 2–4 frases claras, por qué en la frase aparece el fragmento indicado con esa forma o en esa posición.`,
    'Céntrate en esa frase concreta; no des una lección general. Si el análisis local es correcto, apóyate en él; si es incompleto o erróneo, corrígelo.',
    'Responde solo con un objeto JSON con estas claves:',
    '- explanation: la explicación.',
    '- structure: nombre breve de la estructura (por ejemplo «Regla V2: inversión sujeto–verbo»).',
    '- examples: 0–2 ejemplos cortos y distintos de la frase, con traducción.',
    '- grammarNoteIds: identificadores de esta lista que correspondan (ninguno si no aplica):',
    grammarCatalog(pack),
  ].join('\n');
  const user = [
    `Frase: ${req.sentence}`,
    req.translationEs ? `Traducción: ${req.translationEs}` : '',
    `Fragmento: ${req.focus}`,
    req.question ? `Pregunta del estudiante: ${req.question}` : '',
    `Análisis local: ${local.explanation}`,
  ].filter(Boolean).join('\n');

  const live = await firstValid(options, system, user, EXPLANATION_JSON_SCHEMA, (value) => ModelExplanationSchema.safeParse(value).data);
  if (!live) return clampTutorExplanation({ ...local, provider: 'local_heuristic' });
  const knownNotes = new Set(pack?.grammarNotes.map((note) => note.id));
  return clampTutorExplanation({
    focus: local.focus,
    structure: live.value.structure.trim() || local.structure,
    explanation: live.value.explanation.trim(),
    grammarNoteIds: [...new Set(live.value.grammarNoteIds.filter((id) => knownNotes.has(id)))],
    examples: live.value.examples.slice(0, 2),
    provider: live.provider,
  });
}

// ============================================================================
// Sentence translation (QA-44)
// ============================================================================

const ModelTranslationsSchema = z.object({
  translations: z.array(z.string()),
});

const TRANSLATIONS_JSON_SCHEMA = strictObject({
  translations: {
    type: 'array',
    items: { type: 'string' },
  },
});

export async function translateSentences(
  req: ParsedTranslateRequest,
  pack?: LanguagePack,
  options: AiOptions = {}
): Promise<TranslateResponse | null> {
  const sourceLang = pack ? `${pack.name} (${pack.id})` : req.languageId;
  const targetLang = req.targetLanguage === 'es' ? 'español' : 'inglés';
  const system = [
    `Eres un traductor preciso de ${sourceLang} a ${targetLang} para un estudiante de idiomas.`,
    `Traduce cada frase del array de entrada a un ${targetLang} natural y fiel al original.`,
    'Responde solo con un objeto JSON con la clave "translations": un array de cadenas con exactamente la misma longitud y el mismo orden que el array "sentences" de entrada.',
    'No omitas, fusiones ni dividas frases.',
  ].join('\n');
  const user = JSON.stringify({ sentences: req.sentences });

  const live = await firstValid(options, system, user, TRANSLATIONS_JSON_SCHEMA, (value) => {
    const parsed = ModelTranslationsSchema.safeParse(value);
    if (!parsed.success || parsed.data.translations.length !== req.sentences.length) return undefined;
    return parsed.data.translations.map((item) => clampText(item, 1500));
  });
  if (!live) return null;
  return TranslateResponseSchema.parse({
    translations: live.value,
    provider: live.provider,
  });
}
