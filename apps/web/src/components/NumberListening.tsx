import { Hash, Volume2 } from 'lucide-react';
import { useRef, useState } from 'react';
import type { NumberListeningMode } from '@lenguage/core';
import { useAudioPlayback } from '../audio/speechEngine.ts';
import { usePlaybackSpeed } from '../audio/PlaybackSpeedProvider.tsx';
import { useLearner } from '../state/LearnerProvider.tsx';
import { PlaybackSpeedControl } from './PlaybackSpeedControl.tsx';

const MAX_ATTEMPT_MS = 300_000;

export function NumberListening({ modes, languageId }: { modes: NumberListeningMode[]; languageId: string }) {
  const { recordNumberDrillAttempt } = useLearner();
  const { rate } = usePlaybackSpeed();
  const audio = useAudioPlayback();
  const [mode, setMode] = useState(() => modes[0]!);
  const [item, setItem] = useState(() => mode.generate());
  const [input, setInput] = useState('');
  const [heard, setHeard] = useState(false);
  const [result, setResult] = useState<boolean | null>(null);
  const [score, setScore] = useState({ right: 0, total: 0 });
  const startedAtRef = useRef<number | null>(null);

  const next = (option: NumberListeningMode) => {
    audio.stop();
    const generated = option.generate();
    setItem(generated.answer === item.answer ? option.generate() : generated);
    setInput('');
    setHeard(false);
    setResult(null);
    startedAtRef.current = null;
  };

  return (
    <section className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-display text-xl font-extrabold">
          <Hash className="h-5 w-5" /> Números, horas y precios
        </h2>
        <span className="text-xs font-semibold tabular-nums text-[var(--muted)]">{score.right}/{score.total} aciertos</span>
      </div>
      <div className="mt-3 flex flex-wrap gap-1.5" aria-label="Tipo de ejercicio" role="group">
        {modes.map((option) => (
          <button
            type="button" key={option.id} aria-pressed={mode.id === option.id}
            className={`min-h-10 rounded-full border border-[var(--border)] px-3 text-xs font-bold ${mode.id === option.id ? 'bg-[var(--ink)] text-white' : 'bg-[var(--bg)]'}`}
            onClick={() => {
              if (option === mode) return;
              setMode(option);
              setScore({ right: 0, total: 0 });
              next(option);
            }}
          >
            {option.label}
          </button>
        ))}
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button
          type="button" aria-label="Escuchar número"
          className="flex h-12 w-12 items-center justify-center rounded-full border-2 border-[var(--ink)] bg-[var(--strand-fluency)]"
          onClick={() => {
            if (startedAtRef.current === null) {
              startedAtRef.current = performance.now();
            }
            setHeard(false);
            audio.play(item.audioUrls.map((url) => ({ url })), { onEnd: () => setHeard(true) });
          }}
        >
          <Volume2 className="h-5 w-5" />
        </button>
        <PlaybackSpeedControl />
      </div>
      {mode.id === 'purchase' && (
        <p className="mt-2 text-xs text-[var(--muted)]">
          Escucha los dos importes: el vendedor rectifica («nej undskyld, det bliver…»). Escribe el precio final.
        </p>
      )}
      {audio.error && <p role="status" className="mt-2 text-xs text-[var(--strand-output)]">{audio.error}</p>}
      <form className="mt-3 flex flex-wrap gap-2" onSubmit={(event) => {
        event.preventDefault();
        if (!heard || result !== null || !input.trim()) return;
        const correct = item.accepts(input);
        const durationMs =
          startedAtRef.current !== null
            ? Math.min(MAX_ATTEMPT_MS, Math.max(0, Math.round(performance.now() - startedAtRef.current)))
            : 0;
        setResult(correct);
        setScore((previous) => ({ right: previous.right + Number(correct), total: previous.total + 1 }));
        void recordNumberDrillAttempt({ modeId: mode.id, correct, durationMs, speed: rate });
      }}>
        <input
          type="text" inputMode={mode.inputMode} aria-label="Respuesta en cifras" placeholder={`Ej. ${mode.example}`}
          value={input} onChange={(event) => setInput(event.target.value)} readOnly={result !== null}
          className="h-12 min-w-0 flex-1 rounded-2xl border-2 border-[var(--ink)] bg-[var(--surface)] px-4 text-base tabular-nums"
        />
        {result === null ? (
          <button
            type="submit" disabled={!heard || !input.trim()}
            className="h-12 rounded-full bg-[var(--ink)] px-5 text-sm font-bold text-white disabled:opacity-40"
          >Comprobar</button>
        ) : (
          <button type="button" onClick={() => next(mode)} className="h-12 rounded-full bg-[var(--strand-study)] px-5 text-sm font-bold">Siguiente</button>
        )}
      </form>
      {result !== null && (
        <div className="mt-3 text-sm" role="status">
          <p className="font-bold">{result ? 'Correcto' : 'Respuesta esperada'} · {item.answer}</p>
          <p lang={languageId}>{item.spoken}</p>
          {item.explanationEs && <p className="text-xs text-[var(--muted)]">{item.explanationEs}</p>}
        </div>
      )}
    </section>
  );
}
