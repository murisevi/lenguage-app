import { useCallback, useEffect, useRef, useState } from 'react';
import { playClips, stopPlayback, type AudioClip, type PlaybackControls } from './playback.ts';
import { usePlaybackSpeed } from './PlaybackSpeedProvider.tsx';

export function useAudioPlayback() {
  const [isPlaying, setIsPlaying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const playback = useRef<PlaybackControls>(undefined);
  const { rate } = usePlaybackSpeed();

  const stop = useCallback(() => {
    playback.current?.stop();
    setError(null);
  }, []);

  useEffect(() => () => playback.current?.stop(), []);
  useEffect(() => playback.current?.setRate(rate), [rate]);

  const play = (
    clips: readonly AudioClip[],
    options: {
      loop?: boolean;
      pauseBetweenMs?: number;
      onStart?: (index: number) => void;
      onInterrupted?: () => void;
      onEnd?: () => void;
    } = {}
  ) => {
    // Cancel first so replaying the current clip cannot clear the new playing state.
    stopPlayback();
    setError(null);
    setIsPlaying(true);
    playback.current = playClips(clips, {
      rate,
      loop: options.loop,
      pauseBetweenMs: options.pauseBetweenMs,
      onStart: options.onStart,
      onInterrupted: options.onInterrupted,
      onFinish: (result) => {
        setIsPlaying(false);
        if (result === 'ended') options.onEnd?.();
        if (result === 'no-voice') setError('No hay una voz danesa disponible en este dispositivo.');
        if (result === 'blocked') setError('Toca Escuchar para volver a intentar.');
        if (result === 'error') setError('No se pudo reproducir el audio. Vuelve a intentarlo.');
      },
    });
  };

  return { isPlaying, error, play, stop };
}

/**
 * Lightweight MediaRecorder hook for Shadowing & "Grabar y comparar" (iOS Safari + Desktop).
 */
export function useVoiceRecorder() {
  const [isRecording, setIsRecording] = useState(false);
  const [isRequesting, setIsRequesting] = useState(false);
  const [recordedUrl, setRecordedUrl] = useState<string | null>(null);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [error, setError] = useState<string | null>(null);
  const capture = useRef<{ recorder: MediaRecorder; stream: MediaStream } | null>(null);
  const url = useRef<string | null>(null);
  const request = useRef(0);

  const release = useCallback(() => {
    request.current += 1;
    const active = capture.current;
    capture.current = null;
    if (active) {
      active.recorder.onstop = null;
      active.recorder.onerror = null;
      if (active.recorder.state !== 'inactive') active.recorder.stop();
      active.stream.getTracks().forEach((track) => track.stop());
    }
    if (url.current) URL.revokeObjectURL(url.current);
    url.current = null;
  }, []);

  useEffect(() => release, [release]);

  const clearRecording = useCallback(() => {
    release();
    setRecordedUrl(null);
    setRecordedBlob(null);
    setIsRecording(false);
    setIsRequesting(false);
    setError(null);
  }, [release]);

  const startRecording = useCallback(async () => {
    stopPlayback();
    clearRecording();
    setIsRequesting(true);
    const currentRequest = request.current;
    let stream: MediaStream | undefined;
    try {
      const input = stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (currentRequest !== request.current) {
        input.getTracks().forEach((track) => track.stop());
        return;
      }
      const recorder = new MediaRecorder(input);
      const chunks: Blob[] = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunks.push(event.data);
      };
      recorder.onstop = () => {
        capture.current = null;
        input.getTracks().forEach((track) => track.stop());
        setIsRecording(false);
        if (chunks.length) {
          const blob = new Blob(chunks, { type: recorder.mimeType || chunks[0]!.type });
          url.current = URL.createObjectURL(blob);
          setRecordedBlob(blob);
          setRecordedUrl(url.current);
        } else {
          setError('La toma quedó vacía. Vuelve a grabar.');
        }
      };
      recorder.onerror = () => {
        clearRecording();
        setError('La grabación se interrumpió. Vuelve a intentarlo.');
      };
      capture.current = { recorder, stream: input };
      recorder.start();
      setIsRecording(true);
    } catch {
      stream?.getTracks().forEach((track) => track.stop());
      if (currentRequest === request.current) setError('No se pudo acceder al micrófono. Comprueba los permisos del navegador.');
    } finally {
      if (currentRequest === request.current) setIsRequesting(false);
    }
  }, [clearRecording]);

  const stopRecording = useCallback(() => {
    const recorder = capture.current?.recorder;
    if (recorder && recorder.state !== 'inactive') recorder.stop();
  }, []);

  return {
    isRecording,
    isRequesting,
    recordedUrl,
    recordedBlob,
    error,
    startRecording,
    stopRecording,
    clearRecording,
  };
}
