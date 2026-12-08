import { learnerDefinedNodeId, type ContentToken, type KnowledgeNode } from '@lenguage/core';
import { DANISH_A0_NODES } from './seed/a0-pack.ts';

export const DANISH_NODE_BY_ID = new Map<string, KnowledgeNode>(DANISH_A0_NODES.map((node) => [node.id, node]));

// Deterministic surface-form lookup and multi-word expression matcher built from the nodes.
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
      if (words.length >= 2) mweIndex.push({ phraseTokens: words, nodeId: node.id });
    }
  } else {
    for (const form of node.surfaceForms ?? []) surfaceToNodeId.set(form.toLowerCase(), node.id);
  }
}

/**
 * Pronouns told apart only by their capital letter: «I» (vosotros) against the preposition «i»,
 * and the formal «De» (usted) against «de» (ellos).
 */
const CAPITALIZED_PRONOUNS: Record<string, string> = { I: 'da:pron_i', De: 'da:pron_de_formal' };

/** Learner-side node ids for words outside the pack lexicon (imported texts). */
export const DANISH_RAW_NODE_PREFIX = 'da:raw:';

export function danishRawNodeId(surface: string): string {
  return learnerDefinedNodeId('da-DK', surface);
}

export function lookupDanishWord(word: string): KnowledgeNode | undefined {
  const id = surfaceToNodeId.get(word.normalize('NFC').toLowerCase());
  return id ? DANISH_NODE_BY_ID.get(id) : undefined;
}

export function isDanishVerb(node: KnowledgeNode | undefined): node is KnowledgeNode {
  return !!node?.partOfSpeech?.startsWith('verbo');
}

export function isDanishModal(node: KnowledgeNode | undefined): boolean {
  return node?.partOfSpeech === 'verbo modal';
}

/** A conjugated verb form of the lexicon (present or past, or any modal form). */
export function isDanishFiniteVerbForm(surface: string): boolean {
  const node = lookupDanishWord(surface);
  if (!isDanishVerb(node)) return false;
  return isDanishModal(node) || surface.toLowerCase() !== (node.surfaceForms?.[0] ?? '');
}

export function tokenizeDanishSentence(text: string): ContentToken[] {
  // Split into Danish word spans (including æøåÆØÅ) and punctuation chunks
  const parts = text.normalize('NFC').match(/[\p{L}\p{N}]+|[^\s\p{L}\p{N}]+/gu) ?? [];
  const tokens: ContentToken[] = parts.map((surface) => {
    if (!/[\p{L}\p{N}]/u.test(surface)) return { surface, isPunctuation: true };
    return { surface, nodeId: surfaceToNodeId.get(surface.toLowerCase()) };
  });

  // Tag Multi-Word Expressions (MWE chunks) across contiguous word tokens
  const wordIndices = tokens
    .map((t, idx) => ({ t, idx }))
    .filter(({ t }) => !t.isPunctuation);

  // «I» and «De» keep their capital inside a sentence; at the start, «I» followed by a verb is the
  // pronoun («I er velkomne») and otherwise the preposition («I dag…»).
  wordIndices.forEach(({ t }, position) => {
    const pronoun = CAPITALIZED_PRONOUNS[t.surface];
    if (!pronoun) return;
    const next = wordIndices[position + 1]?.t.surface;
    if (position > 0 || (t.surface === 'I' && next !== undefined && isDanishFiniteVerbForm(next))) {
      t.nodeId = pronoun;
    }
  });

  for (const mwe of mweIndex) {
    const len = mwe.phraseTokens.length;
    for (let i = 0; i <= wordIndices.length - len; i++) {
      let match = true;
      for (let j = 0; j < len; j++) {
        const token = wordIndices[i + j]!.t;
        // A capitalized pronoun never starts or continues a chunk of the lowercase word.
        if (token.surface.toLowerCase() !== mwe.phraseTokens[j] || Object.values(CAPITALIZED_PRONOUNS).includes(token.nodeId ?? '')) {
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
