import { Link, useSearch } from '@tanstack/react-router';
import { useMemo, useState } from 'react';
import { getWritingFollowUps, writingIssueLabelEs, type WritingFollowUp } from '@lenguage/core';
import { WritingPractice } from '../components/WritingPractice.tsx';
import { useLearner } from '../state/LearnerProvider.tsx';

function formatDay(dayKey: string): string {
  return new Date(`${dayKey}T12:00:00Z`).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
}

/** Deferred writing: new sentences that practise corrected rules again, a few days later. */
export function WritingPage() {
  const { followUp } = useSearch({ from: '/write' });
  const { pack, projection, now } = useLearner();
  const followUps = useMemo(() => getWritingFollowUps(projection, now, { pack }), [projection, now, pack]);
  const due = followUps.filter((entry) => entry.status === 'due');
  const scheduled = followUps.filter((entry) => entry.status === 'scheduled');
  const done = followUps.filter((entry) => entry.status === 'done').reverse();
  // The selection stays put once answered, so the correction of the new sentence remains on screen.
  const [selectedId, setSelectedId] = useState<string | undefined>(() => followUp ?? due[0]?.submissionId);
  const selected = followUps.find((entry) => entry.submissionId === selectedId) ?? due[0];

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-5 py-4">
      <header>
        <p className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">Escritura</p>
        <h1 className="font-display text-3xl font-extrabold tracking-tight">Frases para fijar correcciones</h1>
        <p className="mt-1 text-sm text-[var(--muted)]">
          Cuando una corrección toca el orden de las palabras, el género o las terminaciones, tres días después te pedimos
          una frase nueva sobre otro tema. Así se ve si la regla se ha quedado.
        </p>
      </header>

      {selected ? (
        <FollowUpTask key={selected.submissionId} followUp={selected} />
      ) : (
        <p className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 text-sm">
          No hay ninguna frase pendiente hoy.{' '}
          {scheduled[0] ? `La próxima toca el ${formatDay(scheduled[0].dueOn)}.` : 'Aparecerán cuando una corrección lo necesite.'}
        </p>
      )}

      {due.length > 1 && (
        <section className="flex flex-col gap-2">
          <h2 className="text-sm font-bold">También para hoy</h2>
          {due
            .filter((entry) => entry.submissionId !== selected?.submissionId)
            .map((entry) => (
              <button
                key={entry.submissionId}
                type="button"
                onClick={() => setSelectedId(entry.submissionId)}
                className="min-h-11 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-left text-sm"
              >
                <span className="font-bold">{writingIssueLabelEs(entry.focusKind)}</span>
                <span className="block text-xs text-[var(--muted)]">{entry.promptEs}</span>
              </button>
            ))}
        </section>
      )}

      {scheduled.length > 0 && (
        <section className="flex flex-col gap-1 text-sm">
          <h2 className="font-bold">Programadas</h2>
          <ul className="text-xs text-[var(--muted)]">
            {scheduled.map((entry) => (
              <li key={entry.submissionId}>
                {formatDay(entry.dueOn)} · {writingIssueLabelEs(entry.focusKind)}
              </li>
            ))}
          </ul>
        </section>
      )}

      {done.length > 0 && (
        <section className="flex flex-col gap-2 text-sm">
          <h2 className="font-bold">Hechas</h2>
          <ul className="flex flex-col gap-1.5 text-xs">
            {done.slice(0, 10).map((entry) => (
              <li key={entry.submissionId} className="rounded-xl bg-[var(--surface)] px-3 py-2">
                <span className="font-semibold">{writingIssueLabelEs(entry.focusKind)}</span> ·{' '}
                {entry.recurred === undefined
                  ? 'pendiente de corrección'
                  : entry.recurred
                    ? 'volvió a aparecer: tendrás otra frase en tres días'
                    : 'sin el mismo fallo'}
              </li>
            ))}
          </ul>
        </section>
      )}

      <Link to="/" className="self-start text-sm font-bold underline">
        Volver a Hoy
      </Link>
    </div>
  );
}

function FollowUpTask({ followUp }: { followUp: WritingFollowUp }) {
  const { pack } = useLearner();
  const hint = pack.writingHints?.(followUp.focusKind)[0];
  return (
    <section className="flex flex-col gap-3 rounded-[24px] border-2 border-[var(--ink)] bg-[var(--surface)] p-5">
      <p className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">{writingIssueLabelEs(followUp.focusKind)}</p>
      <h2 className="font-display text-xl font-extrabold">{followUp.promptEs}</h2>
      {hint && <p className="text-sm">{hint}</p>}
      <details className="rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-xs">
        <summary className="min-h-11 cursor-pointer content-center font-bold">Recordar la corrección de entonces</summary>
        <p className="mt-1">
          <span lang={pack.id} className="line-through decoration-[var(--strand-output)]">{followUp.originalText}</span>
          {' → '}
          <strong lang={pack.id}>{followUp.correctedText}</strong>
        </p>
      </details>
      <WritingPractice prompt={followUp.promptEs} followUpOf={followUp.submissionId} focusKind={followUp.focusKind} />
    </section>
  );
}
