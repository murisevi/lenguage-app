import { Link, useParams } from '@tanstack/react-router';
import { ArrowLeft, CheckCircle2, Circle, Lock, Play } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  getMissionState,
  missionVariant,
  type Mission,
  type MissionPhase,
  type MissionVariant,
} from '@lenguage/core';
import { ChoiceQuiz, type QuizQuestion } from '../components/ChoiceQuiz.tsx';
import { PlaybackSpeedControl } from '../components/PlaybackSpeedControl.tsx';
import { useLearner } from '../state/LearnerProvider.tsx';

const PHASE_LABEL: Record<MissionPhase, string> = {
  baseline: 'Línea de base',
  practice: 'Práctica',
  day7: 'Prueba del día 7',
  day14: 'Prueba del día 14',
};

function formatDay(dayKey: string): string {
  return new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long' }).format(new Date(`${dayKey}T12:00:00`));
}

function transcriptOf(variant: MissionVariant): string {
  return variant.lines.map((line) => `${line.speaker === 'clerk' ? 'Dependiente' : 'Cliente'}: ${line.text}`).join('\n');
}

function variantQuestions(variant: MissionVariant): QuizQuestion[] {
  const clips = variant.lines.map((line) => ({ url: line.audioUrl! }));
  return variant.questions.map((question) => ({
    id: question.id,
    promptEs: question.promptEs,
    audio: clips,
    transcript: transcriptOf(variant),
    options: question.options.map((label) => ({ label })),
    correctIndex: question.correctIndex,
  }));
}

export function MissionPage() {
  const { missionId } = useParams({ from: '/mission/$missionId' });
  const { pack } = useLearner();
  const mission = pack.missions?.find((m) => m.id === missionId);
  if (!mission) {
    return (
      <section className="mx-auto my-10 flex max-w-md flex-col items-center gap-4 rounded-[28px] border-2 border-[var(--ink)] bg-[var(--surface)] p-6 text-center">
        <h1 className="font-display text-2xl font-extrabold">Misión no encontrada</h1>
        <Link to="/course" className="inline-flex h-12 items-center rounded-full bg-[var(--ink)] px-6 text-sm font-bold text-white">
          Volver al curso
        </Link>
      </section>
    );
  }
  return <MissionRunner key={mission.id} mission={mission} />;
}

