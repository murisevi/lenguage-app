import type { ContentSentence } from '../domain/types.ts';

/**
 * Default reaction-time compensation subtracted from tapped sentence start timestamps so sentences
 * do not start clipped after the learner hears the first syllable and taps.
 */
export const REACTION_TIME_OFFSET_SEC = 0.25;
export const REACTION_TIME_OFFSET_MS = Math.round(REACTION_TIME_OFFSET_SEC * 1000);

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
 * Boundaries from the start times the learner tapped while listening. Subtracts
 * `reactionOffsetMs` (default 250 ms) to compensate for reaction time, clamps to `[0, durationMs]`,
 * and preserves strictly increasing start boundaries so sentences never overlap.
 * Sentences after the last tap share the remaining time in proportion to their length.
 */
export function applySentenceStarts(
  sentences: readonly ContentSentence[],
  startsMs: readonly number[],
  durationMs: number,
  reactionOffsetMs: number = REACTION_TIME_OFFSET_MS
): ContentSentence[] {
  const safeDuration = Math.max(0, Math.round(durationMs));
  const offset = Math.max(0, Math.round(reactionOffsetMs));
  const starts: number[] = [];
  for (const value of startsMs.slice(0, sentences.length)) {
    const compensated = Math.max(0, Math.round(value) - offset);
    const prev = starts[starts.length - 1];
    const minAllowed = prev !== undefined ? Math.min(safeDuration, prev + 1) : 0;
    starts.push(Math.min(safeDuration, Math.max(minAllowed, compensated)));
  }
  if (!starts.length) return estimateSentenceTimings(sentences, safeDuration);
  const fixed = sentences.slice(0, starts.length - 1).map((sentence, index) => ({
    ...sentence,
    startMs: starts[index]!,
    endMs: starts[index + 1]!,
  }));
  return [...fixed, ...spread(sentences.slice(starts.length - 1), starts[starts.length - 1]!, safeDuration)];
}
