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
