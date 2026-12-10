import type {
  AnswerCheckResult,
  ContentItem,
  ImportTextOptions,
  KnowledgeNode,
  LanguagePack,
  OrthographyHint,
} from '@lenguage/core';
import { DANISH_COURSE_MODULES, danishCourseTokenAudioUrl } from './course/curriculum.ts';
import { DANISH_EXAM_TASKS } from './exam/tasks.ts';
import { DANISH_GRAMMAR_NOTES } from './grammar/notes.ts';
import { explainDanishInContext } from './grammar/tutor.ts';
import { buildDanishImportedContent } from './import/text.ts';
import { DANISH_MISSIONS } from './missions/bakery.ts';
import { DANISH_SITUATIONS } from './missions/situations.ts';
import { DANISH_TRANSFER_PROMPTS_ES, danishWritingHints } from './production/hints.ts';
import { DANISH_FIRST_TASK } from './onboarding.ts';
import { tokenizeDanishSentence } from './lexicon.ts';
import { reviewDanishWriting } from './production/review.ts';
import { DANISH_CONTRASTS } from './phonology/contrasts.ts';
import { buildDanishDictation } from './phonology/dictation.ts';
import { DANISH_NUMBER_MODES } from './numbers/listening.ts';
import { DANISH_A0_EDGES, DANISH_A0_NODES, DANISH_SEED_PROPER_NAMES, RAW_DANISH_A0_DIALOGUES } from './seed/a0-pack.ts';
import { danishA0AudioUrl, danishNodeAudio } from './seed/audio.ts';

export { tokenizeDanishSentence };

function buildSeedContents(): ContentItem[] {
  return RAW_DANISH_A0_DIALOGUES.map((raw) => ({
    id: raw.id,
    languageId: 'da-DK',
    sourceType: raw.sourceType ?? 'seed_dialogue',
    ...(raw.seriesId ? { seriesId: raw.seriesId } : {}),
    ...(raw.episodeNumber ? { episodeNumber: raw.episodeNumber } : {}),
    title: raw.title,
    subtitleEs: raw.subtitleEs,
    levelBand: raw.levelBand,
    estimatedMinutes: raw.estimatedMinutes,
    seedNodeIds: raw.seedNodeIds,
    reflectionPromptEs: raw.reflectionPromptEs,
    gistQuestions: raw.gistQuestions,
    sentences: raw.sentences.map((s, idx) => ({
      id: `${raw.id}-s${idx + 1}`,
      idx,
      text: s.text,
      translationEs: s.translationEs,
      audioUrl: danishA0AudioUrl(`${raw.id}-s${idx + 1}`),
      slowAudioUrl: danishA0AudioUrl(`${raw.id}-s${idx + 1}-careful`),
      ...(s.reductionNoteEs ? { reductionNoteEs: s.reductionNoteEs } : {}),
      ...(s.essentialNodeIds ? { essentialNodeIds: s.essentialNodeIds } : {}),
      // Names keep no node: they are shown as names and left out of coverage.
      tokens: tokenizeDanishSentence(s.text).map((token) =>
        !token.nodeId && !token.isPunctuation && DANISH_SEED_PROPER_NAMES[token.surface] ? { ...token, isNonLexical: true } : token
      ),
    })),
  }));
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i]![0] = i;
  for (let j = 0; j <= n; j++) dp[0]![j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i]![j] = Math.min(
        dp[i - 1]![j]! + 1,
        dp[i]![j - 1]! + 1,
        dp[i - 1]![j - 1]! + cost
      );
    }
  }
  return dp[m]![n]!;
}

function replaceDanishDigraphs(s: string): string {
  return s.replace(/ae/g, 'æ').replace(/oe/g, 'ø').replace(/aa/g, 'å');
}

const seedContents = buildSeedContents();

