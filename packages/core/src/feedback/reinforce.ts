import type { ContentToken, NodeId, WritingIssue } from '../domain/types.ts';
import { isLearnerDefinedNodeId } from '../utils/id.ts';

function nodesOf(tokens: readonly ContentToken[]): NodeId[] {
  return tokens.flatMap((token) => [
    ...(token.nodeId && !token.isNonLexical ? [token.nodeId] : []),
    ...(token.mweIds ?? []),
  ]);
}

const normalize = (text: string) => text.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/**
 * Pack nodes worth reinforcing after a correction: the words and chunks that appear in the
 * corrected fragments. When a provider rewrites the text without listing issues, the corrected
 * text is used instead. Learner-defined nodes for unknown words are skipped (`:raw:` ids).
 */
export function findReinforcementNodes(
  tokenize: (text: string) => ContentToken[],
  learnerText: string,
  correctedText: string,
  issues: readonly WritingIssue[],
  max = 6
): NodeId[] {
  const fragments = issues.map((issue) => issue.correction).filter((text) => text.trim());
  if (!fragments.length && normalize(correctedText) !== normalize(learnerText)) {
    fragments.push(correctedText);
  }
  const result: NodeId[] = [];
  for (const fragment of fragments) {
    for (const nodeId of nodesOf(tokenize(fragment))) {
      if (!isLearnerDefinedNodeId(nodeId) && !result.includes(nodeId)) result.push(nodeId);
      if (result.length >= max) return result;
    }
  }
  return result;
}
