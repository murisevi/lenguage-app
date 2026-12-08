import type { ContentSentence } from '@lenguage/core';

/** A file, optionally limited to one segment of it (a sentence inside an imported recording). */
export type AudioClip = { url: string; startMs?: number; endMs?: number } | { text: string; langTag: string };
export type PlaybackResult = 'ended' | 'stopped' | 'blocked' | 'error' | 'no-voice';

export interface PlaybackControls {
  stop: () => void;
  setRate: (rate: number) => void;
}

let player: HTMLAudioElement | undefined;
let stopCurrent: (() => void) | undefined;

export function stopPlayback(): void {
  stopCurrent?.();
}

export function sentenceClip(sentence: ContentSentence, langTag: string, preferSlowRecording = false): AudioClip {
  const url = preferSlowRecording
    ? sentence.slowAudioUrl ?? sentence.audioUrl
    : sentence.audioUrl ?? sentence.slowAudioUrl;
  return url ? { url } : { text: sentence.text, langTag };
}

/**
 * Clip for a sentence of content that has one recording for the whole text. Without usable
 * boundaries (or without the recording on this device) it falls back to the sentence's own clip.
 */
export function contentSentenceClip(
  sentence: ContentSentence,
  langTag: string,
  recordingUrl: string | undefined,
  preferSlowRecording = false
): AudioClip {
  if (recordingUrl && sentence.startMs !== undefined && sentence.endMs !== undefined && sentence.endMs > sentence.startMs) {
    return { url: recordingUrl, startMs: sentence.startMs, endMs: sentence.endMs };
  }
  return sentenceClip(sentence, langTag, preferSlowRecording);
}

export function playClips(
  clips: readonly AudioClip[],
  { rate = 1, loop = false, onStart, onFinish }: {
    rate?: number;
    loop?: boolean;
    onStart?: (index: number) => void;
    onFinish: (result: PlaybackResult) => void;
  }
): PlaybackControls {
  stopPlayback();
  let activeMedia: HTMLAudioElement | undefined;
  let releaseClip: (() => void) | undefined;
  const stop = () => finish('stopped');
  stopCurrent = stop;

  function setRate(next: number) {
    if (stopCurrent !== stop) return;
    rate = next;
    if (activeMedia) {
      activeMedia.defaultPlaybackRate = rate;
      activeMedia.playbackRate = rate;
    }
  }

  function finish(result: PlaybackResult) {
    if (stopCurrent !== stop) return;
    stopCurrent = undefined;
    releaseClip?.();
    onFinish(result);
  }

  function play(index: number) {
    releaseClip?.();
    releaseClip = undefined;
    const clip = clips[index];
    if (!clip) {
      if (loop && clips.length) {
        const timer = setTimeout(() => play(0), 750);
        releaseClip = () => clearTimeout(timer);
        return;
      }
      finish('ended');
      return;
    }

    if ('url' in clip) {
      // Reusing the element lets Safari keep the permission granted by the initial tap.
      const audio = (player ??= new Audio());
      activeMedia = audio;
      const controller = new AbortController();
      const { signal } = controller;
      let endTimer: ReturnType<typeof setInterval> | undefined;
      releaseClip = () => {
        activeMedia = undefined;
        if (endTimer) clearInterval(endTimer);
        controller.abort();
        audio.pause();
      };
      audio.defaultPlaybackRate = rate;
      // Consecutive segments of one recording keep the loaded file and only seek.
      const sameFile = clip.startMs !== undefined && audio.src === clip.url && audio.readyState >= 1;
      if (!sameFile) audio.src = clip.url;
      audio.playbackRate = rate;
      audio.preservesPitch = true;
      if (clip.startMs !== undefined) {
        const seek = () => {
          audio.currentTime = clip.startMs! / 1000;
        };
        if (audio.readyState >= 1) seek();
        else audio.addEventListener('loadedmetadata', seek, { signal, once: true });
      }
      if (clip.endMs !== undefined) {
        const checkEnd = () => {
          if (!signal.aborted && audio.currentTime * 1000 >= clip.endMs!) play(index + 1);
        };
        // timeupdate fires only a few times per second; the interval keeps the cut close to the boundary.
        audio.addEventListener('timeupdate', checkEnd, { signal });
        endTimer = setInterval(checkEnd, 40);
      }
      audio.addEventListener('ended', () => play(index + 1), { signal, once: true });
      audio.addEventListener('error', () => finish('error'), { signal, once: true });
      void audio.play().then(
        () => {
          if (!signal.aborted) onStart?.(index);
        },
        (error: unknown) => {
          if (!signal.aborted) {
            finish(error instanceof DOMException && error.name === 'NotAllowedError' ? 'blocked' : 'error');
          }
        }
      );
      return;
    }

    const synth = window.speechSynthesis;
    const locale = clip.langTag.toLowerCase();
    const voices = synth?.getVoices() ?? [];
    const voice = voices.find((v) => v.lang.toLowerCase() === locale)
      ?? voices.find((v) => v.lang.toLowerCase().split('-')[0] === locale.split('-')[0]);
    if (!voice) {
      finish('no-voice');
      return;
    }

    const utterance = new SpeechSynthesisUtterance(clip.text);
    utterance.lang = voice.lang;
    utterance.voice = voice;
    // Set the rate before speak() because changing a running utterance is browser dependent.
    utterance.rate = rate;
    releaseClip = () => {
      utterance.onend = null;
      utterance.onerror = null;
      utterance.onstart = null;
      synth.cancel();
    };
    utterance.onstart = () => onStart?.(index);
    utterance.onerror = () => finish('error');
    utterance.onend = () => {
      releaseClip = undefined;
      play(index + 1);
    };
    synth.speak(utterance);
  }

  play(0);
  return { stop, setRate };
}
