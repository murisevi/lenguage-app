import { Link } from '@tanstack/react-router';
import { getNextReviewForecast } from '@lenguage/core';
import { AudioWaveform, BookOpen, CheckCircle2, Play, Volume2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useAudioPlayback } from '../audio/speechEngine.ts';
import { ChoiceChips } from '../components/ChoiceChips.tsx';
import { PlaybackSpeedControl } from '../components/PlaybackSpeedControl.tsx';
import { ReviewLoadPanel } from '../components/ReviewLoadPanel.tsx';
import { useLearner } from '../state/LearnerProvider.tsx';
import { courseVocabulary, formatNextReview, practiceScopes, reviewRounds, ROUND_SIZE, shuffledVocabulary, studiedVocabulary, type VocabularyWord } from '../state/vocabulary.ts';

const primary = 'inline-flex min-h-12 items-center justify-center rounded-full bg-[var(--ink)] px-5 font-bold text-white disabled:opacity-45';
const secondary = 'inline-flex min-h-12 items-center justify-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 font-bold';
const panel = 'flex flex-col gap-3 rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5';
const tool = 'flex items-start gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 transition hover:border-[var(--ink)]';

function FreePractice({ words, onExit }: { words: VocabularyWord[]; onExit: () => void }) {
  const { pack } = useLearner();
  const audio = useAudioPlayback();
  const [deck, setDeck] = useState(() => shuffledVocabulary(words));
  const [start, setStart] = useState(0);
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [correct, setCorrect] = useState(0);
  const end = Math.min(start + ROUND_SIZE, deck.length);
  const word = deck[index];
  const advance = (remembered: boolean) => {
    audio.stop();
    if (remembered) setCorrect(correct + 1);
    setRevealed(false);
    setIndex(index + 1);
  };
  if (index >= end || !word) {
    return (
      <section className={panel}>
        <h1 className="font-display text-3xl font-extrabold">Ronda completada</h1>
        <p>Has recordado {correct} de {end - start} palabras y expresiones.</p>
        <button type="button" className={primary} onClick={() => {
          if (end === deck.length) {
            setDeck(shuffledVocabulary(words));
            setIndex(0);
            setStart(0);
          } else {
            setStart(end);
          }
          setCorrect(0);
        }}>Seguir practicando</button>
        <button type="button" className={secondary} onClick={onExit}>Volver a Repaso</button>
      </section>
    );
  }
  return (
    <section className={panel}>
      <div className="flex items-center justify-between">
        <h1 className="font-display text-2xl font-extrabold">Práctica libre</h1>
        <button type="button" className="text-sm font-bold underline" onClick={onExit}>Salir</button>
      </div>
      <p className="text-sm text-[var(--muted)]">Palabra {index - start + 1} de {end - start}</p>
      <PlaybackSpeedControl />
      <div className="flex items-center gap-3 py-4">
        <button type="button" aria-label={`Escuchar ${word.display}`} className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-[var(--strand-fluency)]"
          onClick={() => audio.play([word.audioUrl ? { url: word.audioUrl } : { text: word.display, langTag: pack.bcp47SpeechTag }])}>
          <Volume2 className="h-5 w-5" />
        </button>
        <strong className="text-2xl" lang={pack.id}>{word.display}</strong>
      </div>
      {audio.error && <p role="status">{audio.error}</p>}
      {revealed ? <>
        <p className="text-xl">{word.glossEs}</p>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" className={secondary} onClick={() => advance(false)}>Me costó</button>
          <button type="button" className={primary} onClick={() => advance(true)}>La recordé</button>
        </div>
      </> : <button type="button" className={primary} onClick={() => setRevealed(true)}>Mostrar significado</button>}
    </section>
  );
}

function plural(count: number, one: string, many: string) {
  return `${count} ${count === 1 ? one : many}`;
}

