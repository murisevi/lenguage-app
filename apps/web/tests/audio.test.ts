import { afterAll, afterEach, expect, test } from 'bun:test';
import { danishPack, toDanishNumber } from '../../../packages/lang-da/src/index.ts';
import { danishPriceItem, danishTimeItem } from '../../../packages/lang-da/src/numbers/listening.ts';
import {
  buildPerceptionRound,
  nextRecordedTrial,
  recordedSpeakers,
  recordedTrials,
  reservedTrials,
  summarizePerceptionByPool,
} from '../src/audio/minimalPairs.ts';
import { contentSentenceClip, playClips, sentenceClip, stopPlayback, type PlaybackResult } from '../src/audio/playback.ts';

class TestAudio extends EventTarget {
  static instance: TestAudio;
  static nextPlay = Promise.resolve();
  src = '';
  currentTime = 0;
  readyState = 0;
  playbackRate = 1;
  defaultPlaybackRate = 1;
  preservesPitch = false;
  plays = 0;

  constructor() {
    super();
    TestAudio.instance = this;
  }

  play() {
    this.plays++;
    return TestAudio.nextPlay;
  }

  pause() {}
}

const originalAudio = Object.getOwnPropertyDescriptor(globalThis, 'Audio');
Object.defineProperty(globalThis, 'Audio', { configurable: true, value: TestAudio });

afterEach(() => {
  stopPlayback();
  TestAudio.nextPlay = Promise.resolve();
});

afterAll(() => {
  if (originalAudio) Object.defineProperty(globalThis, 'Audio', originalAudio);
  else Reflect.deleteProperty(globalThis, 'Audio');
});

test('advances to the next clip only when audio ends', async () => {
  const starts: number[] = [];
  const results: PlaybackResult[] = [];
  playClips([{ url: '/one.mp3' }, { url: '/two.mp3' }], {
    onStart: (index) => starts.push(index),
    onFinish: (result) => results.push(result),
  });
  const audio = TestAudio.instance;
  await Promise.resolve();
  expect(starts).toEqual([0]);
  expect(audio.src).toBe('/one.mp3');
  audio.dispatchEvent(new Event('ended'));
  await Promise.resolve();
  expect(audio.src).toBe('/two.mp3');
  expect(starts).toEqual([0, 1]);
  audio.dispatchEvent(new Event('ended'));
  expect(results).toEqual(['ended']);
});

test('pauseBetweenMs inserts a silent pause before advancing to the next clip (9.2)', async () => {
  const starts: number[] = [];
  const results: PlaybackResult[] = [];
  playClips([{ url: '/a.mp3' }, { url: '/b.mp3' }], {
    pauseBetweenMs: 40,
    onStart: (index) => starts.push(index),
    onFinish: (result) => results.push(result),
  });
  await Promise.resolve();
  expect(starts).toEqual([0]);
  TestAudio.instance.dispatchEvent(new Event('ended'));
  await Promise.resolve();
  expect(starts).toEqual([0]); // waiting during pause
  await Bun.sleep(60);
  expect(starts).toEqual([0, 1]);
  TestAudio.instance.dispatchEvent(new Event('ended'));
  expect(results).toEqual(['ended']);
});

test('mobile interruption pauses playback when page becomes hidden and fires onInterrupted (15.3)', async () => {
  const originalDoc = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const fakeDoc = new EventTarget() as EventTarget & { visibilityState: string };
  fakeDoc.visibilityState = 'visible';
  Object.defineProperty(globalThis, 'document', { configurable: true, value: fakeDoc });

  try {
    let interrupted = 0;
    const results: PlaybackResult[] = [];
    playClips([{ url: '/a.mp3' }, { url: '/b.mp3' }], {
      onInterrupted: () => {
        interrupted += 1;
      },
      onFinish: (result) => results.push(result),
    });
    await Promise.resolve();
    fakeDoc.visibilityState = 'hidden';
    fakeDoc.dispatchEvent(new Event('visibilitychange'));
    expect(interrupted).toBe(1);
    expect(results).toEqual(['stopped']);
  } finally {
    if (originalDoc) Object.defineProperty(globalThis, 'document', originalDoc);
    else Reflect.deleteProperty(globalThis, 'document');
  }
});

