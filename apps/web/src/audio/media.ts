import { useEffect, useState } from 'react';
import { localDb } from '../db/localDb.ts';
import { downloadMedia } from '../sync/syncEngine.ts';

export type MediaStatus = 'none' | 'loading' | 'ready' | 'missing';

/** Characters allowed in media ids by the API. */
export function createMediaId(): string {
  const random = crypto.getRandomValues(new Uint8Array(9));
  return `m${Date.now().toString(36)}${Array.from(random, (b) => b.toString(36).padStart(2, '0')).join('')}`.slice(0, 40);
}

/**
 * Object URL of a stored recording. Missing audio is downloaded once and kept on the device;
 * when the device is offline it is retried after reconnecting.
 */
export function useMediaUrl(mediaId: string | undefined): { url?: string; status: MediaStatus } {
  const [state, setState] = useState<{ url?: string; status: MediaStatus }>({ status: mediaId ? 'loading' : 'none' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!mediaId) {
      setState({ status: 'none' });
      return;
    }
    let cancelled = false;
    let objectUrl: string | undefined;
    setState({ status: 'loading' });
    void (async () => {
      const blob = (await localDb.media.get(mediaId))?.blob ?? (await downloadMedia(mediaId));
      if (cancelled) return;
      if (!blob) {
        setState({ status: 'missing' });
        return;
      }
      objectUrl = URL.createObjectURL(blob);
      setState({ url: objectUrl, status: 'ready' });
    })();
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [mediaId, attempt]);

  useEffect(() => {
    if (state.status !== 'missing') return;
    const retry = () => setAttempt((value) => value + 1);
    window.addEventListener('online', retry);
    return () => window.removeEventListener('online', retry);
  }, [state.status]);

  return state;
}

/** Reads the duration of an audio file in the browser. */
export function readAudioDuration(blob: Blob): Promise<number> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const audio = new Audio();
    audio.preload = 'metadata';
    const done = (value: number | Error) => {
      URL.revokeObjectURL(url);
      if (value instanceof Error) reject(value);
      else resolve(value);
    };
    audio.addEventListener('loadedmetadata', () => {
      const seconds = audio.duration;
      done(Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : new Error('unknown duration'));
    }, { once: true });
    audio.addEventListener('error', () => done(new Error('unreadable audio')), { once: true });
    audio.src = url;
  });
}
