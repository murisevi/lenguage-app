import { afterAll, afterEach, expect, test } from 'bun:test';
import { danishPack, toDanishNumber } from '../../../packages/lang-da/src/index.ts';
import { danishPriceItem, danishTimeItem } from '../../../packages/lang-da/src/numbers/listening.ts';
import { nextRecordedTrial, recordedSpeakers, recordedTrials } from '../src/audio/minimalPairs.ts';
import { playClips, sentenceClip, stopPlayback, type PlaybackResult } from '../src/audio/playback.ts';

class TestAudio extends EventTarget {
  static instance: TestAudio;
  static nextPlay = Promise.resolve();
  src = '';
  currentTime = 0;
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
