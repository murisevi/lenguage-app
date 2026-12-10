import type { LearningEvent, MinimalPairItem, PhonologicalContrast } from '@lenguage/core';

export interface SpeakerFilterOptions {
  /** Include clips marked `reservedForTest`. Defaults to `false` so practice never leaks unseen material. */
  includeReserved?: boolean;
  /** Return only clips marked `reservedForTest`. */
  onlyReserved?: boolean;
}

export function recordedSpeakers(pair: MinimalPairItem, options: SpeakerFilterOptions = {}) {
  const { includeReserved = false, onlyReserved = false } = options;
  return pair.speakers.flatMap((speaker) => {
    const { audioUrlA, audioUrlB } = speaker;
    if (!speaker.isNative || !audioUrlA || !audioUrlB) return [];
    const reserved = Boolean(speaker.reservedForTest);
    if (onlyReserved && !reserved) return [];
    if (!onlyReserved && !includeReserved && reserved) return [];
    return [{ id: speaker.speakerId, urls: { A: audioUrlA, B: audioUrlB }, reserved }];
  });
}

export function recordedSpeaker(pair: MinimalPairItem, options?: SpeakerFilterOptions) {
  return recordedSpeakers(pair, options)[0];
}

export function recordedPairs(contrast: PhonologicalContrast, options?: SpeakerFilterOptions) {
  return contrast.pairs.filter((pair) => Boolean(recordedSpeaker(pair, options)));
}

/** Practice trials only: excludes clips held out for unseen-material measurement. */
export function recordedTrials(contrast: PhonologicalContrast, options?: SpeakerFilterOptions) {
  return contrast.pairs.flatMap((pair) =>
    recordedSpeakers(pair, options).map((speaker) => ({ contrast, pair, speaker }))
  );
}

/** Held-out test trials reserved for measuring transfer to unseen voices/material. */
export function reservedTrials(contrast: PhonologicalContrast) {
  return recordedTrials(contrast, { onlyReserved: true });
}

export function nextRecordedTrial(trials: ReturnType<typeof recordedTrials>, previous?: (typeof trials)[number]) {
  const differentVoice = trials.filter((trial) => trial.speaker.id !== previous?.speaker.id);
  const differentPair = trials.filter((trial) => trial.pair.id !== previous?.pair.id);
  const choices = differentVoice.length ? differentVoice : differentPair.length ? differentPair : trials;
  return choices[Math.floor(Math.random() * choices.length)];
}

/**
 * Trials for a perception block: contrasts take turns and each trial moves to another voice or
 * pair when the bank has one. Never uses clips marked `reservedForTest`.
 */
export function buildPerceptionRound(contrasts: readonly PhonologicalContrast[], count: number) {
  const pools = contrasts.map((c) => recordedTrials(c)).filter((pool) => pool.length > 0);
  const round: ReturnType<typeof recordedTrials> = [];
  let previous: (typeof round)[number] | undefined;
  for (let index = 0; index < count && pools.length; index++) {
    const next = nextRecordedTrial(pools[index % pools.length]!, previous);
    if (!next) break;
    round.push(next);
    previous = next;
  }
  return round;
}

export interface PerceptionPoolSummary {
  practiced: { correct: number; total: number };
  unseen: { correct: number; total: number };
}

/**
 * Splits perception trial results into practiced clips vs held-out (`reservedForTest`) clips
 * so learners can tell genuine perceptual transfer from familiarity with one recording.
 */
export function summarizePerceptionByPool(
  contrast: PhonologicalContrast,
  events: readonly LearningEvent[]
): PerceptionPoolSummary {
  const practicedKeys = new Set(
    recordedTrials(contrast).map(({ pair, speaker }) => JSON.stringify([pair.id, speaker.id]))
  );
  const unseenKeys = new Set(
    reservedTrials(contrast).map(({ pair, speaker }) => JSON.stringify([pair.id, speaker.id]))
  );

  const practiced = { correct: 0, total: 0 };
  const unseen = { correct: 0, total: 0 };

  for (const event of events) {
    if (event.kind !== 'perception_trial' || event.payload.contrastId !== contrast.id) continue;
    const key = JSON.stringify([event.payload.pairId, event.payload.speakerId]);
    if (unseenKeys.has(key)) {
      unseen.total += 1;
      if (event.payload.correct) unseen.correct += 1;
    } else if (practicedKeys.has(key)) {
      practiced.total += 1;
      if (event.payload.correct) practiced.correct += 1;
    }
  }

  return { practiced, unseen };
}