export function ReviewPage() {
  const { pack, nodeMap, events, historyLoaded, rescuePlan, projection, now } = useLearner();
  const groups = useMemo(() => courseVocabulary(pack), [pack]);
  const studied = useMemo(() => studiedVocabulary(groups, events, nodeMap), [groups, events, nodeMap]);
  const scopes = useMemo(() => practiceScopes(studied), [studied]);
  const forecast = useMemo(() => getNextReviewForecast(projection, pack, now), [projection, pack, now]);
  const [scopeValue, setScopeValue] = useState('');
  const [round, setRound] = useState<VocabularyWord[] | null>(null);
  if (!historyLoaded) return <p role="status">Cargando tu historial…</p>;
  if (round) return <FreePractice words={round} onExit={() => setRound(null)} />;

  const due = rescuePlan.dueCount;
  const rounds = reviewRounds(due);
  // Falls back to everything studied if the chosen unit is no longer on the list.
  const scope = scopes.find(option => option.value === scopeValue) ?? scopes[0]!;
  const total = scope.words.length;
  const roundSize = Math.min(ROUND_SIZE, total);
  const summary = [
    plural(studied.all.length, 'palabra estudiada', 'palabras estudiadas'),
    studied.units.length > 0 && plural(studied.units.length, 'unidad completada', 'unidades completadas'),
    studied.saved.length > 0 && plural(studied.saved.length, 'guardada', 'guardadas'),
  ].filter(Boolean).join(' · ');

  return (
    <div className="flex flex-col gap-5">
      <header>
        <h1 className="font-display text-4xl font-extrabold tracking-tight">Repaso</h1>
        <p className="text-xs font-medium text-[var(--muted)]">{summary}</p>
      </header>

      {due > 0 ? (
        <section aria-labelledby="review-due" className="flex flex-col gap-4 rounded-[28px] border-2 border-[var(--ink)] bg-[var(--strand-fluency)] p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
          <div>
            <span className="inline-flex items-center rounded-full bg-[var(--ink)] px-3 py-1 text-xs font-bold text-white">Toca hoy</span>
            <h2 id="review-due" className="mt-3 flex flex-wrap items-baseline gap-x-2.5">
              <span className="font-display text-5xl font-extrabold leading-none tabular-nums">{due}</span>
              <span className="text-lg font-bold">{due === 1 ? 'tarjeta pendiente' : 'tarjetas pendientes'}</span>
            </h2>
            <p className="mt-1.5 text-sm text-[var(--ink)]/80">
              En {plural(rounds, 'ronda', 'rondas')} de hasta {ROUND_SIZE} · escuchas, recuerdas y compruebas
            </p>
          </div>
          <Link to="/review/pending" className="inline-flex h-12 flex-none items-center justify-center gap-2 rounded-full bg-[var(--ink)] px-6 text-sm font-bold text-white transition hover:opacity-90">
            <Play className="h-4 w-4 fill-current" />
            Empezar repaso
          </Link>
        </section>
      ) : (
        <section aria-labelledby="review-done" className="flex items-center gap-3 rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5">
          <CheckCircle2 className="h-7 w-7 flex-none text-[var(--strand-study)]" />
          <div>
            <h2 id="review-done" className="font-display text-xl font-extrabold">Estás al día</h2>
            {forecast && (
              <p className="text-sm text-[var(--muted)]">
                Próximo repaso: {formatNextReview(forecast.dayKey, now)} · {plural(forecast.count, 'tarjeta', 'tarjetas')}
              </p>
            )}
          </div>
        </section>
      )}

      <section aria-labelledby="review-free" className="flex flex-col gap-4 rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6">
        <div>
          <h2 id="review-free" className="font-display text-2xl font-extrabold tracking-tight">Practicar lo estudiado</h2>
          <p className="mt-1 text-sm text-[var(--muted)]">Elige qué quieres practicar. No cambia las fechas de tus repasos.</p>
        </div>
        {studied.all.length ? <>
          <ChoiceChips legend="Qué quieres practicar" hideLegend value={scope.value} onChange={setScopeValue}
            options={scopes.map(option => ({ value: option.value, code: option.code, label: option.label, count: option.words.length, title: option.label }))} />
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] pt-4">
            <p className="text-sm text-[var(--muted)]">
              {total > ROUND_SIZE
                ? `Ronda de ${ROUND_SIZE} palabras al azar de las ${total}`
                : total === 1 ? '1 palabra' : `Todas las ${total} palabras, en orden aleatorio`}
            </p>
            <button type="button" disabled={!total} onClick={() => setRound(scope.words)}
              className={`inline-flex h-12 items-center justify-center rounded-full px-6 text-sm font-bold transition disabled:opacity-45 ${
                due > 0 ? 'border-2 border-[var(--ink)] bg-[var(--surface)] hover:bg-[var(--warm)]' : 'bg-[var(--ink)] text-white hover:opacity-90'
              }`}>
              Practicar {plural(roundSize, 'palabra', 'palabras')}
            </button>
          </div>
        </> : <p className="text-sm">Completa una unidad o guarda una palabra desde el lector para practicarla aquí. <Link className="font-bold underline" to="/course">Ir al curso</Link></p>}
      </section>

      {projection.cards.size > 0 && <ReviewLoadPanel />}

      <div className="grid gap-3 sm:grid-cols-2">
        <Link to="/course/vocabulary" className={tool}>
          <span className="grid h-10 w-10 flex-none place-items-center rounded-full bg-[var(--strand-fluency)]"><BookOpen className="h-5 w-5" /></span>
          <span><span className="block font-bold">Vocabulario</span><span className="block text-xs text-[var(--muted)]">Consulta las palabras de las {groups.length} unidades, con audio</span></span>
        </Link>
        <Link to="/ear" className={tool}>
          <span className="grid h-10 w-10 flex-none place-items-center rounded-full bg-[var(--strand-input)]/15 text-[var(--strand-input)]"><AudioWaveform className="h-5 w-5" /></span>
          <span><span className="block font-bold">Oído</span><span className="block text-xs text-[var(--muted)]">Distingue sonidos que se parecen</span></span>
        </Link>
      </div>
    </div>
  );
}
