import { Link } from '@tanstack/react-router';
import { ArrowLeft, CheckCircle2, ExternalLink, FileCheck2 } from 'lucide-react';
import { useState } from 'react';
import type { ExamSkill } from '@lenguage/core';
import { useLearner } from '../state/LearnerProvider.tsx';

const SKILL_LABEL: Record<ExamSkill, string> = {
  reading: 'Lectura',
  writing: 'Escritura',
  listening: 'Escucha',
  speaking: 'Oral',
};

const RUBRIC_LABELS: { value: 0 | 1 | 2; label: string }[] = [
  { value: 0, label: '0 · Aún no' },
  { value: 1, label: '1 · A medias' },
  { value: 2, label: '2 · Logrado' },
];

export function ExamPage() {
  const { pack, projection, appendEvent } = useLearner();
  const tasks = pack.examTasks ?? [];
  const [selectedId, setSelectedId] = useState<string>(() => tasks[0]?.id ?? '');
  const [responseText, setResponseText] = useState('');
  const [rubric, setRubric] = useState<Record<string, 0 | 1 | 2>>({});
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  const active = tasks.find((t) => t.id === selectedId) ?? tasks[0];

  const handleSaveAttempt = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!active || saving) return;
    setSaving(true);
    setSavedMsg(null);
    try {
      const completeRubric: Record<string, 0 | 1 | 2> = {};
      for (const criterion of active.rubric) {
        completeRubric[criterion.id] = rubric[criterion.id] ?? 0;
      }
      await appendEvent({
        kind: 'exam_task_attempt',
        payload: {
          taskId: active.id,
          ...(responseText.trim() ? { responseText: responseText.trim() } : {}),
          rubric: completeRubric,
        },
      });
      setSavedMsg('Intento guardado en tu carpeta de evidencias.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-center gap-3">
        <Link
          to="/progress"
          aria-label="Volver a Progreso"
          className="flex h-11 w-11 flex-none items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)]"
        >
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <div>
          <h1 className="font-display text-3xl font-extrabold tracking-tight">Preparación de pruebas</h1>
          <p className="text-xs text-[var(--muted)]">
            Tareas originales por destreza con rúbrica propia y carpeta de evidencias.
          </p>
        </div>
      </header>

      {tasks.length > 0 && (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Elige tarea">
          {tasks.map((task) => (
            <button
              key={task.id}
              type="button"
              aria-pressed={active?.id === task.id}
              onClick={() => {
                setSelectedId(task.id);
                setResponseText('');
                setRubric({});
                setSavedMsg(null);
              }}
              className={`min-h-11 rounded-full border px-4 text-xs font-bold transition ${
                active?.id === task.id
                  ? 'border-[var(--ink)] bg-[var(--ink)] text-white'
                  : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]'
              }`}
            >
              {SKILL_LABEL[task.skill]} · {task.titleEs}
            </button>
          ))}
        </div>
      )}

      {active && (
        <section className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <span className="inline-flex rounded-full bg-[var(--warm)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--ink)]">
                {SKILL_LABEL[active.skill]}
              </span>
              <h2 className="mt-1 font-display text-xl font-extrabold">{active.titleEs}</h2>
            </div>
            <a
              href={active.officialSampleUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-11 items-center gap-1 rounded-full border border-[var(--border)] px-3.5 text-xs font-bold text-[var(--ink)] hover:border-[var(--ink)]"
            >
              Muestra oficial <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>

          <p className="mt-2 text-sm text-[var(--muted)]">{active.instructionsEs}</p>

          <pre
            lang={pack.id}
            className="mt-3 whitespace-pre-wrap rounded-2xl border border-[var(--border)] bg-[var(--bg)] p-4 font-sans text-sm leading-relaxed text-[var(--ink)]"
          >
            {active.material}
          </pre>

          <form className="mt-4 flex flex-col gap-4" onSubmit={(e) => void handleSaveAttempt(e)}>
            <label className="flex flex-col gap-1 text-xs font-bold">
              Tu respuesta o guion
              <textarea
                rows={5}
                maxLength={4000}
                lang={pack.id}
                value={responseText}
                onChange={(e) => setResponseText(e.target.value)}
                placeholder="Escribe aquí tu respuesta en danés…"
                className="rounded-2xl border border-[var(--border)] bg-[var(--bg)] p-3 text-sm font-normal leading-relaxed"
              />
            </label>

            <div className="flex flex-col gap-2.5">
              <p className="text-xs font-bold">Autoevaluación por rúbrica</p>
              {active.rubric.map((criterion) => {
                const current = rubric[criterion.id] ?? 0;
                return (
                  <div
                    key={criterion.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--border)] bg-[var(--bg)] p-3 text-xs"
                  >
                    <span className="min-w-0 flex-1 font-semibold">{criterion.labelEs}</span>
                    <div className="flex flex-wrap gap-1.5" role="group" aria-label={criterion.labelEs}>
                      {RUBRIC_LABELS.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          aria-pressed={current === opt.value}
                          onClick={() => setRubric((prev) => ({ ...prev, [criterion.id]: opt.value }))}
                          className={`min-h-11 rounded-full border px-3 text-xs font-bold transition ${
                            current === opt.value
                              ? 'border-[var(--ink)] bg-[var(--ink)] text-white'
                              : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-[var(--ink)] px-5 text-xs font-bold text-white disabled:opacity-50"
              >
                <CheckCircle2 className="h-4 w-4" />
                {saving ? 'Guardando…' : 'Guardar en carpeta de evidencias'}
              </button>
              {savedMsg && <p role="status" className="text-xs font-semibold text-[var(--ink)]">{savedMsg}</p>}
            </div>
          </form>
        </section>
      )}

      {/* Evidence Folder */}
      <section className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5">
        <h2 className="flex items-center gap-2 font-display text-lg font-extrabold">
          <FileCheck2 className="h-5 w-5 text-[var(--strand-study)]" />
          Carpeta de evidencias ({projection.examAttempts.length})
        </h2>
        {projection.examAttempts.length === 0 ? (
          <p className="mt-1 text-xs text-[var(--muted)]">
            Aún no has guardado ningún intento. Cada tarea que guardes quedará aquí con su fecha y puntuación de rúbrica.
          </p>
        ) : (
          <ul className="mt-3 divide-y divide-[var(--border)] text-xs">
            {projection.examAttempts.map((attempt) => {
              const task = tasks.find((t) => t.id === attempt.taskId);
              const total = Object.values(attempt.rubric).reduce<number>((a, b) => a + b, 0);
              const max = Object.keys(attempt.rubric).length * 2;
              return (
                <li key={attempt.eventId} className="flex flex-col gap-1.5 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold">
                      {task ? `${SKILL_LABEL[task.skill]} · ${task.titleEs}` : attempt.taskId}
                    </span>
                    <span className="font-bold tabular-nums text-[var(--muted)]">
                      {total}/{max} pts ·{' '}
                      {new Date(attempt.createdAt).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })}
                    </span>
                  </div>
                  {attempt.responseText && (
                    <p lang={pack.id} className="whitespace-pre-wrap rounded-xl bg-[var(--bg)] p-2.5 text-[var(--ink)]">
                      {attempt.responseText}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
