import { Pause, Play, RotateCcw, Square, Undo2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  applySentenceStarts,
  estimateSentenceTimings,
  type ContentItem,
  type ContentSentence,
} from '@lenguage/core';
import { stopPlayback } from '../audio/playback.ts';
import { usePlaybackSpeed } from '../audio/PlaybackSpeedProvider.tsx';
import { PlaybackSpeedControl } from './PlaybackSpeedControl.tsx';

const NUDGE_MS = 200;
const MIN_SENTENCE_MS = 100;

const decimalEs = new Intl.NumberFormat('es-ES', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

const clock = (ms: number): string => {
  const tenths = Math.round(Math.max(0, ms) / 100);
  const totalSeconds = tenths / 10;
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds - mins * 60;
  const formatted = decimalEs.format(secs);
  return `${mins}:${secs < 10 ? `0${formatted}` : formatted}`;
};

function hasExistingTimings(sentences: readonly ContentSentence[]): boolean {
  return sentences.length > 0 && sentences.every((s) => typeof s.startMs === 'number' && typeof s.endMs === 'number');
}

/**
 * Sentence boundaries by tapping along, with automatic −0,25 s reaction-time compensation and
 * per-sentence fine-tuning & preview playback.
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
  const previewEndMsRef = useRef<number | null>(null);
  const { rate } = usePlaybackSpeed();

  const [starts, setStarts] = useState<number[]>([]);
  const [playing, setPlaying] = useState(false);
  const [previewSentenceIdx, setPreviewSentenceIdx] = useState<number | null>(null);
  const [position, setPosition] = useState(0);
  const [mediaDurationMs, setMediaDurationMs] = useState(content.durationMs ?? 0);
  const [editedSentences, setEditedSentences] = useState<ContentSentence[] | null>(() =>
    hasExistingTimings(content.sentences) ? content.sentences.map((s) => ({ ...s })) : null
  );
  const [hasFineTuned, setHasFineTuned] = useState(false);

  const durationMs = content.durationMs ?? mediaDurationMs;
  const next = content.sentences[starts.length];
  const current = starts.length ? content.sentences[starts.length - 1] : undefined;

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.playbackRate = rate;
    audio.preservesPitch = true;
  }, [rate]);

  useEffect(() => () => audioRef.current?.pause(), []);

  const computedSentences = useMemo(() => {
    if (editedSentences) return editedSentences;
    if (starts.length > 0) {
      const total = Math.max(durationMs, starts[starts.length - 1]! + 1000);
      return applySentenceStarts(content.sentences, starts, total);
    }
    if (durationMs > 0) {
      return estimateSentenceTimings(content.sentences, durationMs);
    }
    return content.sentences;
  }, [content.sentences, durationMs, editedSentences, starts]);

  const stopPreview = () => {
    previewEndMsRef.current = null;
    setPreviewSentenceIdx(null);
  };

  const toggle = () => {
    const audio = audioRef.current;
    if (!audio) return;
    stopPreview();
    if (audio.paused) {
      stopPlayback();
      audio.playbackRate = rate;
      void audio.play();
    } else {
      audio.pause();
    }
  };

  const applyTaps = (nextStarts: number[]) => {
    setStarts(nextStarts);
    if (nextStarts.length > 0) {
      const total = Math.max(durationMs, nextStarts[nextStarts.length - 1]! + 1000);
      setEditedSentences(applySentenceStarts(content.sentences, nextStarts, total));
    } else {
      setEditedSentences(hasExistingTimings(content.sentences) ? content.sentences.map((s) => ({ ...s })) : null);
    }
  };

  const mark = () => {
    const audio = audioRef.current;
    if (!audio || !next) return;
    stopPreview();
    if (audio.paused) {
      toggle();
      return;
    }
    const nextStarts = [...starts, Math.round(audio.currentTime * 1000)];
    applyTaps(nextStarts);
  };

  const restart = () => {
    const audio = audioRef.current;
    stopPreview();
    if (audio) {
      audio.pause();
      audio.currentTime = 0;
    }
    setStarts([]);
    setHasFineTuned(false);
    setEditedSentences(hasExistingTimings(content.sentences) ? content.sentences.map((s) => ({ ...s })) : null);
  };

  const previewSentence = (idx: number) => {
    const audio = audioRef.current;
    const sentence = computedSentences[idx];
    if (!audio || !sentence || typeof sentence.startMs !== 'number' || typeof sentence.endMs !== 'number') return;

    if (previewSentenceIdx === idx && !audio.paused) {
      audio.pause();
      stopPreview();
      return;
    }

    stopPlayback();
    audio.playbackRate = rate;
    audio.currentTime = Math.max(0, sentence.startMs) / 1000;
    previewEndMsRef.current = sentence.endMs;
    setPreviewSentenceIdx(idx);
    void audio.play();
  };

  const nudgeBoundary = (idx: number, edge: 'start' | 'end', deltaMs: number) => {
    const base = computedSentences.map((s) => ({ ...s }));
    const target = base[idx];
    if (!target || typeof target.startMs !== 'number' || typeof target.endMs !== 'number') return;

    const maxDuration = Math.max(
      durationMs,
      base[base.length - 1]?.endMs ?? 0
    );

    if (edge === 'start') {
      const prev = idx > 0 ? base[idx - 1] : undefined;
      const minStart = prev && typeof prev.startMs === 'number' ? prev.startMs + MIN_SENTENCE_MS : 0;
      const maxStart = Math.max(minStart, target.endMs - MIN_SENTENCE_MS);
      const nextStart = Math.min(maxStart, Math.max(minStart, Math.round(target.startMs + deltaMs)));
      const wasContiguous = prev && prev.endMs === target.startMs;
      target.startMs = nextStart;
      if (prev && (wasContiguous || (typeof prev.endMs === 'number' && prev.endMs > nextStart))) {
        prev.endMs = nextStart;
      }
    } else {
      const following = idx + 1 < base.length ? base[idx + 1] : undefined;
      const minEnd = target.startMs + MIN_SENTENCE_MS;
      const maxEnd =
        following && typeof following.endMs === 'number'
          ? Math.max(minEnd, following.endMs - MIN_SENTENCE_MS)
          : Math.max(minEnd, maxDuration);
      const nextEnd = Math.min(maxEnd, Math.max(minEnd, Math.round(target.endMs + deltaMs)));
      const wasContiguous = following && following.startMs === target.endMs;
      target.endMs = nextEnd;
      if (following && (wasContiguous || (typeof following.startMs === 'number' && following.startMs < nextEnd))) {
        following.startMs = nextEnd;
      }
    }

    setEditedSentences(base);
    setHasFineTuned(true);
  };

  const canSave = starts.length > 0 || hasFineTuned;
  const showFineTuneList = computedSentences.every(
    (s) => typeof s.startMs === 'number' && typeof s.endMs === 'number'
  );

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
      <p className="mt-1 text-xs text-[var(--muted)]">
        Al marcar cada inicio se compensa automáticamente tu tiempo de reacción (−0,25 s) para que la frase no empiece cortada.
      </p>

      <audio
        ref={audioRef}
        src={recordingUrl}
        preload="auto"
        onLoadedMetadata={(event) => {
          const d = event.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) {
            setMediaDurationMs(Math.round(d * 1000));
          }
        }}
        onPlay={() => setPlaying(true)}
        onPause={() => {
          setPlaying(false);
          if (previewEndMsRef.current !== null && audioRef.current) {
            const currentMs = audioRef.current.currentTime * 1000;
            if (currentMs >= previewEndMsRef.current - 50) {
              stopPreview();
            }
          }
        }}
        onEnded={() => {
          setPlaying(false);
          stopPreview();
        }}
        onTimeUpdate={(event) => {
          const currentMs = event.currentTarget.currentTime * 1000;
          setPosition(currentMs);
          if (previewEndMsRef.current !== null && currentMs >= previewEndMsRef.current) {
            event.currentTarget.pause();
            stopPreview();
          }
        }}
      />

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={toggle}
          aria-label={playing ? 'Pausar' : 'Reproducir'}
          className="flex h-12 w-12 items-center justify-center rounded-full border-2 border-[var(--ink)] bg-[var(--strand-fluency)]"
        >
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

      {/* Per-sentence fine-tuning & preview */}
      {showFineTuneList && (
        <div className="mt-4 border-t border-[var(--border)] pt-3">
          <p className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
            Ajuste fino por frase
          </p>
          <ul className="mt-2 flex max-h-72 flex-col gap-2 overflow-y-auto pr-1">
            {computedSentences.map((sentence, idx) => {
              const isPreviewing = previewSentenceIdx === idx && playing;
              return (
                <li
                  key={sentence.id}
                  className="flex flex-col gap-2 rounded-2xl border border-[var(--border)] bg-[var(--bg)] p-3 text-xs"
                >
                  <div className="flex items-start gap-2">
                    <button
                      type="button"
                      aria-label={isPreviewing ? `Detener frase ${idx + 1}` : `Escuchar frase ${idx + 1}`}
                      onClick={() => previewSentence(idx)}
                      className="flex h-8 w-8 flex-none items-center justify-center rounded-full border border-[var(--ink)] bg-[var(--strand-fluency)]"
                    >
                      {isPreviewing ? <Square className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5 fill-current" />}
                    </button>
                    <div className="min-w-0 flex-1">
                      <p lang={content.languageId} className="font-semibold leading-snug">
                        {idx + 1}. {sentence.text}
                      </p>
                      <p className="mt-0.5 text-[11px] tabular-nums text-[var(--muted)]">
                        {clock(sentence.startMs ?? 0)} – {clock(sentence.endMs ?? 0)}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-semibold text-[var(--muted)]">Inicio:</span>
                    <button
                      type="button"
                      aria-label={`Adelantar inicio de frase ${idx + 1} 0,2 segundos`}
                      onClick={() => nudgeBoundary(idx, 'start', -NUDGE_MS)}
                      className="h-7 rounded-full border border-[var(--border)] bg-[var(--surface)] px-2 font-bold tabular-nums hover:border-[var(--ink)]"
                    >
                      −0,2 s
                    </button>
                    <button
                      type="button"
                      aria-label={`Retrasar inicio de frase ${idx + 1} 0,2 segundos`}
                      onClick={() => nudgeBoundary(idx, 'start', NUDGE_MS)}
                      className="h-7 rounded-full border border-[var(--border)] bg-[var(--surface)] px-2 font-bold tabular-nums hover:border-[var(--ink)]"
                    >
                      +0,2 s
                    </button>
                    <span className="ml-2 text-[11px] font-semibold text-[var(--muted)]">Fin:</span>
                    <button
                      type="button"
                      aria-label={`Acortar fin de frase ${idx + 1} 0,2 segundos`}
                      onClick={() => nudgeBoundary(idx, 'end', -NUDGE_MS)}
                      className="h-7 rounded-full border border-[var(--border)] bg-[var(--surface)] px-2 font-bold tabular-nums hover:border-[var(--ink)]"
                    >
                      −0,2 s
                    </button>
                    <button
                      type="button"
                      aria-label={`Alargar fin de frase ${idx + 1} 0,2 segundos`}
                      onClick={() => nudgeBoundary(idx, 'end', NUDGE_MS)}
                      className="h-7 rounded-full border border-[var(--border)] bg-[var(--surface)] px-2 font-bold tabular-nums hover:border-[var(--ink)]"
                    >
                      +0,2 s
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => applyTaps(starts.slice(0, -1))}
          disabled={!starts.length}
          className="inline-flex h-10 items-center gap-1.5 rounded-full border border-[var(--border)] px-3.5 text-xs font-bold disabled:opacity-40"
        >
          <Undo2 className="h-3.5 w-3.5" /> Deshacer marca
        </button>
        <button
          type="button"
          onClick={restart}
          className="inline-flex h-10 items-center gap-1.5 rounded-full border border-[var(--border)] px-3.5 text-xs font-bold"
        >
          <RotateCcw className="h-3.5 w-3.5" /> Empezar de nuevo
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="ml-auto h-10 rounded-full border border-[var(--border)] px-3.5 text-xs font-bold"
        >
          Cancelar
        </button>
        <button
          type="button"
          disabled={!canSave}
          onClick={() => {
            const audio = audioRef.current;
            stopPreview();
            audio?.pause();
            if (editedSentences) {
              onSave(editedSentences);
            } else {
              const total =
                durationMs || Math.round((Number.isFinite(audio?.duration) ? audio!.duration : 0) * 1000);
              onSave(
                applySentenceStarts(
                  content.sentences,
                  starts,
                  Math.max(total, (starts[starts.length - 1] ?? 0) + 1000)
                )
              );
            }
          }}
          className="h-10 rounded-full bg-[var(--strand-study)] px-4 text-xs font-bold disabled:opacity-40"
        >
          {starts.length > 0 ? `Guardar ${starts.length}/${content.sentences.length}` : 'Guardar ajustes'}
        </button>
      </div>
      {starts.length > 0 && starts.length < content.sentences.length && (
        <p className="mt-2 text-xs text-[var(--muted)]">Las frases sin marcar se reparten el resto del audio de forma proporcional.</p>
      )}
    </section>
  );
}