test('a failed clip stops the sequence and reports one error', () => {
  const results: PlaybackResult[] = [];
  playClips([{ url: '/broken.mp3' }, { url: '/next.mp3' }], {
    onFinish: (result) => results.push(result),
  });
  const audio = TestAudio.instance;
  audio.dispatchEvent(new Event('error'));
  audio.dispatchEvent(new Event('ended'));
  expect(audio.src).toBe('/broken.mp3');
  expect(results).toEqual(['error']);
});

test('a rejected play from a replaced clip does not interrupt the new clip', async () => {
  const discarded = Promise.withResolvers<void>();
  const previous: PlaybackResult[] = [];
  const current: PlaybackResult[] = [];
  TestAudio.nextPlay = discarded.promise;
  const discardedPlayback = playClips([{ url: '/old.mp3' }], { onFinish: (result) => previous.push(result) });
  TestAudio.nextPlay = Promise.resolve();
  playClips([{ url: '/new.mp3' }], { rate: 0.9, onFinish: (result) => current.push(result) });
  discarded.reject(new DOMException('Playback cancelled', 'AbortError'));
  discardedPlayback.setRate(0.7);
  await Promise.resolve();
  expect(previous).toEqual(['stopped']);
  expect(current).toEqual([]);
  expect(TestAudio.instance.playbackRate).toBe(0.9);
  TestAudio.instance.dispatchEvent(new Event('ended'));
  expect(current).toEqual(['ended']);
});

test('changing speed preserves pitch, position and the rest of the sequence', () => {
  const results: PlaybackResult[] = [];
  const playback = playClips([{ url: '/one.mp3' }, { url: '/two.mp3' }], {
    rate: 0.9,
    onFinish: (result) => results.push(result),
  });
  const audio = TestAudio.instance;
  expect(audio.playbackRate).toBe(0.9);
  expect(audio.preservesPitch).toBe(true);

  audio.currentTime = 0.3;
  const plays = audio.plays;
  playback.setRate(0.7);
  expect(audio.playbackRate).toBe(0.7);
  expect(audio.currentTime).toBe(0.3);
  expect(audio.plays).toBe(plays);
  expect(audio.src).toBe('/one.mp3');
  expect(results).toEqual([]);

  audio.dispatchEvent(new Event('ended'));
  expect(audio.src).toBe('/two.mp3');
  expect(audio.playbackRate).toBe(0.7);
  playback.setRate(1);
  expect(audio.playbackRate).toBe(1);
  audio.dispatchEvent(new Event('ended'));
  expect(results).toEqual(['ended']);
});

test('a dedicated slow recording is available independently of playback speed', () => {
  const sentence = {
    id: 's1', idx: 0, text: 'Hej!', translationEs: '¡Hola!', tokens: [],
    audioUrl: '/normal.mp3', slowAudioUrl: '/slow.mp3',
  };
  expect(sentenceClip(sentence, 'da-DK')).toEqual({ url: '/normal.mp3' });
  expect(sentenceClip(sentence, 'da-DK', true)).toEqual({ url: '/slow.mp3' });
  expect(sentenceClip({ ...sentence, audioUrl: undefined }, 'da-DK')).toEqual({ url: '/slow.mp3' });
  expect(sentenceClip({ ...sentence, slowAudioUrl: undefined }, 'da-DK', true)).toEqual({ url: '/normal.mp3' });
});

test('a shadowing loop repeats at the selected rate and can be cancelled during the pause', async () => {
  const results: PlaybackResult[] = [];
  const playback = playClips([{ url: '/model.mp3' }], { loop: true, onFinish: (result) => results.push(result) });
  const audio = TestAudio.instance;
  const initialPlays = audio.plays;
  audio.dispatchEvent(new Event('ended'));
  playback.setRate(0.7);
  await Bun.sleep(825);
  expect(audio.plays).toBe(initialPlays + 1);
  expect(audio.playbackRate).toBe(0.7);
  audio.dispatchEvent(new Event('ended'));
  playback.stop();
  await Bun.sleep(825);
  expect(audio.plays).toBe(initialPlays + 1);
  expect(results).toEqual(['stopped']);
});

