import type { ContentSentence } from '@lenguage/core';

/** A file, optionally limited to one segment of it (a sentence inside an imported recording). */
export type AudioClip = { url: string; startMs?: number; endMs?: number } | { text: string; langTag: string };
export type PlaybackResult = 'ended' | 'stopped' | 'blocked' | 'error' | 'no-voice';

export interface PlaybackControls {
  stop: () => void;
  setRate: (rate: number) => void;
}

export const DEFAULT_VOICE_LOAD_TIMEOUT_MS = 1500;

let player: HTMLAudioElement | undefined;
let stopCurrent: (() => void) | undefined;

export function stopPlayback(): void {
  stopCurrent?.();
}

export function findVoiceForLocale(
  voices: readonly SpeechSynthesisVoice[],
  langTag: string
): SpeechSynthesisVoice | undefined {
  const locale = langTag.toLowerCase();
  const primary = locale.split('-')[0];
  return (
    voices.find((v) => v.lang.toLowerCase() === locale) ??
    voices.find((v) => v.lang.toLowerCase().split('-')[0] === primary)
  );
}

/**
 * Resolves a matching SpeechSynthesis voice, waiting for `voiceschanged` (up to `timeoutMs`)
 * when the browser initially returns an empty voice list (Chrome first-play behavior, QA-11).
 */
export function resolveSpeechVoice(
  synth: SpeechSynthesis | undefined,
  langTag: string,
  timeoutMs = DEFAULT_VOICE_LOAD_TIMEOUT_MS,
  signal?: AbortSignal
): Promise<SpeechSynthesisVoice | undefined> {
  if (!synth || signal?.aborted) return Promise.resolve(undefined);
  const immediate = synth.getVoices();
  if (immediate.length > 0) {
    return Promise.resolve(findVoiceForLocale(immediate, langTag));
  }

  return new Promise<SpeechSynthesisVoice | undefined>((resolve) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const done = (voice: SpeechSynthesisVoice | undefined) => {
      if (settled) return;
      settled = true;
      if (timer !== undefined) clearTimeout(timer);
      if (typeof synth.removeEventListener === 'function') {
        synth.removeEventListener('voiceschanged', onVoicesChanged);
      } else if (synth.onvoiceschanged === onVoicesChanged) {
        synth.onvoiceschanged = null;
      }
      signal?.removeEventListener('abort', onAbort);
      resolve(voice);
    };

    const onAbort = () => done(undefined);
    const onVoicesChanged = () => {
      const voices = synth.getVoices();
      if (voices.length > 0) {
        done(findVoiceForLocale(voices, langTag));
      }
    };

    signal?.addEventListener('abort', onAbort, { once: true });
    if (typeof synth.addEventListener === 'function') {
      synth.addEventListener('voiceschanged', onVoicesChanged);
    } else {
      synth.onvoiceschanged = onVoicesChanged;
    }

    const afterAttach = synth.getVoices();
    if (afterAttach.length > 0) {
      done(findVoiceForLocale(afterAttach, langTag));
      return;
    }

    timer = setTimeout(() => {
      done(findVoiceForLocale(synth.getVoices(), langTag));
    }, timeoutMs);
  });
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
  { rate = 1, loop = false, pauseBetweenMs = 0, voiceTimeoutMs = DEFAULT_VOICE_LOAD_TIMEOUT_MS, onStart, onInterrupted, onFinish }: {
    rate?: number;
    loop?: boolean;
    /** Optional silent pause inserted between consecutive clips (e.g. 0, 1000, 2000, 4000 ms). */
    pauseBetweenMs?: number;
    voiceTimeoutMs?: number;
    onStart?: (index: number) => void;
    onInterrupted?: () => void;
    onFinish: (result: PlaybackResult) => void;
  }
): PlaybackControls {
  stopPlayback();
  let activeMedia: HTMLAudioElement | undefined;
  let releaseClip: (() => void) | undefined;
  const interruptionController = new AbortController();
  const stop = () => finish('stopped');
  stopCurrent = stop;

  const handleInterrupt = () => {
    if (stopCurrent !== stop) return;
    onInterrupted?.();
    finish('stopped');
  };

  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener(
      'visibilitychange',
      () => {
        if (document.visibilityState === 'hidden') handleInterrupt();
      },
      { signal: interruptionController.signal }
    );
  }
  if (
    typeof navigator !== 'undefined' &&
    navigator.mediaDevices &&
    typeof navigator.mediaDevices.addEventListener === 'function'
  ) {
    navigator.mediaDevices.addEventListener('devicechange', handleInterrupt, {
      signal: interruptionController.signal,
    });
  }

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
    interruptionController.abort();
    releaseClip?.();
    onFinish(result);
  }

  function advance(nextIndex: number) {
    if (stopCurrent !== stop) return;
    if (pauseBetweenMs > 0 && nextIndex < clips.length) {
      releaseClip?.();
      const timer = setTimeout(() => play(nextIndex), pauseBetweenMs);
      releaseClip = () => clearTimeout(timer);
      return;
    }
    play(nextIndex);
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
          if (!signal.aborted && audio.currentTime * 1000 >= clip.endMs!) advance(index + 1);
        };
        // timeupdate fires only a few times per second; the interval keeps the cut close to the boundary.
        audio.addEventListener('timeupdate', checkEnd, { signal });
        endTimer = setInterval(checkEnd, 40);
      }
      audio.addEventListener('ended', () => advance(index + 1), { signal, once: true });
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

    const synth = typeof window !== 'undefined' ? window.speechSynthesis : globalThis.speechSynthesis;
    if (!synth || typeof SpeechSynthesisUtterance === 'undefined') {
      finish('no-voice');
      return;
    }

    const speakWithVoice = (voice: SpeechSynthesisVoice | undefined) => {
      if (stopCurrent !== stop) return;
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
        advance(index + 1);
      };
      synth.speak(utterance);
    };

    const immediateVoices = synth.getVoices();
    if (immediateVoices.length > 0) {
      speakWithVoice(findVoiceForLocale(immediateVoices, clip.langTag));
      return;
    }

    // Chrome populates voices asynchronously and fires `voiceschanged` after the first getVoices() call.
    const controller = new AbortController();
    releaseClip = () => {
      controller.abort();
      synth.cancel();
    };
    void resolveSpeechVoice(synth, clip.langTag, voiceTimeoutMs, controller.signal).then((voice) => {
      if (controller.signal.aborted || stopCurrent !== stop) return;
      speakWithVoice(voice);
    });
  }

  play(0);
  return { stop, setRate };
}
