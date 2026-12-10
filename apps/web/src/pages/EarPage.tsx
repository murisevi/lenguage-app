import { Check, Volume2, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { prioritizeContrasts, type LearningEvent, type PhonologicalContrast } from '@lenguage/core';
import {
  nextRecordedTrial,
  recordedTrials,
  reservedTrials,
  summarizePerceptionByPool,
} from '../audio/minimalPairs.ts';
import { useAudioPlayback } from '../audio/speechEngine.ts';
import { DictationDrill } from '../components/DictationDrill.tsx';
import { NumberListening } from '../components/NumberListening.tsx';
import { PlaybackSpeedControl } from '../components/PlaybackSpeedControl.tsx';
import { useLearner } from '../state/LearnerProvider.tsx';

type Trial = ReturnType<typeof recordedTrials>[number];
type Side = 'A' | 'B';
const SAMPLE_SIZE = 10;
const TWO_WEEKS_MS = 14 * 24 * 60 * 60 * 1_000;

const LATENCY_FORMATTER = new Intl.NumberFormat('es-ES', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

function accuracyWindows(contrast: PhonologicalContrast, events: LearningEvent[]) {
  const clips = new Set(recordedTrials(contrast).map(({ pair, speaker }) => JSON.stringify([pair.id, speaker.id])));
  const trials = events.filter((event) => event.kind === 'perception_trial')
    .filter(({ payload }) => payload.contrastId === contrast.id && clips.has(JSON.stringify([payload.pairId, payload.speakerId])))
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  const baseline = trials.slice(0, SAMPLE_SIZE);
  const followup = [];
  if (baseline.length === SAMPLE_SIZE) {
    const firstEligible = Date.parse(baseline[SAMPLE_SIZE - 1]!.createdAt) + TWO_WEEKS_MS;
    const remaining = [...baseline];
    for (const trial of trials.slice(SAMPLE_SIZE)) {
      if (Date.parse(trial.createdAt) < firstEligible) continue;
      const match = remaining.findIndex(({ payload }) => payload.pairId === trial.payload.pairId && payload.speakerId === trial.payload.speakerId);
      if (match < 0) continue;
      remaining.splice(match, 1);
      followup.push(trial);
      if (!remaining.length) break;
    }
  }
  return { baseline: baseline.filter(({ payload }) => payload.correct).length, baselineCount: baseline.length,
    followup: followup.filter(({ payload }) => payload.correct).length, followupCount: followup.length };
}

export function EarPage() {
  const { pack, projection, events, appendEvent } = useLearner();
  const audio = useAudioPlayback();
  const [trial, setTrial] = useState<Trial | undefined>();
  const [trialPool, setTrialPool] = useState<'practice' | 'unseen'>('practice');
  const [fixedContrast, setFixedContrast] = useState<PhonologicalContrast | undefined>();
  const [round, setRound] = useState<PhonologicalContrast[]>([]);
  const [position, setPosition] = useState(0);
  const [target, setTarget] = useState<Side>('A');
  const [heardAt, setHeardAt] = useState<number | null>(null);
  const [chosen, setChosen] = useState<Side | null>(null);

  const sorted = useMemo(() => prioritizeContrasts(pack.contrasts, projection.contrasts), [pack.contrasts, projection.contrasts]);
  const candidates = useMemo(() => sorted.filter((contrast) => recordedTrials(contrast).length > 0), [sorted]);
  const measurements = useMemo(() => pack.contrasts.map((contrast) => ({
    contrast,
    ...accuracyWindows(contrast, events),
    pools: summarizePerceptionByPool(contrast, events),
    unseenClips: reservedTrials(contrast).length,
  })), [pack.contrasts, events]);

  const listen = (current: Trial, side: Side) => {
    setHeardAt(null);
    audio.play([{ url: current.speaker.urls[side] }], { onEnd: () => setHeardAt(performance.now()) });
  };

  const replayComparisonWord = (current: Trial, side: Side) => {
    audio.play([{ url: current.speaker.urls[side] }]);
  };

  const start = (contrast: PhonologicalContrast, previous?: Trial, pool: 'practice' | 'unseen' = 'practice') => {
    const source = pool === 'unseen' ? reservedTrials(contrast) : recordedTrials(contrast);
    const next = nextRecordedTrial(source, previous);
    if (!next) return;
    const side = Math.random() < 0.5 ? 'A' : 'B';
    setTrialPool(pool);
    setTrial(next);
    setTarget(side);
    setChosen(null);
    listen(next, side);
  };

  const startAdaptiveRound = (previous?: Trial) => {
    setFixedContrast(undefined);
    const first = candidates[0];
    if (!first) return;
    const sequence = candidates.length > 1 ? [...candidates.slice(0, 2), first, ...candidates.slice(2)] : [first];
    setRound(sequence);
    setPosition(0);
    start(first, previous);
  };

  const advance = () => {
    if (fixedContrast) {
      start(fixedContrast, trial, trialPool);
    } else if (position + 1 < round.length) {
      setPosition(position + 1);
      start(round[position + 1]!, trial, 'practice');
    } else {
      startAdaptiveRound(trial);
    }
  };

  const answer = (side: Side) => {
    if (!trial || chosen || heardAt === null) return;
    setChosen(side);
    void appendEvent({
      kind: 'perception_trial',
      payload: {
        contrastId: trial.contrast.id, pairId: trial.pair.id, speakerId: trial.speaker.id,
        correct: side === target, latencyMs: Math.round(performance.now() - heardAt),
      },
    });
  };

  const expectedText = trial
    ? target === 'A'
      ? trial.pair.wordA.text
      : trial.pair.wordB.text
    : '';

  return (
    <div className="flex flex-col gap-5">
      <header>
        <h1 className="font-display text-4xl font-extrabold tracking-tight">Oído</h1>
        <a href="/audio/da/creditos.txt" target="_blank" rel="noreferrer" className="text-xs text-[var(--muted)] underline">Créditos de audio</a>
      </header>
      {trial && (
        <section className="rounded-3xl border-2 border-[var(--ink)] bg-[var(--surface)] p-5 shadow-md">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-xs font-bold text-[var(--muted)]">
                {trial.contrast.title}
                {trialPool === 'unseen' ? ' · Material inédito (medición)' : ''}
              </p>
              <h2 className="font-display text-2xl font-extrabold">¿Qué palabra oyes?</h2>
            </div>
            <button type="button" aria-label="Cerrar ejercicio" className="flex h-10 w-10 items-center justify-center rounded-full border border-[var(--border)]" onClick={() => {
              audio.stop();
              setTrial(undefined);
            }}><X className="h-4 w-4" /></button>
          </div>
          <div className="my-4 flex flex-wrap items-center gap-3">
            <button type="button" aria-label="Escuchar palabra" onClick={() => listen(trial, target)}
              className="flex h-12 w-12 items-center justify-center rounded-full border-2 border-[var(--ink)] bg-[var(--strand-fluency)]">
              <Volume2 className="h-5 w-5" />
            </button>
            <PlaybackSpeedControl />
          </div>
          {audio.error && <p role="status" className="mb-3 text-xs text-[var(--strand-output)]">{audio.error}</p>}
          <div className="grid grid-cols-2 gap-3">
            {(['A', 'B'] as const).map((side) => {
              const word = side === 'A' ? trial.pair.wordA : trial.pair.wordB;
              const isTarget = side === target;
              const isWrongChoice = chosen === side && side !== target;
              return (
                <button
                  key={side}
                  type="button"
                  disabled={chosen !== null || heardAt === null}
                  onClick={() => answer(side)}
                  className={`flex min-h-24 flex-col items-center justify-center rounded-2xl border-2 p-3 ${
                    chosen && isTarget
                      ? 'border-[var(--ink)] bg-[var(--strand-study)]'
                      : isWrongChoice
                        ? 'border-dashed border-[var(--strand-output)] bg-[var(--bg)]'
                        : 'border-[var(--ink)] bg-[var(--bg)]'
                  }`}
                >
                  <span lang={pack.id} className="font-display text-2xl font-extrabold">{word.text}</span>
                  <span className="text-xs">{word.glossEs}</span>
                  {chosen && isTarget && (
                    <span className="mt-1 inline-flex items-center gap-1 text-[11px] font-bold">
                      <Check className="h-3.5 w-3.5" /> Correcta
                    </span>
                  )}
                  {isWrongChoice && (
                    <span className="mt-1 inline-flex items-center gap-1 text-[11px] font-bold text-[var(--strand-output)]">
                      <X className="h-3.5 w-3.5" /> Tu elección
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          {chosen && (
            <div className="mt-4 flex flex-col gap-3 border-t border-[var(--border)] pt-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div role="status">
                  <p className="flex items-center gap-1.5 text-sm font-bold">
                    {chosen === target ? (
                      <>
                        <Check className="h-4 w-4 text-[var(--strand-study)]" />
                        Correcto
                      </>
                    ) : (
                      <>
                        <X className="h-4 w-4 text-[var(--strand-output)]" />
                        Era «{expectedText}»
                      </>
                    )}
                  </p>
                  <p className="mt-0.5 max-w-prose text-xs text-[var(--muted)]">{trial.contrast.articulationTipEs}</p>
                </div>
                <button type="button" onClick={advance} className="h-10 rounded-full bg-[var(--ink)] px-5 text-xs font-bold text-white">Siguiente par</button>
              </div>

              {/* QA-31: Replay both words in the minimal pair to compare */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => replayComparisonWord(trial, 'A')}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--bg)] px-3.5 text-xs font-bold hover:border-[var(--ink)]"
                >
                  <Volume2 className="h-3.5 w-3.5" />
                  Escuchar <span lang={pack.id}>{trial.pair.wordA.text}</span>
                </button>
                <button
                  type="button"
                  onClick={() => replayComparisonWord(trial, 'B')}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--bg)] px-3.5 text-xs font-bold hover:border-[var(--ink)]"
                >
                  <Volume2 className="h-3.5 w-3.5" />
                  Escuchar <span lang={pack.id}>{trial.pair.wordB.text}</span>
                </button>
              </div>
            </div>
          )}
        </section>
      )}
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
        <section className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-xl font-extrabold">Pares mínimos</h2>
            {candidates.length > 0 && (
              <button type="button" onClick={() => startAdaptiveRound(trial)} className="h-10 rounded-full bg-[var(--ink)] px-4 text-xs font-bold text-white">Práctica adaptativa</button>
            )}
          </div>
          <ul className="mt-2 divide-y divide-[var(--border)]">
            {sorted.map((contrast) => {
              const trials = recordedTrials(contrast);
              const voices = new Set(trials.map(({ speaker }) => speaker.id)).size;
              const stats = projection.contrasts.get(contrast.id);
              return (
                <li key={contrast.id}>
                  <button type="button" disabled={!voices} onClick={() => {
                    setFixedContrast(contrast);
                    start(contrast, trial);
                  }} className="flex w-full items-center justify-between gap-2 py-3 text-left disabled:opacity-60">
                    <span>
                      <span className="block text-sm font-bold">{contrast.title}</span>
                      <span className="block text-xs text-[var(--muted)]">{voices ? `${voices} ${voices === 1 ? 'voz' : 'voces'}` : 'Grabación pendiente'}</span>
                    </span>
                    {stats && voices > 0 && (
                      <span className="shrink-0 text-right text-xs tabular-nums">
                        {Math.round(stats.accuracy * 100)} % · {LATENCY_FORMATTER.format((stats.averageLatencyMs ?? 0) / 1000)} s
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
          <details className="mt-2 border-t border-[var(--border)] pt-3 text-xs">
            <summary className="cursor-pointer font-bold">Medición: practicado frente a inédito</summary>
            <p className="my-2 text-[var(--muted)]">
              La práctica nunca usa clips reservados para prueba. Así se distingue si reconoces el contraste en voces
              nuevas o solo la grabación de siempre.
            </p>
            <ul className="space-y-2.5">
              {measurements.map((entry) => (
                <li key={entry.contrast.id} className="flex flex-col gap-1 border-b border-[var(--border)]/60 pb-2 last:border-b-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold">{entry.contrast.title}</span>
                    {entry.unseenClips > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setFixedContrast(entry.contrast);
                          start(entry.contrast, trial, 'unseen');
                        }}
                        className="inline-flex min-h-11 items-center rounded-full border border-[var(--ink)] px-3 text-[11px] font-bold"
                      >
                        Probar material inédito
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-x-3 gap-y-0.5 tabular-nums text-[var(--muted)]">
                    <span>
                      Material practicado:{' '}
                      <strong className="text-[var(--ink)]">
                        {entry.pools.practiced.total
                          ? `${entry.pools.practiced.correct}/${entry.pools.practiced.total}`
                          : '0 ensayos'}
                      </strong>
                    </span>
                    <span>
                      Inédito:{' '}
                      <strong className="text-[var(--ink)]">
                        {entry.pools.unseen.total
                          ? `${entry.pools.unseen.correct}/${entry.pools.unseen.total}`
                          : entry.unseenClips > 0
                            ? '0 ensayos'
                            : 'sin grabaciones reservadas'}
                      </strong>
                    </span>
                    <span>
                      14 días: Inicio {entry.baselineCount ? `${entry.baseline}/${entry.baselineCount}` : '—'} · Después{' '}
                      {entry.followupCount ? `${entry.followup}/${entry.followupCount}` : '—'}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          </details>
        </section>
        {pack.listeningLab && pack.listeningLab.dictation.length > 0 && <DictationDrill items={pack.listeningLab.dictation} />}
        {pack.listeningLab && pack.listeningLab.numberModes.length > 0 && <NumberListening modes={pack.listeningLab.numberModes} languageId={pack.id} />}
      </div>
    </div>
  );
}