test('native perception trials rotate away from the previous voice and ignore incomplete and synthetic pairs', () => {
  const contrast = danishPack.contrasts[0]!;
  const pair = contrast.pairs[0]!;
  const native = pair.speakers[0]!;
  const trials = recordedTrials({
    ...contrast,
    pairs: [{
      ...pair,
      speakers: [
        native,
        { ...native, speakerId: 'native-second' },
        { ...native, speakerId: 'incomplete', audioUrlB: undefined },
        { ...native, speakerId: 'synthetic', isNative: false },
      ],
    }],
  });
  expect(trials.map(({ speaker }) => speaker.id)).toEqual([native.speakerId, 'native-second']);
  expect(nextRecordedTrial(trials, trials[0])?.speaker.id).toBe('native-second');
});

test('reserved minimal-pair clips stay out of practice and are summarized separately (9.1)', () => {
  const contrast = danishPack.contrasts[0]!;
  const pair = contrast.pairs[0]!;
  const native = pair.speakers[0]!;
  const withReserved = {
    ...contrast,
    pairs: [{
      ...pair,
      speakers: [
        { ...native, speakerId: 'practice-voice', reservedForTest: false },
        { ...native, speakerId: 'unseen-voice', reservedForTest: true },
      ],
    }],
  };

  expect(recordedTrials(withReserved).map(({ speaker }) => speaker.id)).toEqual(['practice-voice']);
  expect(reservedTrials(withReserved).map(({ speaker }) => speaker.id)).toEqual(['unseen-voice']);
  expect(buildPerceptionRound([withReserved], 6).every(({ speaker }) => speaker.id === 'practice-voice')).toBe(true);

  const summary = summarizePerceptionByPool(withReserved, [
    {
      eventId: 'e1', userId: 'u1', deviceId: 'd1', languageId: 'da-DK', createdAt: '2026-12-10T10:00:00Z',
      kind: 'perception_trial',
      payload: { contrastId: contrast.id, pairId: pair.id, speakerId: 'practice-voice', correct: true, latencyMs: 600 },
    },
    {
      eventId: 'e2', userId: 'u1', deviceId: 'd1', languageId: 'da-DK', createdAt: '2026-12-10T10:01:00Z',
      kind: 'perception_trial',
      payload: { contrastId: contrast.id, pairId: pair.id, speakerId: 'unseen-voice', correct: false, latencyMs: 700 },
    },
    {
      eventId: 'e3', userId: 'u1', deviceId: 'd1', languageId: 'da-DK', createdAt: '2026-12-10T10:02:00Z',
      kind: 'perception_trial',
      payload: { contrastId: contrast.id, pairId: pair.id, speakerId: 'unseen-voice', correct: true, latencyMs: 650 },
    },
  ]);
  expect(summary).toEqual({
    practiced: { correct: 1, total: 1 },
    unseen: { correct: 1, total: 2 },
  });
});

test('Danish time and price drills accept common notation without confusing hours or cents', () => {
  const time = danishTimeItem(1, 5);
  expect(time.spoken).toBe('Klokken et nul fem');
  expect(time.accepts('1:05')).toBe(true);
  expect(time.accepts('01.05')).toBe(true);
  expect(time.accepts('1:50')).toBe(false);
  expect(danishTimeItem(14, 0).audioUrls.length).toBe(2);
  const price = danishPriceItem(1, 50);
  expect(price.spoken).toBe('én krone og halvtreds øre');
  expect(price.accepts('1,50')).toBe(true);
  expect(price.accepts('1.5')).toBe(true);
  expect(price.accepts('1,05')).toBe(false);
  expect(danishPriceItem(52, 0).accepts('52')).toBe(true);
});

test('every bundled dialogue, vocabulary item, number drill and playable pair has its audio files', async () => {
  const paths = [
    ...danishPack.seedContents.flatMap((content) => content.sentences.flatMap((s) => [s.audioUrl, s.slowAudioUrl])),
    ...danishPack.nodes.map((node) => node.audioUrl),
    ...Array.from({ length: 100 }, (_, number) => toDanishNumber(number).audioUrl),
    ...danishTimeItem(1, 5).audioUrls,
    ...danishPriceItem(1, 5).audioUrls,
    ...danishPriceItem(52, 0).audioUrls,
    ...danishPack.contrasts.flatMap((contrast) => contrast.pairs.flatMap((pair) =>
      recordedSpeakers(pair).flatMap(({ urls }) => [urls.A, urls.B])
    )),
  ];
  expect(paths).toContain('/audio/da/native/malene-thyssen-hund.mp3');
  for (const path of paths) {
    expect(path).toBeDefined();
    expect(await Bun.file(new URL(`../public${path}`, import.meta.url)).exists()).toBe(true);
  }
});

