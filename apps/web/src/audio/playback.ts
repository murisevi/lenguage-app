import type { ContentSentence } from '@lenguage/core';

export type AudioClip = { url: string } | { text: string; langTag: string };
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
      releaseClip = () => {
        activeMedia = undefined;
        controller.abort();
        audio.pause();
      };
      audio.defaultPlaybackRate = rate;
      audio.src = clip.url;
      audio.playbackRate = rate;
      audio.preservesPitch = true;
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
