import { Link, useNavigate } from '@tanstack/react-router';
import { CheckCircle2, FilePlus2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { computeContentCoverage } from '@lenguage/core';
import { ImportDialog } from '../components/ImportDialog.tsx';
import { useLearner } from '../state/LearnerProvider.tsx';

type FilterTab = 'all' | 'level' | 'done';

const BAND_BADGE = {
  scaffold: { label: 'Arranque A0', color: 'var(--strand-study)' },
  optimal: { label: 'A tu nivel', color: 'var(--strand-study)' },
  fluency: { label: 'Para fluidez', color: 'var(--strand-fluency)' },
  stretch: { label: 'Reto', color: 'var(--strand-output)' },
} as const;

export function LibraryPage() {
  const { pack, allContents, projection } = useLearner();
  const navigate = useNavigate();

  const [filter, setFilter] = useState<FilterTab>('all');
  const [importOpen, setImportOpen] = useState(false);

  const itemsWithCoverage = useMemo(
    () =>
      allContents.map((item) => ({
        item,
        coverage: computeContentCoverage(item, projection, pack.edges),
        completed: projection.completedContentIds.has(item.id),
      })),
    [allContents, projection, pack.edges]
  );

  const filtered = useMemo(() => {
    if (filter === 'level') {
      return itemsWithCoverage.filter(
        ({ coverage }) => coverage.band === 'scaffold' || coverage.band === 'optimal'
      );
    }
    if (filter === 'done') {
      return itemsWithCoverage.filter(({ completed }) => completed);
    }
    return itemsWithCoverage;
  }, [itemsWithCoverage, filter]);

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-4xl font-extrabold tracking-tight">Biblioteca</h1>
          <p className="text-xs font-medium text-[var(--muted)]">
            Diálogos semilla A0 + textos auténticos importados · {pack.nativeName}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setImportOpen(true)}
          className="inline-flex h-11 items-center gap-2 rounded-full bg-[var(--ink)] px-4 text-sm font-bold text-white transition hover:opacity-90"
        >
          <FilePlus2 className="h-4 w-4" />
          Importar danés real
        </button>
      </header>

      {/* Filter pills */}
      <div className="grid max-w-md grid-cols-3 gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] p-1">
        {(
          [
            { id: 'all', label: 'Todos' },
            { id: 'level', label: 'A tu nivel' },
            { id: 'done', label: 'Leídos' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setFilter(tab.id)}
            className={`h-10 rounded-full text-sm font-bold transition ${
              filter === tab.id
                ? 'bg-[var(--ink)] text-white'
                : 'text-[var(--muted)] hover:text-[var(--ink)]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <p className="text-xs text-[var(--muted)]">
        En etapa A0, los diálogos semilla pre-introducen sus palabras clave. A partir de A1+, el objetivo óptimo es 95–98 % de palabras conocidas.
      </p>

      {/* Content List */}
      <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {filtered.map(({ item, coverage, completed }, idx) => {
          const badge = BAND_BADGE[coverage.band];
          const isNextRecommended = !completed && idx === 0 && filter !== 'done';

          return (
            <li key={item.id}>
              <Link
                to="/reader/$contentId"
                params={{ contentId: item.id }}
                className={`flex min-h-[84px] items-center justify-between gap-3 rounded-2xl p-4 transition ${
                  isNextRecommended
                    ? 'border-2 border-[var(--ink)] bg-[var(--warm)]'
                    : 'border border-[var(--border)] bg-[var(--surface)] hover:border-[var(--ink)]'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span
                      lang={pack.id}
                      className="font-display truncate text-lg font-extrabold tracking-tight"
                    >
                      {item.title}
                    </span>
                    {completed && (
                      <CheckCircle2 className="h-4 w-4 flex-none text-[var(--strand-study)]" />
                    )}
                  </div>
                  <p className="truncate text-xs text-[var(--muted)]">
                    {item.subtitleEs} · ~{item.estimatedMinutes} min · {item.levelBand}
                    {item.sourceType === 'imported_article' ? ' · Importado' : ''}
                    {item.sourceType === 'imported_podcast' ? ' · Audio importado' : ''}
                  </p>
                </div>

                <div className="flex flex-none flex-col items-end">
                  <span className="text-lg font-bold tabular-nums">
                    {projection.stage === 'A0' && item.sourceType === 'seed_dialogue'
                      ? `${coverage.familiarPct} %`
                      : `${coverage.knownPct} %`}
                  </span>
                  <span className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--muted)]">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ background: badge.color }}
                    />
                    {badge.label}
                  </span>
                </div>
              </Link>
            </li>
          );
        })}
      </ul>

      {filtered.length === 0 && (
        <div className="rounded-2xl border border-dashed border-[var(--border)] bg-[var(--surface)] p-8 text-center text-sm text-[var(--muted)]">
          Todavía no hay textos en esta vista.
        </div>
      )}

      {importOpen && (
        <ImportDialog
          onClose={() => setImportOpen(false)}
          onImported={(contentId) => {
            setImportOpen(false);
            void navigate({ to: '/reader/$contentId', params: { contentId } });
          }}
        />
      )}
    </div>
  );
}