test('sentences of an imported recording play as segments of one file', async () => {
  const starts: number[] = [];
  const results: PlaybackResult[] = [];
  playClips([
    { url: 'blob:episode', startMs: 2000, endMs: 3500 },
    { url: 'blob:episode', startMs: 3500, endMs: 5000 },
  ], { onStart: (index) => starts.push(index), onFinish: (result) => results.push(result) });
  const audio = TestAudio.instance;
  expect(audio.src).toBe('blob:episode');
  audio.readyState = 1;
  audio.dispatchEvent(new Event('loadedmetadata'));
  expect(audio.currentTime).toBe(2);
  await Promise.resolve();
  expect(starts).toEqual([0]);

  audio.currentTime = 3.2;
  audio.dispatchEvent(new Event('timeupdate'));
  expect(starts).toEqual([0]);
  audio.currentTime = 3.51;
  audio.dispatchEvent(new Event('timeupdate'));
  // The next sentence reuses the loaded file and only seeks.
  expect(audio.currentTime).toBe(3.5);
  await Promise.resolve();
  expect(starts).toEqual([0, 1]);
  audio.currentTime = 5.02;
  audio.dispatchEvent(new Event('timeupdate'));
  expect(results).toEqual(['ended']);
});

test('a sentence without usable boundaries falls back to its own clip', () => {
  const sentence = { id: 's1', idx: 0, text: 'Hej!', translationEs: '', tokens: [] };
  expect(contentSentenceClip({ ...sentence, startMs: 0, endMs: 900 }, 'da-DK', 'blob:x')).toEqual({ url: 'blob:x', startMs: 0, endMs: 900 });
  expect(contentSentenceClip({ ...sentence, startMs: 900, endMs: 900 }, 'da-DK', 'blob:x')).toEqual({ text: 'Hej!', langTag: 'da-DK' });
  expect(contentSentenceClip({ ...sentence, startMs: 0, endMs: 900 }, 'da-DK', undefined)).toEqual({ text: 'Hej!', langTag: 'da-DK' });
});

test('a perception block fills its trials even with one recorded pair and alternates contrasts', () => {
  const round = buildPerceptionRound(danishPack.contrasts, 9);
  expect(round.length).toBe(9);
  expect(new Set(round.map(({ pair }) => pair.id))).toEqual(new Set(['pair-hun-hund']));

  const stod = danishPack.contrasts[0]!;
  const fake = { ...stod, id: 'other', pairs: stod.pairs.slice(0, 1).map((pair) => ({ ...pair, id: 'other-pair', contrastId: 'other' })) };
  expect(buildPerceptionRound([stod, fake], 4).map(({ contrast }) => contrast.id)).toEqual([stod.id, 'other', stod.id, 'other']);
  expect(buildPerceptionRound([{ ...stod, pairs: [] }], 4)).toEqual([]);
});

class MockSpeechSynthesis extends EventTarget {
  voices: SpeechSynthesisVoice[] = [];
  spoken: { text: string; lang: string; rate: number }[] = [];
  cancelled = 0;
  onvoiceschanged: ((this: SpeechSynthesis, ev: Event) => unknown) | null = null;
  paused = false;
  pending = false;
  speaking = false;

  getVoices(): SpeechSynthesisVoice[] {
    return this.voices;
  }

  speak(utterance: SpeechSynthesisUtterance) {
    this.spoken.push({ text: utterance.text, lang: utterance.lang, rate: utterance.rate });
    utterance.onstart?.(new Event('start') as SpeechSynthesisEvent);
    utterance.onend?.(new Event('end') as SpeechSynthesisEvent);
  }

  cancel() {
    this.cancelled += 1;
  }

  pause() {}
  resume() {}
}

class MockUtterance {
  text: string;
  lang = '';
  voice: SpeechSynthesisVoice | null = null;
  rate = 1;
  onstart: ((ev: SpeechSynthesisEvent) => void) | null = null;
  onend: ((ev: SpeechSynthesisEvent) => void) | null = null;
  onerror: ((ev: SpeechSynthesisEvent) => void) | null = null;

  constructor(text: string) {
    this.text = text;
  }
}

