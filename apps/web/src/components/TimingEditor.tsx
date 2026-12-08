import { Pause, Play, RotateCcw, Undo2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { applySentenceStarts, type ContentItem, type ContentSentence } from '@lenguage/core';
import { stopPlayback } from '../audio/playback.ts';
import { usePlaybackSpeed } from '../audio/PlaybackSpeedProvider.tsx';
import { PlaybackSpeedControl } from './PlaybackSpeedControl.tsx';

const clock = (ms: number) => {
  const seconds = Math.max(0, ms) / 1000;
  return `${Math.floor(seconds / 60)}:${(seconds % 60).toFixed(1).padStart(4, '0')}`;
};

/**
 * Sentence boundaries by tapping along: the learner listens and marks the moment each sentence
 * starts. Positions are read from the recording, so a slower speed gives the same timestamps.
 */
export function TimingEditor({
  content,
  recordingUrl,
  onSave,
  onCancel,
}: {
  content: ContentItem;
  recordingUrl: string;
  onSave: (sentences: ContentSentence[]) => void;
  onCancel: () => void;
}) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const { rate } = usePlaybackSpeed();
  const [starts, setStarts] = useState<number[]>([]);
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const durationMs = content.durationMs ?? 0;
  const next = content.sentences[starts.length];
  const current = starts.length ? content.sentences[starts.length - 1] : undefined;

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.playbackRate = rate;
    audio.preservesPitch = true;
  }, [rate]);

  useEffect(() => () => audioRef.current?.pause(), []);

  const toggle = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) {
      stopPlayback();
      audio.playbackRate = rate;
      void audio.play();
    } else {
      audio.pause();
    }
  };

  const mark = () => {
    const audio = audioRef.current;
    if (!audio || !next) return;
    if (audio.paused) {
      toggle();
      return;
    }
    setStarts((previous) => [...previous, Math.round(audio.currentTime * 1000)]);
  };

  const restart = () => {
    const audio = audioRef.current;
    if (audio) {
      audio.pause();
      audio.currentTime = 0;
    }
    setStarts([]);
  };

  return (
    <section
      aria-label="Ajustar tiempos de las frases"
      className="rounded-3xl border-2 border-[var(--ink)] bg-[var(--surface)] p-5"
      onKeyDown={(event) => {
        if (event.key === ' ' && event.target === event.currentTarget) {
          event.preventDefault();
          mark();
        }
      }}
      tabIndex={-1}
    >
      <h2 className="font-display text-xl font-extrabold">Ajustar tiempos</h2>
      <p className="mt-1 text-xs text-[var(--muted)]">
        Reproduce el audio y toca el botón grande justo cuando empiece cada frase. Puedes bajar la velocidad: los tiempos se guardan sobre la grabación original.
      </p>
      <audio
        ref={audioRef}
        src={recordingUrl}
        preload="auto"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onTimeUpdate={(event) => setPosition(event.currentTarget.currentTime * 1000)}
      />
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button type="button" onClick={toggle} aria-label={playing ? 'Pausar' : 'Reproducir'}
          className="flex h-12 w-12 items-center justify-center rounded-full border-2 border-[var(--ink)] bg-[var(--strand-fluency)]">
          {playing ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5 fill-current" />}
        </button>
        <span className="text-xs font-semibold tabular-nums">{clock(position)} / {clock(durationMs)}</span>
        <PlaybackSpeedControl />
      </div>

      <div className="mt-4 rounded-2xl bg-[var(--bg)] p-3 text-sm">
        <p className="text-xs font-semibold text-[var(--muted)]">
          {current ? `Sonando: frase ${starts.length} de ${content.sentences.length}` : 'Todavía no has marcado ninguna frase.'}
        </p>
        {current && <p lang={content.languageId} className="font-semibold">{current.text}</p>}
        {next && <p lang={content.languageId} className="mt-2 text-[var(--muted)]">Siguiente: {next.text}</p>}
      </div>

      <button
        type="button"
        onClick={mark}
        disabled={!next}
        className="mt-3 flex min-h-16 w-full items-center justify-center rounded-2xl bg-[var(--ink)] px-4 text-base font-bold text-white disabled:opacity-40"
      >
        {next ? (playing ? `Empieza la frase ${starts.length + 1}` : 'Reproducir y marcar') : 'Todas las frases marcadas'}
      </button>

      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" onClick={() => setStarts((previous) => previous.slice(0, -1))} disabled={!starts.length}
          className="inline-flex h-10 items-center gap-1.5 rounded-full border border-[var(--border)] px-3.5 text-xs font-bold disabled:opacity-40">
          <Undo2 className="h-3.5 w-3.5" /> Deshacer marca
        </button>
        <button type="button" onClick={restart} className="inline-flex h-10 items-center gap-1.5 rounded-full border border-[var(--border)] px-3.5 text-xs font-bold">
          <RotateCcw className="h-3.5 w-3.5" /> Empezar de nuevo
        </button>
        <button type="button" onClick={onCancel} className="ml-auto h-10 rounded-full border border-[var(--border)] px-3.5 text-xs font-bold">
          Cancelar
        </button>
        <button
          type="button"
          disabled={!starts.length}
          onClick={() => {
            const audio = audioRef.current;
            audio?.pause();
            const total = durationMs || Math.round((Number.isFinite(audio?.duration) ? audio!.duration : 0) * 1000);
            onSave(applySentenceStarts(content.sentences, starts, Math.max(total, starts[starts.length - 1]! + 1000)));
          }}
          className="h-10 rounded-full bg-[var(--strand-study)] px-4 text-xs font-bold disabled:opacity-40"
        >
          Guardar {starts.length}/{content.sentences.length}
        </button>
      </div>
      {starts.length > 0 && starts.length < content.sentences.length && (
        <p className="mt-2 text-xs text-[var(--muted)]">Las frases sin marcar se reparten el resto del audio de forma proporcional.</p>
      )}
    </section>
  );
}