export const danishPack: LanguagePack = {
  id: 'da-DK',
  name: 'Danés',
  nativeName: 'Dansk',
  bcp47SpeechTag: 'da-DK',
  specialChars: ['æ', 'ø', 'å'],
  speechConfig: {
    defaultSpeeds: [0.7, 0.8, 0.9, 1.0],
    supportsDualRegister: true,
  },
  // «Fachadas de Copenhague» encapsulated as the Danish LanguagePack theme
  theme: {
    name: 'Fachadas de Copenhague',
    background: '#FBFAF6',
    surface: '#FFFFFF',
    ink: '#251A15',
    muted: '#62554F',
    border: '#E0DED8',
    accentWarm: '#FBEEC9',
    strandColors: {
      input: '#2C56A8',   // cobalto
      study: '#2A9F9A',   // verde azulado
      output: '#C74D38',  // ladrillo
      fluency: '#F7C243', // ocre
    },
  },
  nodes: DANISH_A0_NODES.map((node) => ({ ...node, audioUrl: danishNodeAudio(node).url })),
  edges: DANISH_A0_EDGES,
  grammarNotes: DANISH_GRAMMAR_NOTES,
  contrasts: DANISH_CONTRASTS,
  properNames: DANISH_SEED_PROPER_NAMES,
  seedContents,
  course: DANISH_COURSE_MODULES,
  courseTokenAudioUrl: danishCourseTokenAudioUrl,
  missions: DANISH_MISSIONS,
  situations: DANISH_SITUATIONS,
  examTasks: DANISH_EXAM_TASKS,
  firstTask: DANISH_FIRST_TASK,
  transferPromptsEs: DANISH_TRANSFER_PROMPTS_ES,
  listeningLab: {
    dictation: buildDanishDictation(seedContents),
    numberModes: DANISH_NUMBER_MODES,
  },
  milestones: [
    {
      id: 'da-a0',
      label: 'Arranque A0',
      cefr: 'A0 → A1',
      targetKnownNodes: 300,
      descriptionEs: 'Supervivencia diaria en Copenhague y calibración del oído (stød, vocales, blødt d).',
      canDoEs: [
        'Saludar, presentarte y decir de dónde eres.',
        'Pedir en una panadería o un café y entender el precio.',
        'Entender horas, precios y números hasta 99.',
      ],
    },
    {
      id: 'da-pd1',
      label: 'Prøve i Dansk 1',
      cefr: 'A1 escrito · A2+ oral',
      targetKnownNodes: 1000,
      descriptionEs: 'Lectura y escritura de textos cotidianos breves y una conversación sobre un tema conocido.',
      levels: [
        { partEs: 'Lectura y escritura', cefr: 'A1' },
        { partEs: 'Oral', cefr: 'A2+' },
      ],
      canDoEs: [
        'Encontrar datos concretos en anuncios, avisos y textos cortos.',
        'Elegir la respuesta adecuada a un SMS.',
        'Rellenar un formulario con tus datos.',
        'Escribir unas 40 palabras sobre un tema cotidiano y una nota breve.',
        'Presentar un tema que conoces y responder a las preguntas del examinador.',
      ],
      sourceUrl: 'https://danskogproever.dk/borger/danskproever/om-proeve-i-dansk-1-og-krav-til-at-bestaa/',
      reviewedOn: '2026-12-10',
    },
    {
      id: 'da-pd2',
      label: 'Prøve i Dansk 2',
      cefr: 'B1 escrito · B1+ oral',
      targetKnownNodes: 2000,
      descriptionEs: 'Textos de la vida diaria y laboral y una conversación con otra persona.',
      levels: [
        { partEs: 'Lectura y escritura', cefr: 'B1' },
        { partEs: 'Oral', cefr: 'B1+' },
      ],
      canDoEs: [
        'Encontrar información en listados, anuncios y textos de 300 a 550 palabras.',
        'Escribir una queja, una solicitud o un correo personal de al menos 100 palabras.',
        'Describir una imagen y conversar sobre ella con otro candidato.',
      ],
      sourceUrl: 'https://danskogproever.dk/borger/danskproever/om-proeve-i-dansk-2-og-krav-til-at-bestaa/',
      reviewedOn: '2026-12-10',
    },
    {
      id: 'da-pd3',
      label: 'Prøve i Dansk 3',
      cefr: 'B2',
      targetKnownNodes: 3500,
      descriptionEs: 'Meta oficial para trabajar o estudiar plenamente en Dinamarca.',
      levels: [
        { partEs: 'Lectura y escritura', cefr: 'B2' },
        { partEs: 'Oral', cefr: 'B2' },
      ],
      canDoEs: [
        'Localizar datos en una colección de textos usando su índice.',
        'Escribir al menos 200 palabras comentando un gráfico o tus experiencias, con ventajas e inconvenientes.',
        'Presentar un tema preparado y responder a preguntas sobre un tema sin preparar.',
      ],
      sourceUrl: 'https://danskogproever.dk/borger/danskproever/om-proeve-i-dansk-3-indhold-og-bedoemmelse/',
      reviewedOn: '2026-12-10',
    },
  ],

  normalizeAnswer(input: string): string {
    return input
      .normalize('NFC')
      .toLowerCase()
      .replace(/\.{3}|[….,!?¿¡"«»“”'’:;]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  },

  checkTypedAnswer(input: string, expected: string): AnswerCheckResult {
    const cleanIn = this.normalizeAnswer(input);
    const cleanExp = this.normalizeAnswer(expected);

    if (cleanIn === cleanExp) {
      return { isExact: true, isAccepted: true, usedFallbackDigraph: false, distance: 0 };
    }

    const digraphConverted = replaceDanishDigraphs(cleanIn);
    if (digraphConverted === cleanExp) {
      return {
        isExact: false,
        isAccepted: true,
        usedFallbackDigraph: true,
        distance: 0,
        feedbackEs: `Aceptado con dígrafo; la grafía exacta es «${expected}».`,
      };
    }

    const dist = levenshtein(digraphConverted, cleanExp);
    const allowedDist = cleanExp.length >= 5 ? 1 : 0;
    if (dist <= allowedDist) {
      return {
        isExact: false,
        isAccepted: true,
        usedFallbackDigraph: digraphConverted !== cleanIn,
        distance: dist,
        feedbackEs: `Pequeña errata aceptada. Forma exacta: «${expected}».`,
      };
    }

    return {
      isExact: false,
      isAccepted: false,
      usedFallbackDigraph: false,
      distance: dist,
      feedbackEs: `Esperado: «${expected}».`,
    };
  },

  explainOrthography(node: KnowledgeNode): OrthographyHint[] {
    return node.orthographyHints ?? [];
  },

  tokenizeSentence(text: string) {
    return tokenizeDanishSentence(text);
  },

  tokenizeImportedText(title: string, rawText: string, options?: ImportTextOptions): ContentItem {
    return buildDanishImportedContent(title, rawText, options);
  },

  reviewWriting(response: string) {
    return reviewDanishWriting(response);
  },

  writingHints(kind) {
    return danishWritingHints(kind);
  },

  explainInContext(input) {
    return explainDanishInContext(input);
  },
};
