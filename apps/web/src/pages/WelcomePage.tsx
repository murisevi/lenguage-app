import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import type { LearningGoal, StudyContext } from '@lenguage/core';
import { ChoiceChips } from '../components/ChoiceChips.tsx';
import { ChoiceQuiz } from '../components/ChoiceQuiz.tsx';
import { useLearner } from '../state/LearnerProvider.tsx';
import { saveStudyContext } from '../state/studyContext.ts';

const GOALS: { value: Exclude<LearningGoal, 'unset'>; label: string }[] = [
  { value: 'live', label: 'Vivir o trabajar en Dinamarca' },
  { value: 'exam', label: 'Aprobar una prueba oficial' },
  { value: 'travel', label: 'Viajar' },
  { value: 'curious', label: 'Por curiosidad' },
];

const CONTEXTS: { value: StudyContext; label: string }[] = [
  { value: 'speak', label: 'Puedo escuchar y hablar' },
  { value: 'listen', label: 'Solo escuchar' },
  { value: 'text_only', label: 'Solo leer' },
];

const NEXT_STEP: Record<Exclude<LearningGoal, 'unset'>, string> = {
  live: 'Empieza por el curso y, cuando quieras, prueba la misión de la panadería: es una situación que vivirás pronto.',
  exam: 'Empieza por el curso. En Progreso verás los niveles de cada prueba oficial y tareas de práctica del mismo tipo.',
  travel: 'Empieza por el curso: saludos, pedir y entender precios llegan en las primeras unidades.',
  curious: 'Empieza por el curso a tu ritmo; cada unidad dura unos 15 minutos.',
};

/** First visit: why the learner studies, what they can do now, and one real task in 90 seconds. */
export function WelcomePage() {
  const { pack, appendEvent } = useLearner();
  const [goal, setGoal] = useState<Exclude<LearningGoal, 'unset'>>('live');
  const [context, setContext] = useState<StudyContext>('speak');
  const [step, setStep] = useState<'ask' | 'task' | 'done'>('ask');
  const [correct, setCorrect] = useState(false);
  const task = pack.firstTask;

  const start = () => {
    saveStudyContext(context);
    void appendEvent({ kind: 'preferences_updated', payload: { preferences: { learningGoal: goal } } });
    setStep(task ? 'task' : 'done');
  };

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-5 py-4">
      <header>
        <p className="text-xs font-bold text-[var(--muted)]">Bienvenida · 90 segundos</p>
        <h1 className="font-display text-3xl font-extrabold tracking-tight">Empieza con algo real</h1>
      </header>

      {step === 'ask' && (
        <section className="flex flex-col gap-5 rounded-[28px] border-2 border-[var(--ink)] bg-[var(--surface)] p-5">
          <ChoiceChips legend={`¿Para qué quieres el ${pack.name.toLowerCase()}?`} value={goal} options={GOALS} onChange={setGoal} />
          <ChoiceChips legend="¿Qué puedes hacer ahora mismo?" value={context} options={CONTEXTS} onChange={setContext} />
          <p className="text-xs text-[var(--muted)]">Puedes cambiar ambas cosas cuando quieras. Los ajustes avanzados están en Progreso.</p>
          <button type="button" onClick={start} className="inline-flex min-h-12 items-center justify-center rounded-full bg-[var(--ink)] px-6 text-sm font-bold text-white">
            Seguir
          </button>
        </section>
      )}

      {step === 'task' && task && (
        <ChoiceQuiz
          header={<p className="text-sm text-[var(--muted)]">Estás en una cafetería de Copenhague y preguntas el precio.</p>}
          questions={[
            {
              id: 'welcome',
              promptEs: task.promptEs,
              ...(context === 'text_only' ? { passage: task.text } : { audio: [{ url: task.audioUrl }], transcript: task.text }),
              options: task.options.map((label) => ({ label })),
              correctIndex: task.correctIndex,
              explanationEs: `«${task.text}» = ${task.translationEs}`,
            },
          ]}
          langTag={pack.id}
          doneLabel="Seguir"
          onAnswer={(answer) => {
            setCorrect(answer.correct);
            void appendEvent({
              kind: 'number_drill_attempt',
              payload: { modeId: 'welcome-price', correct: answer.correct, durationMs: Math.round(answer.durationMs) },
            });
          }}
          onDone={() => setStep('done')}
        />
      )}

      {step === 'done' && (
        <section className="flex flex-col gap-3 rounded-[28px] border-2 border-[var(--ink)] bg-[var(--warm)] p-5">
          <h2 className="font-display text-2xl font-extrabold">{correct ? '¡Lo has entendido!' : 'Ya has oído tu primer precio'}</h2>
          <p className="text-sm">
            Los números daneses se dicen al revés que en español: «toogtredive» es «dos y treinta». Lo practicarás en el curso y en Oído.
          </p>
          <p className="text-sm">{NEXT_STEP[goal]}</p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Link to="/course" className="inline-flex min-h-12 flex-1 items-center justify-center rounded-full bg-[var(--ink)] px-6 text-sm font-bold text-white">
              Empezar el curso
            </Link>
            <Link to="/placement" className="inline-flex min-h-12 flex-1 items-center justify-center rounded-full border border-[var(--ink)] px-6 text-sm font-bold">
              Ya sé algo: prueba de nivel
            </Link>
          </div>
        </section>
      )}
    </div>
  );
}
