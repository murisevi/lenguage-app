import type { MinimalPairItem, PhonologicalContrast } from '@lenguage/core';

export function recordedSpeakers(pair: MinimalPairItem) {
  return pair.speakers.flatMap((speaker) => {
    const { audioUrlA, audioUrlB } = speaker;
    if (speaker.isNative && audioUrlA && audioUrlB) {
      return [{ id: speaker.speakerId, urls: { A: audioUrlA, B: audioUrlB } }];
    }
    return [];
  });
}

export function recordedSpeaker(pair: MinimalPairItem) {
  return recordedSpeakers(pair)[0];
}

export function recordedPairs(contrast: PhonologicalContrast) {
  return contrast.pairs.filter(recordedSpeaker);
}

export function recordedTrials(contrast: PhonologicalContrast) {
  return contrast.pairs.flatMap((pair) => recordedSpeakers(pair).map((speaker) => ({ contrast, pair, speaker })));
}

export function nextRecordedTrial(trials: ReturnType<typeof recordedTrials>, previous?: (typeof trials)[number]) {
  const differentVoice = trials.filter((trial) => trial.speaker.id !== previous?.speaker.id);
  const differentPair = trials.filter((trial) => trial.pair.id !== previous?.pair.id);
  const choices = differentVoice.length ? differentVoice : differentPair.length ? differentPair : trials;
  return choices[Math.floor(Math.random() * choices.length)];
}
