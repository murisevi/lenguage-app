import type { ContentToken, NodeId, WritingIssue } from '../domain/types.ts';
import { isLearnerDefinedNodeId } from '../utils/id.ts';

function tokenKey(token: ContentToken): string {
  return token.surface.normalize('NFC').toLowerCase();
}

function nodesOfToken(token: ContentToken): NodeId[] {
  return [
    ...(token.nodeId && !token.isNonLexical ? [token.nodeId] : []),
    ...(token.mweIds ?? []),
  ];
}

const normalize = (text: string) => text.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/**
 * Returns the tokens in `correction` that do not have a matching unchanged occurrence in `original`
 * (multiset token difference), so unchanged context words like «jeg» in «Jeg hedde → Jeg hedder»
 * are excluded from reinforcement suggestions.
 */
function changedTokens(
  tokenize: (text: string) => ContentToken[],
  original: string,
  correction: string
): ContentToken[] {
  const originalCounts = new Map<string, number>();
  for (const token of tokenize(original)) {
    if (token.isPunctuation) continue;
    const key = tokenKey(token);
    originalCounts.set(key, (originalCounts.get(key) ?? 0) + 1);
  }

  const diff: ContentToken[] = [];
  for (const token of tokenize(correction)) {
    if (token.isPunctuation) continue;
    const key = tokenKey(token);
    const remaining = originalCounts.get(key) ?? 0;
    if (remaining > 0) {
      originalCounts.set(key, remaining - 1);
    } else {
      diff.push(token);
    }
  }
  return diff;
}

/**
 * Pack nodes worth reinforcing after a correction: only the words and expressions that changed
 * between each issue's original and corrected fragment. When a provider rewrites the text without
 * listing issues, the diff between `learnerText` and `correctedText` is used instead.
 * Learner-defined nodes for unknown words are skipped (`:raw:` ids).
 */
export function findReinforcementNodes(
  tokenize: (text: string) => ContentToken[],
  learnerText: string,
  correctedText: string,
  issues: readonly WritingIssue[],
  max = 6
): NodeId[] {
  const pairs: { original: string; correction: string }[] = issues
    .filter((issue) => issue.correction.trim().length > 0)
    .map((issue) => ({ original: issue.original, correction: issue.correction }));

  if (!pairs.length && normalize(correctedText) !== normalize(learnerText)) {
    pairs.push({ original: learnerText, correction: correctedText });
  }

  const result: NodeId[] = [];
  for (const { original, correction } of pairs) {
    for (const token of changedTokens(tokenize, original, correction)) {
      for (const nodeId of nodesOfToken(token)) {
        if (!isLearnerDefinedNodeId(nodeId) && !result.includes(nodeId)) {
          result.push(nodeId);
          if (result.length >= max) return result;
        }
      }
    }
  }
  return result;
}
