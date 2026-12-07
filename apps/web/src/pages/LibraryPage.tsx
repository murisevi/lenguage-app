import { Link, useNavigate } from '@tanstack/react-router';
import { CheckCircle2, FilePlus2, Sparkles, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { computeContentCoverage } from '@lenguage/core';
import { useLearner } from '../state/LearnerProvider.tsx';

type FilterTab = 'all' | 'level' | 'done';

const BAND_BADGE = {
  scaffold: { label: 'Arranque A0', color: 'var(--strand-study)' },
  optimal: { label: 'A tu nivel', color: 'var(--strand-study)' },
  fluency: { label: 'Para fluidez', color: 'var(--strand-fluency)' },
  stretch: { label: 'Reto', color: 'var(--strand-output)' },
} as const;

export function LibraryPage() {
  const { pack, allContents, projection, importText } = useLearner();
  const navigate = useNavigate();

  const [filter, setFilter] = useState<FilterTab>('all');
  const [importOpen, setImportOpen] = useState(false);
  const [importTitle, setImportTitle] = useState('');
  const [importSubtitle, setImportSubtitle] = useState('DR Ligetil · artículo real');
  const [importBody, setImportBody] = useState('');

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

  const handleImportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!importBody.trim()) return;
    const created = await importText(
      importTitle.trim() || 'Artículo importado',
      importBody.trim(),
      importSubtitle.trim()
    );
    setImportOpen(false);
    setImportTitle('');
    setImportBody('');
    await navigate({ to: '/reader/$contentId', params: { contentId: created.id } });
  };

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
          Importar texto danés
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

      {/* Import authentic text modal */}
      {importOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 sm:items-center">
          <form
            onSubmit={(e) => void handleImportSubmit(e)}
            className="w-full max-w-lg rounded-3xl border-2 border-[var(--ink)] bg-[var(--surface)] p-5 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Sparkles className="h-5 w-5 text-[var(--strand-study)]" />
                <h3 className="font-display text-xl font-extrabold">Importar texto danés real</h3>
              </div>
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                className="flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-1 text-xs text-[var(--muted)]">
              Pega un artículo de <strong>DR Ligetil</strong>, una transcripción de{' '}
              <strong>Dansk i ørerne</strong> o cualquier texto en danés. Se tokeniza al instante, calcula tu cobertura y se sincroniza entre iPhone y PC.
            </p>

            <div className="mt-4 flex flex-col gap-3">
              <label className="flex flex-col gap-1 text-xs font-bold">
                Título
                <input
                  type="text"
                  required
                  placeholder="Ej. Nyheder fra DR Ligetil"
                  value={importTitle}
                  onChange={(e) => setImportTitle(e.target.value)}
                  className="h-11 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-sm"
                />
              </label>

              <label className="flex flex-col gap-1 text-xs font-bold">
                Fuente / subtítulo
                <input
                  type="text"
                  value={importSubtitle}
                  onChange={(e) => setImportSubtitle(e.target.value)}
                  className="h-11 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-sm"
                />
              </label>

              <label className="flex flex-col gap-1 text-xs font-bold">
                Texto en danés
                <textarea
                  required
                  rows={6}
                  placeholder="Pega aquí las frases en danés..."
                  value={importBody}
                  onChange={(e) => setImportBody(e.target.value)}
                  className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3 text-sm leading-relaxed"
                />
              </label>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                className="h-11 rounded-full border border-[var(--border)] px-4 text-sm font-semibold"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="h-11 rounded-full bg-[var(--ink)] px-5 text-sm font-bold text-white"
              >
                Tokenizar y abrir
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
