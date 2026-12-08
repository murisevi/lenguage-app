import { z } from 'zod';
import {
  findReinforcementNodes,
  type ContextExplanation,
  type FeedbackProvider,
  type LanguagePack,
  type ParsedTutorExplainRequest,
  type ParsedWritingFeedbackRequest,
  type TutorExplanation,
  type WritingFeedback,
  type WritingIssue,
} from '@lenguage/core';

/**
 * Live language-model calls for writing feedback and the contextual tutor. Gemini, Anthropic and
 * OpenAI are tried in that order when their keys are set; every answer is validated before use,
 * and the language pack's offline rules answer when no provider is configured or all fail.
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
  timeoutMs?: number;
}

type JsonSchema = Record<string, unknown>;
type ProviderCall = (system: string, user: string, schema: JsonSchema) => Promise<unknown>;

const ISSUE_KINDS = ['word_order', 'gender', 'inflection', 'spelling', 'vocabulary', 'naturalness', 'other'] as const;

function providers({ env = process.env as AiEnvironment, fetchImpl = fetch, timeoutMs = 20_000 }: AiOptions): [Exclude<FeedbackProvider, 'local_heuristic'>, ProviderCall][] {
  const post = async (url: string, headers: Record<string, string>, body: unknown) => {
    const res = await fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) throw new Error(`${url} answered ${res.status}`);
    return (await res.json()) as unknown;
  };
  const list: [Exclude<FeedbackProvider, 'local_heuristic'>, ProviderCall][] = [];

  if (env.GEMINI_API_KEY) {
    const key = env.GEMINI_API_KEY;
    const model = env.GEMINI_MODEL || 'gemini-2.5-flash';
    list.push(['gemini', async (system, user) => {
      const data = (await post(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        { 'x-goog-api-key': key },
        {
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: 'user', parts: [{ text: user }] }],
          // The prompt lists the keys and every answer is validated, so a schema is not sent here.
          generationConfig: { responseMimeType: 'application/json', temperature: 0.2 },
        }
      )) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
      return JSON.parse(data.candidates?.[0]?.content?.parts?.[0]?.text ?? '');
    }]);
  }

  if (env.ANTHROPIC_API_KEY) {
    const key = env.ANTHROPIC_API_KEY;
    const model = env.ANTHROPIC_MODEL || 'claude-haiku-5-5';
    list.push(['anthropic', async (system, user, schema) => {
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
        }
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
    const model = env.OPENAI_MODEL || 'gpt-4o-mini';
    list.push(['openai', async (system, user, schema) => {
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
        }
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
  for (const [provider, call] of providers(options)) {
    try {
      const value = parse(await call(system, user, schema));
      if (value !== undefined) return { provider, value };
    } catch {
      // Try the next provider, then the offline rules.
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
  correctedText: z.string().min(1),
  naturalAlternative: z.string(),
  explanation: z.string().min(1),
  isCorrect: z.boolean(),
  issues: z.array(z.object({
    kind: z.enum(ISSUE_KINDS),
    original: z.string(),
    correction: z.string(),
    noteEs: z.string(),
  })).max(8),
  grammarNoteIds: z.array(z.string()).max(6),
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
  const explanation = review.issues.length
    ? review.issues.map((issue) => issue.noteEs).join(' ')
    : 'No encontré errores de orden V2, género en/et, presente ni æ/ø/å. La revisión local solo cubre esas reglas; con un proveedor de IA configurado recibirás una corrección completa.';
  return {
    correctedText: review.correctedText,
    explanation: [explanation, ...review.tips].join(' '),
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
  return { ...base, reinforceNodeIds };
}

// ============================================================================
// Contextual tutor
// ============================================================================

const ModelExplanationSchema = z.object({
  structure: z.string(),
  explanation: z.string().min(1),
  grammarNoteIds: z.array(z.string()).max(4),
  examples: z.array(z.object({ target: z.string(), translationEs: z.string() })).max(3),
});

const EXPLANATION_JSON_SCHEMA = strictObject({
  structure: { type: 'string' },
  explanation: { type: 'string' },
  grammarNoteIds: { type: 'array', items: { type: 'string' } },
  examples: { type: 'array', items: strictObject({ target: { type: 'string' }, translationEs: { type: 'string' } }) },
});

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
  if (!live) return { ...local, provider: 'local_heuristic' };
  const knownNotes = new Set(pack?.grammarNotes.map((note) => note.id));
  return {
    focus: local.focus,
    structure: live.value.structure.trim() || local.structure,
    explanation: live.value.explanation.trim(),
    grammarNoteIds: [...new Set(live.value.grammarNoteIds.filter((id) => knownNotes.has(id)))],
    examples: live.value.examples.slice(0, 2),
    provider: live.provider,
  };
}
