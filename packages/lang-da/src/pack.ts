import type {
  AnswerCheckResult,
  ContentItem,
  ContentSentence,
  ContentToken,
  KnowledgeNode,
  LanguagePack,
  OrthographyHint,
} from '@lenguage/core';
import { DANISH_GRAMMAR_NOTES } from './grammar/notes.ts';
import { DANISH_CONTRASTS } from './phonology/contrasts.ts';
import { buildDanishDictation } from './phonology/dictation.ts';
import { DANISH_NUMBER_MODES } from './numbers/listening.ts';
import { DANISH_A0_EDGES, DANISH_A0_NODES, RAW_DANISH_A0_DIALOGUES } from './seed/a0-pack.ts';
import { danishA0AudioUrl, danishNodeAudio } from './seed/audio.ts';

// Build deterministic surface-form lookup and MWE phrase matcher from nodes
const surfaceToNodeId = new Map<string, string>();
const mweIndex: { phraseTokens: string[]; nodeId: string }[] = [];

for (const node of DANISH_A0_NODES) {
  if (node.kind === 'mwe') {
    for (const phrase of node.surfaceForms ?? [node.display]) {
      const words = phrase
        .toLowerCase()
        .replace(/[.,!?¿¡…–—]/g, '')
        .trim()
        .split(/\s+/)
        .filter(Boolean);
      if (words.length >= 2) {
        mweIndex.push({ phraseTokens: words, nodeId: node.id });
      }
    }
  } else {
    for (const form of node.surfaceForms ?? []) {
      surfaceToNodeId.set(form.toLowerCase(), node.id);
    }
  }
}

export function tokenizeDanishSentence(text: string): ContentToken[] {
  // Split into Danish word spans (including æøåÆØÅ) and punctuation chunks
  const parts = text.match(/[\p{L}\p{N}]+|[^\s\p{L}\p{N}]+/gu) ?? [];
  const tokens: ContentToken[] = parts.map((surface) => {
    const isPunct = !/[\p{L}\p{N}]/u.test(surface);
    if (isPunct) {
      return { surface, isPunctuation: true };
    }
    const lower = surface.toLowerCase();
    const nodeId = surfaceToNodeId.get(lower);
    return { surface, nodeId };
  });

  // Tag Multi-Word Expressions (MWE chunks) across contiguous word tokens
  const wordIndices = tokens
    .map((t, idx) => ({ t, idx }))
    .filter(({ t }) => !t.isPunctuation);

  for (const mwe of mweIndex) {
    const len = mwe.phraseTokens.length;
    for (let i = 0; i <= wordIndices.length - len; i++) {
      let match = true;
      for (let j = 0; j < len; j++) {
        if (wordIndices[i + j]!.t.surface.toLowerCase() !== mwe.phraseTokens[j]) {
          match = false;
          break;
        }
      }
      if (match) {
        for (let j = 0; j < len; j++) {
          const tok = tokens[wordIndices[i + j]!.idx]!;
          tok.mweIds = [...(tok.mweIds ?? []), mwe.nodeId];
        }
      }
    }
  }

  return tokens;
}

function buildSeedContents(): ContentItem[] {
  return RAW_DANISH_A0_DIALOGUES.map((raw) => ({
    id: raw.id,
    languageId: 'da-DK',
    sourceType: 'seed_dialogue',
    title: raw.title,
    subtitleEs: raw.subtitleEs,
    levelBand: raw.levelBand,
    estimatedMinutes: raw.estimatedMinutes,
    seedNodeIds: raw.seedNodeIds,
    reflectionPromptEs: raw.reflectionPromptEs,
    sentences: raw.sentences.map((s, idx) => ({
      id: `${raw.id}-s${idx + 1}`,
      idx,
      text: s.text,
      translationEs: s.translationEs,
      audioUrl: danishA0AudioUrl(`${raw.id}-s${idx + 1}`),
      slowAudioUrl: danishA0AudioUrl(`${raw.id}-s${idx + 1}-careful`),
      tokens: tokenizeDanishSentence(s.text),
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
  seedContents,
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
    },
    {
      id: 'da-pd1',
      label: 'Prøve i Dansk 1',
      cefr: 'A2 / B1 oral',
      targetKnownNodes: 1000,
      descriptionEs: 'Comprensión cotidiana y lectura de noticias fáciles (DR Ligetil).',
    },
    {
      id: 'da-pd2',
      label: 'Prøve i Dansk 2',
      cefr: 'B1 / B1+',
      targetKnownNodes: 2000,
      descriptionEs: 'Podcasts como Dansk i ørerne y conversaciones cotidianas con nativos.',
    },
    {
      id: 'da-pd3',
      label: 'Prøve i Dansk 3',
      cefr: 'B2',
      targetKnownNodes: 3500,
      descriptionEs: 'Meta oficial para trabajar/estudiar plenamente en Dinamarca.',
    },
  ],

  normalizeAnswer(input: string): string {
    return input
      .trim()
      .toLowerCase()
      .replace(/[.,!?¿¡"«»]/g, '')
      .replace(/\s+/g, ' ');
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

  tokenizeImportedText(
    title: string,
    rawText: string,
    options?: { subtitleEs?: string; sourceUrl?: string }
  ): ContentItem {
    const id = `da-import-${Date.now().toString(36)}`;
    const rawSentences = rawText
      .replace(/\r\n/g, '\n')
      .split(/(?<=[.!?])\s+|\n+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0);

    const sentences: ContentSentence[] = rawSentences.map((text, idx) => ({
      id: `${id}-s${idx + 1}`,
      idx,
      text,
      translationEs: 'Texto importado (toca palabras o frases para consultar)',
      tokens: tokenizeDanishSentence(text),
    }));

    const wordCount = rawText.split(/\s+/).filter(Boolean).length;
    return {
      id,
      languageId: 'da-DK',
      sourceType: 'imported_article',
      title: title.trim() || 'Texto danés importado',
      subtitleEs: options?.subtitleEs?.trim() || 'Artículo importado',
      levelBand: 'A2',
      estimatedMinutes: Math.max(2, Math.round(wordCount / 90)),
      sentences,
      sourceUrl: options?.sourceUrl,
      createdAt: new Date().toISOString(),
    };
  },
};
