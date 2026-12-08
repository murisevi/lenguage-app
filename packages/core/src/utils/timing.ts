import type { ContentSentence } from '../domain/types.ts';

function spread(sentences: readonly ContentSentence[], fromMs: number, toMs: number): ContentSentence[] {
  const weights = sentences.map((sentence) => Math.max(1, sentence.text.replace(/\s+/g, '').length));
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  const span = Math.max(0, toMs - fromMs);
  let cursor = fromMs;
  return sentences.map((sentence, index) => {
    const startMs = Math.round(cursor);
    cursor += (span * weights[index]!) / total;
    return { ...sentence, startMs, endMs: index === sentences.length - 1 ? Math.round(toMs) : Math.round(cursor) };
  });
}

/** First guess of sentence boundaries in one recording, proportional to the length of each sentence. */
export function estimateSentenceTimings(sentences: readonly ContentSentence[], durationMs: number): ContentSentence[] {
  return spread(sentences, 0, durationMs);
}

/**
 * Boundaries from the start times the learner tapped while listening. Sentences after the last
 * tap share the remaining time in proportion to their length.
 */
export function applySentenceStarts(
  sentences: readonly ContentSentence[],
  startsMs: readonly number[],
  durationMs: number
): ContentSentence[] {
  const starts: number[] = [];
  for (const value of startsMs.slice(0, sentences.length)) {
    starts.push(Math.min(durationMs, Math.max(starts[starts.length - 1] ?? 0, Math.round(value))));
  }
  if (!starts.length) return estimateSentenceTimings(sentences, durationMs);
  const fixed = sentences.slice(0, starts.length - 1).map((sentence, index) => ({
    ...sentence,
    startMs: starts[index]!,
    endMs: starts[index + 1]!,
  }));
  return [...fixed, ...spread(sentences.slice(starts.length - 1), starts[starts.length - 1]!, durationMs)];
}