function MissionRunner({ mission }: { mission: Mission }) {
  const { pack, events, now, appendEvent } = useLearner();
  const state = useMemo(() => getMissionState(mission, events, now), [mission, events, now]);
  const [run, setRun] = useState<{ phase: MissionPhase; queue: string[]; index: number; reviewing: boolean } | null>(null);

  const startRun = () => {
    if (state.phaseDue === 'done') return;
    const queue =
      state.phaseDue === 'practice' ? state.practiceVariantIds.slice(0, 1) : state.pendingCheckVariantIds;
    if (queue.length === 0) return;
    setRun({ phase: state.phaseDue, queue, index: 0, reviewing: false });
  };

  if (run) {
    const variant = missionVariant(mission, run.queue[run.index]!)!;
    const isCheck = run.phase !== 'practice';
    if (run.reviewing) {
      const last = run.index + 1 >= run.queue.length;
      return (
        <div className="mx-auto flex w-full max-w-xl flex-col gap-4 py-4">
          <h1 className="font-display text-2xl font-extrabold">La conversación</h1>
          <ol className="flex flex-col gap-2">
            {variant.lines.map((line, index) => (
              <li key={index} className={`rounded-2xl p-3 ${line.speaker === 'clerk' ? 'bg-[var(--surface)]' : 'bg-[var(--warm)]'}`}>
                <p className="text-[11px] font-bold text-[var(--muted)]">{line.speaker === 'clerk' ? 'Dependiente' : 'Cliente'}</p>
                <p lang={pack.id} className="font-semibold">{line.text}</p>
                <p className="text-xs text-[var(--muted)]">{line.translationEs}</p>
              </li>
            ))}
          </ol>
          <div className="flex flex-col gap-2 sm:flex-row">
            {!last ? (
              <button
                type="button"
                onClick={() => setRun({ ...run, index: run.index + 1, reviewing: false })}
                className="inline-flex min-h-12 flex-1 items-center justify-center rounded-full bg-[var(--ink)] px-6 text-sm font-bold text-white"
              >
                Siguiente conversación
              </button>
            ) : (
              <>
                {!isCheck && state.practiceVariantIds.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setRun({ phase: 'practice', queue: [state.practiceVariantIds[0]!], index: 0, reviewing: false })}
                    className="inline-flex min-h-12 flex-1 items-center justify-center rounded-full bg-[var(--ink)] px-6 text-sm font-bold text-white"
                  >
                    Otra conversación
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setRun(null)}
                  className="inline-flex min-h-12 flex-1 items-center justify-center rounded-full border border-[var(--border)] px-6 text-sm font-bold"
                >
                  Terminar
                </button>
              </>
            )}
          </div>
        </div>
      );
    }
    return (
      <div className="mx-auto flex w-full max-w-xl flex-col gap-4 py-4">
        <button
          type="button"
          onClick={() => setRun(null)}
          className="inline-flex h-10 w-fit items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3.5 text-xs font-bold"
        >
          <ArrowLeft className="h-4 w-4" /> {mission.titleEs}
        </button>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-bold text-[var(--muted)]">
            {PHASE_LABEL[run.phase]} · conversación {run.index + 1} de {run.queue.length}
          </p>
          <PlaybackSpeedControl />
        </div>
        <p className="text-sm text-[var(--muted)]">
          {isCheck
            ? 'Escucha la conversación entera y responde sin mirar el texto. Puedes repetirla; el texto queda disponible, pero cuenta como ayuda.'
            : 'Escucha y responde. Puedes bajar la velocidad o mirar el texto si lo necesitas.'}
        </p>
        <ChoiceQuiz
          key={`${run.phase}-${variant.id}`}
          questions={variantQuestions(variant)}
          langTag={pack.id}
          doneLabel="Ver la conversación"
          onAnswer={(answer) =>
            void appendEvent({
              kind: 'mission_attempt',
              payload: {
                missionId: mission.id,
                variantId: variant.id,
                phase: run.phase,
                questionId: answer.questionId,
                correct: answer.correct,
                replays: answer.replays,
                usedTranscript: answer.usedTranscript,
                durationMs: Math.round(answer.durationMs),
              },
            })
          }
          onDone={() => setRun({ ...run, reviewing: true })}
        />
      </div>
    );
  }

  const steps: { phase: MissionPhase; done: boolean; note: string }[] = [
    {
      phase: 'baseline',
      done: state.phaseDue !== 'baseline',
      note: state.startedOn ? `Hecha el ${formatDay(state.startedOn)}` : 'Hoy: dos conversaciones nuevas',
    },
    { phase: 'practice', done: false, note: 'Conversaciones cortas cualquier día de la semana' },
    {
      phase: 'day7',
      done: state.phaseDue === 'day14' || state.phaseDue === 'done' || (state.phaseDue === 'practice' && state.results.day7.attempts > 0),
      note: state.startedOn ? `Desde el ${formatDay(addDaysKey(state.startedOn, 7))}` : 'Siete días después de la línea de base',
    },
    {
      phase: 'day14',
      done: state.phaseDue === 'done',
      note: state.startedOn ? `Desde el ${formatDay(addDaysKey(state.startedOn, 14))}` : 'Catorce días después',
    },
  ];

  const primaryLabel =
    state.phaseDue === 'baseline'
      ? 'Hacer la línea de base'
      : state.phaseDue === 'practice'
        ? 'Practicar una conversación'
        : state.phaseDue === 'done'
          ? null
          : `Hacer la ${PHASE_LABEL[state.phaseDue].toLowerCase()}`;

  return (
    <div className="flex flex-col gap-5 py-2">
      <Link to="/course" className="inline-flex h-10 w-fit items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3.5 text-xs font-bold">
        <ArrowLeft className="h-4 w-4" /> Curso
      </Link>
      <header>
        <p className="text-xs font-bold text-[var(--muted)]">Misión de una semana</p>
        <h1 className="font-display text-3xl font-extrabold tracking-tight">{mission.titleEs}</h1>
        <p className="mt-1 text-sm text-[var(--muted)]">{mission.situationEs}</p>
        <p className="mt-2 text-sm font-semibold">Objetivo: {mission.goalEs}</p>
      </header>

      <ol className="grid gap-2 sm:grid-cols-4" aria-label="Fases de la misión">
        {steps.map((step) => {
          const current = state.phaseDue === step.phase;
          const Icon = step.done ? CheckCircle2 : current ? Play : step.phase === 'practice' ? Circle : Lock;
          return (
            <li
              key={step.phase}
              className={`flex flex-col gap-1 rounded-2xl p-3 ${current ? 'border-2 border-[var(--ink)] bg-[var(--warm)]' : 'border border-[var(--border)] bg-[var(--surface)]'}`}
            >
              <span className="flex items-center gap-1.5 text-sm font-bold">
                <Icon className="h-4 w-4" aria-hidden="true" /> {PHASE_LABEL[step.phase]}
                {step.done && <span className="sr-only">(hecha)</span>}
                {current && <span className="sr-only">(toca ahora)</span>}
              </span>
              <span className="text-xs text-[var(--muted)]">{step.note}</span>
            </li>
          );
        })}
      </ol>

      {primaryLabel ? (
        <button
          type="button"
          onClick={startRun}
          className="inline-flex min-h-14 items-center justify-center gap-2 rounded-full bg-[var(--ink)] px-6 text-base font-bold text-white"
        >
          <Play className="h-4 w-4 fill-current" /> {primaryLabel}
        </button>
      ) : (
        <p className="rounded-2xl bg-[var(--warm)] p-4 text-sm font-semibold">Has terminado las tres pruebas de esta misión.</p>
      )}
      {state.phaseDue === 'practice' && state.nextCheckOn && (
        <p className="text-xs text-[var(--muted)]">La próxima prueba se abre el {formatDay(state.nextCheckOn)} con conversaciones y voces que no has oído en la práctica.</p>
      )}

      <section className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <h2 className="font-display text-lg font-extrabold">Resultados</h2>
        <p className="text-xs text-[var(--muted)]">Aciertos a la primera y sin mirar el texto, sobre preguntas respondidas.</p>
        <table className="mt-3 w-full text-sm">
          <tbody>
            {(['baseline', 'day7', 'day14', 'practice'] as MissionPhase[]).map((phase) => {
              const result = state.results[phase];
              return (
                <tr key={phase} className="border-t border-[var(--border)]">
                  <th scope="row" className="py-2 text-left font-semibold">{PHASE_LABEL[phase]}</th>
                  <td className="py-2 text-right tabular-nums">
                    {result.attempts > 0 ? `${result.firstTryCorrect} de ${result.attempts}` : '—'}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="mt-3 text-[11px] text-[var(--muted)]">
          Las voces son sintéticas ({mission.voices.map((voice) => voice.id).join(', ')}) mientras no haya grabaciones humanas. Las
          pruebas usan voces y conversaciones que no aparecen en la práctica, para medir si entiendes material nuevo.
        </p>
      </section>
    </div>
  );
}

function addDaysKey(dayKey: string, days: number): string {
  return new Date(Date.parse(`${dayKey}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}
