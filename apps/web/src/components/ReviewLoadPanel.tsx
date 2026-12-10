import { forecastReviewLoad, isLeech, type SrsCardState } from '@lenguage/core';
import { useMemo, useState } from 'react';
import { useLearner } from '../state/LearnerProvider.tsx';

const WEEKDAY = new Intl.DateTimeFormat('es-ES', { weekday: 'short', timeZone: 'UTC' });

const SKILL_LABEL: Record<SrsCardState['skill'], string> = {
  listening_meaning: 'oído',
  production_cloze: 'escritura',
  dictation: 'dictado',
};

/** Next 7 days of review load, plus the cards that keep failing and the ones taken out of review. */
export function ReviewLoadPanel() {
  const { pack, projection, now, nodeMap, appendEvent } = useLearner();
  const load = useMemo(() => forecastReviewLoad(projection, now, 7, { pack }), [projection, now, pack]);
  const cards = [...projection.cards.values()];
  const leeches = cards.filter((card) => !card.suspended && isLeech(card)).sort((a, b) => b.lapses - a.lapses);
  const suspended = cards.filter((card) => card.suspended);
  const max = Math.max(1, ...load.map((day) => day.count));
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const setSuspended = async (card: SrsCardState, value: boolean) => {
    setBusyKey(card.key);
    try {
      await appendEvent({ kind: 'card_suspended', payload: { nodeId: card.nodeId, skill: card.skill, suspended: value } });
    } finally {
      setBusyKey(null);
    }
  };

  const cardLabel = (card: SrsCardState) => {
    const node = nodeMap.get(card.nodeId);
    return (
      <>
        <span lang={pack.id} className="font-bold">{node?.display ?? card.nodeId}</span>
        <span className="text-[var(--muted)]"> · {node?.glossEs ?? ''} · {SKILL_LABEL[card.skill]}</span>
      </>
    );
  };

  return (
    <section aria-labelledby="review-load" className="flex flex-col gap-4 rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6">
      <div>
        <h2 id="review-load" className="font-display text-xl font-extrabold">Próximos 7 días</h2>
        <p className="text-xs text-[var(--muted)]">Tarjetas que tocan cada día y minutos aproximados (unos 15 s por tarjeta).</p>
      </div>
      <ol className="grid grid-cols-7 items-end gap-1.5" aria-label="Previsión de repasos">
        {load.map((day, index) => (
          <li key={day.dayKey} className="flex flex-col items-center gap-1 text-[11px]">
            <span className="tabular-nums font-bold">{day.count}</span>
            <span
              aria-hidden
              className="w-full rounded-md bg-[var(--strand-fluency)]"
              style={{ height: `${Math.max(4, (day.count / max) * 64)}px` }}
            />
            <span className="text-[var(--muted)]">{index === 0 ? 'hoy' : WEEKDAY.format(new Date(`${day.dayKey}T12:00:00Z`))}</span>
            <span className="sr-only">{day.minutes} minutos</span>
          </li>
        ))}
      </ol>
      <p className="text-xs text-[var(--muted)]">
        Total: {load.reduce((sum, day) => sum + day.count, 0)} tarjetas · unos {load.reduce((sum, day) => sum + day.minutes, 0)} min en la semana.
      </p>

      {leeches.length > 0 && (
        <div className="flex flex-col gap-2 border-t border-[var(--border)] pt-4">
          <h3 className="text-sm font-bold">Se te resisten</h3>
          <p className="text-xs text-[var(--muted)]">Han fallado 4 veces o más. Mira su ficha, practícalas en otra frase o sácalas un tiempo del repaso.</p>
          <ul className="flex flex-col gap-1.5 text-sm">
            {leeches.slice(0, 8).map((card) => (
              <li key={card.key} className="flex flex-wrap items-center gap-2">
                <span className="min-w-0 flex-1">{cardLabel(card)} · {card.lapses} fallos</span>
                <button
                  type="button"
                  disabled={busyKey === card.key}
                  onClick={() => void setSuspended(card, true)}
                  className="min-h-11 rounded-full border border-[var(--border)] px-3.5 text-xs font-bold disabled:opacity-50"
                >
                  Sacar del repaso
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {suspended.length > 0 && (
        <div className="flex flex-col gap-2 border-t border-[var(--border)] pt-4">
          <h3 className="text-sm font-bold">Fuera del repaso ({suspended.length})</h3>
          <ul className="flex flex-col gap-1.5 text-sm">
            {suspended.map((card) => (
              <li key={card.key} className="flex flex-wrap items-center gap-2">
                <span className="min-w-0 flex-1">{cardLabel(card)}</span>
                <button
                  type="button"
                  disabled={busyKey === card.key}
                  onClick={() => void setSuspended(card, false)}
                  className="min-h-11 rounded-full bg-[var(--ink)] px-3.5 text-xs font-bold text-white disabled:opacity-50"
                >
                  Reactivar
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
