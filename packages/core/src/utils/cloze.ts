import type { ContentSentence, ContentToken, KnowledgeNode } from '../domain/types.ts';

export interface ClozeMaskResult {
  maskedText: string;
  expectedAnswer: string;
  matched: boolean;
}

interface TokenSpan {
  token: ContentToken;
  start: number;
  end: number;
}

function locateTokenSpans(text: string, tokens: readonly ContentToken[]): TokenSpan[] {
  const spans: TokenSpan[] = [];
  let cursor = 0;
  for (const token of tokens) {
    const surface = token.surface.normalize('NFC');
    if (!surface) continue;
    const found = text.indexOf(surface, cursor);
    if (found < 0) continue;
    spans.push({ token, start: found, end: found + surface.length });
    cursor = found + surface.length;
  }
  return spans;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function stripTrailingEllipsis(text: string): string {
  return text.replace(/(?:\.{3}|…)+\s*$/g, '').trim();
}

/**
 * Masks the exact token span of `node` inside `sentence` without splitting inside another word
 * (e.g. `da:i` inside `Spanien`) and returns the exact surface text expected as the answer.
 */
export function maskClozeSentence(
  sentence: Pick<ContentSentence, 'text' | 'tokens'>,
  node: Pick<KnowledgeNode, 'id' | 'display' | 'kind' | 'surfaceForms'>,
  blank = '_____'
): ClozeMaskResult {
  const normalized = sentence.text.normalize('NFC');
  const spans = locateTokenSpans(normalized, sentence.tokens);

  // 1. Prefer MWE token runs when masking an MWE (or when the node appears via mweIds).
  const isMweMatch = (span: TokenSpan) => Boolean(span.token.mweIds?.includes(node.id));
  const isDirectMatch = (span: TokenSpan) => span.token.nodeId === node.id;

  if (node.kind === 'mwe') {
    const startIdx = spans.findIndex(isMweMatch);
    if (startIdx >= 0) {
      let endIdx = startIdx;
      let lastMatchingWordIdx = startIdx;
      for (let i = startIdx + 1; i < spans.length; i++) {
        const span = spans[i]!;
        if (span.token.isPunctuation) {
          endIdx = i;
          continue;
        }
        if (isMweMatch(span)) {
          endIdx = i;
          lastMatchingWordIdx = i;
        } else {
          break;
        }
      }
      // Trim trailing punctuation outside the matched MWE words so sentence punctuation stays visible.
      const spanStart = spans[startIdx]!.start;
      const spanEnd = spans[lastMatchingWordIdx]!.end;
      const expectedAnswer = normalized.slice(spanStart, spanEnd);
      const maskedText = `${normalized.slice(0, spanStart)}${blank}${normalized.slice(spanEnd)}`;
      return { maskedText, expectedAnswer, matched: true };
    }
  }

  // 2. Direct single-token match by nodeId.
  const direct = spans.find(isDirectMatch);
  if (direct) {
    const expectedAnswer = normalized.slice(direct.start, direct.end);
    const maskedText = `${normalized.slice(0, direct.start)}${blank}${normalized.slice(direct.end)}`;
    return { maskedText, expectedAnswer, matched: true };
  }

  // 3. Fallback: node appears only in mweIds even if kind !== 'mwe'.
  const mweFallbackStart = spans.findIndex(isMweMatch);
  if (mweFallbackStart >= 0) {
    let lastIdx = mweFallbackStart;
    for (let i = mweFallbackStart + 1; i < spans.length; i++) {
      const span = spans[i]!;
      if (span.token.isPunctuation) continue;
      if (isMweMatch(span)) {
        lastIdx = i;
      } else {
        break;
      }
    }
    const spanStart = spans[mweFallbackStart]!.start;
    const spanEnd = spans[lastIdx]!.end;
    return {
      maskedText: `${normalized.slice(0, spanStart)}${blank}${normalized.slice(spanEnd)}`,
      expectedAnswer: normalized.slice(spanStart, spanEnd),
      matched: true,
    };
  }

  // 4. Last-resort Unicode word-boundary match when tokens were not pre-linked (e.g. raw example).
  const candidates = [
    ...(node.surfaceForms ?? []),
    stripTrailingEllipsis(node.display),
  ]
    .map((c) => stripTrailingEllipsis(c.normalize('NFC')))
    .filter(Boolean);

  for (const candidate of candidates) {
    const regex = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(candidate)}(?![\\p{L}\\p{N}])`, 'iu');
    const match = regex.exec(normalized);
    if (match && match.index !== undefined) {
      const expectedAnswer = match[0];
      const maskedText = `${normalized.slice(0, match.index)}${blank}${normalized.slice(match.index + expectedAnswer.length)}`;
      return { maskedText, expectedAnswer, matched: true };
    }
  }

  const fallbackAnswer = stripTrailingEllipsis(node.surfaceForms?.[0] ?? node.display);
  return {
    maskedText: blank,
    expectedAnswer: fallbackAnswer,
    matched: false,
  };
}
