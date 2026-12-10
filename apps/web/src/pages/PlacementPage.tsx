import { Link } from '@tanstack/react-router';
import { useMemo, useState } from 'react';
import { buildPlacementCheck, placementResult } from '@lenguage/core';
import { ChoiceQuiz } from '../components/ChoiceQuiz.tsx';
import { useLearner } from '../state/LearnerProvider.tsx';
import { practiceItemToQuiz } from '../state/quiz.ts';

/** Optional level check: skip the modules the learner already masters, one confirmation each. */
export function PlacementPage() {
  const { pack, projection, recordCourseUnitCompleted } = useLearner();
  const items = useMemo(() => buildPlacementCheck(pack), [pack]);
  const [answers, setAnswers] = useState<Record<string, boolean> | null>(null);
  const [applied, setApplied] = useState<Set<string>>(new Set());
  const modules = [...(pack.course ?? [])].sort((a, b) => a.order - b.order);

  if (!answers) {
    return (
      <div className="mx-auto flex w-full max-w-xl flex-col gap-5 py-4">
        <Link to="/course" className="text-xs font-bold underline">Volver al curso</Link>
        <ChoiceQuiz
          header={
            <div>
              <h1 className="font-display text-2xl font-extrabold">Prueba de nivel opcional</h1>
              <p className="mt-1 text-sm text-[var(--muted)]">
                {items.length} preguntas: una de escucha y una de lectura por módulo. Sirve para saltar lo que ya sabes; si fallas,
                empiezas donde te corresponde.
              </p>
            </div>
          }
          questions={items.map((entry) => practiceItemToQuiz(entry.item, pack.bcp47SpeechTag, pack.id))}
          langTag={pack.id}
          doneLabel="Ver dónde empezar"
          onDone={(list) => setAnswers(Object.fromEntries(list.map((answer) => [answer.questionId, answer.correct])))}
        />
      </div>
    );
  }

  const results = placementResult(pack, items, answers);
  const markModule = async (moduleId: string) => {
    const mod = modules.find((m) => m.id === moduleId);
    if (!mod) return;
    for (const unit of mod.units) {
      if (projection.completedUnitIds.has(unit.id)) continue;
      await recordCourseUnitCompleted({ unitId: unit.id, durationMs: 0, outcome: 'tested_out', timing: 'active' });
    }
    setApplied((prev) => new Set(prev).add(moduleId));
  };

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-4 py-4">
      <h1 className="font-display text-2xl font-extrabold">Tu punto de partida</h1>
      <ul className="flex flex-col gap-2">
        {results.map((result) => {
          const mod = modules.find((m) => m.id === result.moduleId)!;
          return (
            <li key={result.moduleId} className="flex flex-col gap-2 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
              <p className="font-bold">
                {mod.code} · {mod.titleEs}
              </p>
              <p className="text-xs text-[var(--muted)]">
                {result.correct} de {result.total} ·{' '}
                {result.suggest === 'test_out'
                  ? 'Lo dominas: puedes marcarlo como demostrado.'
                  : result.suggest === 'start_here'
                    ? 'Empieza aquí.'
                    : 'Llegarás después.'}
              </p>
              {result.suggest === 'test_out' &&
                (applied.has(result.moduleId) ? (
                  <p className="text-xs font-bold text-[var(--strand-study)]">Marcado como demostrado.</p>
                ) : (
                  <button
                    type="button"
                    onClick={() => void markModule(result.moduleId)}
                    className="inline-flex min-h-11 w-fit items-center rounded-full border border-[var(--ink)] px-4 text-xs font-bold"
                  >
                    Saltar {mod.code} (puedes volver cuando quieras)
                  </button>
                ))}
            </li>
          );
        })}
      </ul>
      <Link to="/course" className="inline-flex min-h-12 items-center justify-center rounded-full bg-[var(--ink)] px-6 text-sm font-bold text-white">
        Ir al curso
      </Link>
    </div>
  );
}
