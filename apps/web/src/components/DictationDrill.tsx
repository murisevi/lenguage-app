import { Volume2 } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import type { AnswerCheckResult, DictationItem } from '@lenguage/core';
import { sentenceClip } from '../audio/playback.ts';
import { useAudioPlayback } from '../audio/speechEngine.ts';
import { useLearner } from '../state/LearnerProvider.tsx';
import { PlaybackSpeedControl } from './PlaybackSpeedControl.tsx';

type Mode = 'gap' | 'sentence';
const MAX_ATTEMPT_MS = 300_000;

export function DictationDrill({ items }: { items: DictationItem[] }) {
  const { pack, events, recordDictationAttempt } = useLearner();
  const audio = useAudioPlayback();
  const [mode, setMode] = useState<Mode>('gap');
  const [index, setIndex] = useState<number | null>(null);
  const [input, setInput] = useState('');
  const [heard, setHeard] = useState(false);
  const [result, setResult] = useState<AnswerCheckResult | null>(null);
  const startedAtRef = useRef<number | null>(null);
  const solved = useMemo(() => new Set(events.flatMap((event) =>
    event.kind === 'dictation_attempt' && event.payload.mode === mode && event.payload.correct
      ? [event.payload.sentenceId] : []
  )), [events, mode]);
  const firstUnsolved = items.findIndex((entry) => !solved.has(entry.sentence.id));
  const activeIndex = index ?? Math.max(0, firstUnsolved);
  const item = items[activeIndex]!;
  const expected = mode === 'gap' ? item.gap.answer : item.sentence.text;
  const matches = result && (result.isExact || (result.usedFallbackDigraph && result.distance === 0));

  const reset = () => {
    audio.stop();
    setHeard(false);
    setInput('');
    setResult(null);
    startedAtRef.current = null;
  };

  const switchMode = (nextMode: Mode) => {
    if (mode === nextMode) return;
    reset();
    setIndex(null);
    setMode(nextMode);
  };

  return (
    <section className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-display text-xl font-extrabold">Dictado</h2>
        <span className="text-xs font-semibold text-[var(--muted)]">{items.filter((entry) => solved.has(entry.sentence.id)).length}/{items.length} resueltas</span>
      </div>
      <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Dificultad del dictado">
        {([['gap', 'Completar hueco'], ['sentence', 'Frase completa']] as const).map(([id, label]) => (
          <button
            key={id} type="button" aria-pressed={mode === id} onClick={() => switchMode(id)}
            className={`min-h-10 rounded-full border border-[var(--border)] px-3 text-xs font-bold ${mode === id ? 'bg-[var(--ink)] text-white' : 'bg-[var(--bg)]'}`}
          >{label}</button>
        ))}
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button
          type="button" aria-label="Escuchar dictado"
          className="flex h-12 w-12 items-center justify-center rounded-full border-2 border-[var(--ink)] bg-[var(--strand-fluency)]"
          onClick={() => {
            if (startedAtRef.current === null) {
              startedAtRef.current = performance.now();
            }
            setIndex(activeIndex);
            setHeard(false);
            audio.play([sentenceClip(item.sentence, pack.bcp47SpeechTag)], { onEnd: () => setHeard(true) });
          }}
        ><Volume2 className="h-5 w-5" /></button>
        <PlaybackSpeedControl />
      </div>
      {audio.error && <p role="status" className="mt-2 text-xs text-[var(--strand-output)]">{audio.error}</p>}
      {mode === 'gap' && <p lang={pack.id} className="mt-3 text-base font-semibold">{item.gap.before}<span aria-label="hueco">_____</span>{item.gap.after}</p>}
      <form className="mt-3" onSubmit={(event) => {
        event.preventDefault();
        if (!heard || result || !input.trim()) return;
        const check = pack.checkTypedAnswer(input.normalize('NFC'), expected);
        const correct = check.isExact || (check.usedFallbackDigraph && check.distance === 0);
        const durationMs =
          startedAtRef.current !== null
            ? Math.min(MAX_ATTEMPT_MS, Math.max(0, Math.round(performance.now() - startedAtRef.current)))
            : 0;
        setResult(check);
        void recordDictationAttempt({
          sentenceId: item.sentence.id,
          mode,
          correct,
          durationMs,
        });
      }}>
        <input
          type="text" aria-label="Respuesta del dictado" lang={pack.id} autoComplete="off" autoCorrect="off" spellCheck={false}
          value={input} onChange={(event) => setInput(event.target.value)} readOnly={result !== null}
          className="h-12 w-full rounded-2xl border-2 border-[var(--ink)] bg-[var(--surface)] px-4 text-base"
        />
        <div className="mt-2 flex flex-wrap gap-2">
          {!result && pack.specialChars.map((char) => (
            <button type="button" key={char} className="h-10 min-w-10 rounded-xl border border-[var(--border)] font-bold" onClick={() => setInput((value) => value + char)}>{char}</button>
          ))}
          {result ? (
            <button type="button" className="ml-auto h-10 rounded-full bg-[var(--strand-study)] px-4 text-sm font-bold" onClick={() => {
              reset();
              setIndex((activeIndex + 1) % items.length);
            }}>Siguiente dictado</button>
          ) : (
            <button type="submit" disabled={!heard || !input.trim()} className="ml-auto h-10 rounded-full bg-[var(--ink)] px-4 text-sm font-bold text-white disabled:opacity-40">Comprobar</button>
          )}
        </div>
      </form>
      {result && (
        <div role="status" className="mt-3 text-sm">
          <p className="font-bold">{matches ? 'Correcto' : 'Revisa la transcripción'}</p>
          <p lang={pack.id}>{item.sentence.text}</p>
          {item.sentence.translationEs && <p className="text-xs text-[var(--muted)]">{item.sentence.translationEs}</p>}
        </div>
      )}
    </section>
  );
}