test('speechSynthesis waits for delayed voiceschanged before concluding no Danish voice exists (QA-11)', async () => {
  const originalSynth = Object.getOwnPropertyDescriptor(globalThis, 'speechSynthesis');
  const originalUtterance = Object.getOwnPropertyDescriptor(globalThis, 'SpeechSynthesisUtterance');
  const synth = new MockSpeechSynthesis();
  Object.defineProperty(globalThis, 'speechSynthesis', { configurable: true, value: synth });
  Object.defineProperty(globalThis, 'SpeechSynthesisUtterance', { configurable: true, value: MockUtterance });

  try {
    const starts: number[] = [];
    const results: PlaybackResult[] = [];
    playClips([{ text: 'Godmorgen, hvordan går det?', langTag: 'da-DK' }], {
      rate: 0.9,
      voiceTimeoutMs: 500,
      onStart: (idx) => starts.push(idx),
      onFinish: (result) => results.push(result),
    });

    // Initially getVoices() was [], so it must wait instead of failing immediately with no-voice.
    expect(results).toEqual([]);
    expect(synth.spoken).toEqual([]);

    // Simulate Chrome populating voices asynchronously and firing voiceschanged.
    await Bun.sleep(30);
    synth.voices = [
      { lang: 'en-US', name: 'English', voiceURI: 'en', default: true, localService: true },
      { lang: 'da-DK', name: 'Sara', voiceURI: 'da', default: false, localService: true },
    ];
    synth.dispatchEvent(new Event('voiceschanged'));
    await Bun.sleep(10);

    expect(starts).toEqual([0]);
    expect(results).toEqual(['ended']);
    expect(synth.spoken).toEqual([{ text: 'Godmorgen, hvordan går det?', lang: 'da-DK', rate: 0.9 }]);
  } finally {
    if (originalSynth) Object.defineProperty(globalThis, 'speechSynthesis', originalSynth);
    else Reflect.deleteProperty(globalThis, 'speechSynthesis');
    if (originalUtterance) Object.defineProperty(globalThis, 'SpeechSynthesisUtterance', originalUtterance);
    else Reflect.deleteProperty(globalThis, 'SpeechSynthesisUtterance');
  }
});

test('speechSynthesis reports no-voice after timeout when no Danish voice loads and cancels cleanly on stop (QA-11)', async () => {
  const originalSynth = Object.getOwnPropertyDescriptor(globalThis, 'speechSynthesis');
  const originalUtterance = Object.getOwnPropertyDescriptor(globalThis, 'SpeechSynthesisUtterance');
  const synth = new MockSpeechSynthesis();
  Object.defineProperty(globalThis, 'speechSynthesis', { configurable: true, value: synth });
  Object.defineProperty(globalThis, 'SpeechSynthesisUtterance', { configurable: true, value: MockUtterance });

  try {
    const timeoutResults: PlaybackResult[] = [];
    playClips([{ text: 'Hej', langTag: 'da-DK' }], {
      voiceTimeoutMs: 40,
      onFinish: (result) => timeoutResults.push(result),
    });
    expect(timeoutResults).toEqual([]);
    await Bun.sleep(70);
    expect(timeoutResults).toEqual(['no-voice']);

    // Stopping while waiting for voiceschanged cancels cleanly and prevents later playback.
    const cancelResults: PlaybackResult[] = [];
    const controls = playClips([{ text: 'Farvel', langTag: 'da-DK' }], {
      voiceTimeoutMs: 500,
      onFinish: (result) => cancelResults.push(result),
    });
    controls.stop();
    synth.voices = [{ lang: 'da-DK', name: 'Sara', voiceURI: 'da', default: false, localService: true }];
    synth.dispatchEvent(new Event('voiceschanged'));
    await Bun.sleep(20);
    expect(cancelResults).toEqual(['stopped']);
    expect(synth.spoken).toEqual([]);
  } finally {
    if (originalSynth) Object.defineProperty(globalThis, 'speechSynthesis', originalSynth);
    else Reflect.deleteProperty(globalThis, 'speechSynthesis');
    if (originalUtterance) Object.defineProperty(globalThis, 'SpeechSynthesisUtterance', originalUtterance);
    else Reflect.deleteProperty(globalThis, 'SpeechSynthesisUtterance');
  }
});
