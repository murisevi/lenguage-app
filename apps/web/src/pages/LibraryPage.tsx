import { Link, useNavigate } from '@tanstack/react-router';
import { Bookmark, CheckCircle2, FilePlus2, Pencil, Sparkles, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { computeContentCoverage, findCourseUnitByDialogueId } from '@lenguage/core';
import { ImportDialog } from '../components/ImportDialog.tsx';
import { localDb } from '../db/localDb.ts';
import { useLearner } from '../state/LearnerProvider.tsx';

type FilterTab = 'all' | 'level' | 'done';

const BAND_BADGE = {
  scaffold: { label: 'Arranque A0', color: 'var(--strand-study)' },
  optimal: { label: 'A tu nivel', color: 'var(--strand-study)' },
  fluency: { label: 'Para fluidez', color: 'var(--strand-fluency)' },
  stretch: { label: 'Reto', color: 'var(--strand-output)' },
  unassessable: { label: 'Sin palabras evaluables', color: 'var(--border)' },
} as const;

export function LibraryPage() {
  const {
    pack,
    allContents,
    projection,
    sessionPlan,
    renameImportedContent,
    deleteImportedContent,
  } = useLearner();
  const navigate = useNavigate();

  const [filter, setFilter] = useState<FilterTab>('all');
  const [maxMinutes, setMaxMinutes] = useState<'all' | '5' | '10'>('all');
  const [collectionFilter, setCollectionFilter] = useState<string>('all');
  const [offlineOnly, setOfflineOnly] = useState(false);
  const [fewNewWordsOnly, setFewNewWordsOnly] = useState(false);
  const [localMediaIds, setLocalMediaIds] = useState<Set<string>>(() => new Set());
  const [importOpen, setImportOpen] = useState(false);

  useEffect(() => {
    void localDb.media
      .toArray()
      .then((rows) => setLocalMediaIds(new Set(rows.map((r) => r.id))))
      .catch(() => setLocalMediaIds(new Set()));
  }, [allContents]);

  const collectionNames = useMemo(
    () => [...projection.collections.keys()].sort((a, b) => a.localeCompare(b, 'es')),
    [projection.collections]
  );

  const selectedCollectionSentences = useMemo(() => {
    if (collectionFilter === 'all') return [];
    const entries = projection.collections.get(collectionFilter) ?? [];
    const contentMap = new Map(allContents.map((c) => [c.id, c]));
    return entries
      .map((entry) => {
        const content = contentMap.get(entry.contentId);
        const sentence = content?.sentences.find((s) => s.id === entry.sentenceId);
        return content && sentence ? { content, sentence } : null;
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
  }, [collectionFilter, projection.collections, allContents]);

  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<{ id: string; message: string } | null>(null);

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
    let list = itemsWithCoverage;
    if (filter === 'level') {
      list = list.filter(({ coverage }) => coverage.band === 'scaffold' || coverage.band === 'optimal');
    } else if (filter === 'done') {
      list = list.filter(({ completed }) => completed);
    }
    if (maxMinutes !== 'all') {
      const limit = Number(maxMinutes);
      list = list.filter(({ item }) => item.estimatedMinutes <= limit);
    }
    if (collectionFilter !== 'all') {
      const contentIds = new Set(
        (projection.collections.get(collectionFilter) ?? []).map((entry) => entry.contentId)
      );
      list = list.filter(({ item }) => contentIds.has(item.id));
    }
    if (offlineOnly) {
      list = list.filter(({ item }) => !item.audioMediaId || localMediaIds.has(item.audioMediaId));
    }
    if (fewNewWordsOnly) {
      list = list.filter(({ coverage }) => coverage.band !== 'unassessable' && coverage.unknownTokens <= 5);
    }
    return list;
  }, [
    itemsWithCoverage,
    filter,
    maxMinutes,
    collectionFilter,
    projection.collections,
    offlineOnly,
    localMediaIds,
    fewNewWordsOnly,
  ]);

  const plannedInputId = useMemo(
    () => sessionPlan.blocks.find((block) => block.kind === 'input')?.contentId ?? null,
    [sessionPlan.blocks]
  );

  // QA-21: Highlight the daily plan's unread input dialogue, or the first unread item in view.
  const recommendedId = useMemo(() => {
    if (filter === 'done') return null;
    if (plannedInputId) {
      const plannedMatch = filtered.find(
        ({ item, completed }) => item.id === plannedInputId && !completed
      );
      if (plannedMatch) return plannedMatch.item.id;
    }
    const firstUnread = filtered.find(({ completed, coverage }) => !completed && coverage.band !== 'unassessable');
    return firstUnread ? firstUnread.item.id : null;
  }, [filter, filtered, plannedInputId]);

  // QA-22: Check if all bundled seed dialogues have been completed.
  const allSeedCompleted = useMemo(
    () =>
      pack.seedContents.length > 0 &&
      pack.seedContents.every((item) => projection.completedContentIds.has(item.id)),
    [pack.seedContents, projection.completedContentIds]
  );

  const startRename = (contentId: string, currentTitle: string) => {
    setConfirmDeleteId(null);
    setActionError(null);
    setRenamingId(contentId);
    setRenameDraft(currentTitle);
  };

  const cancelRename = () => {
    setRenamingId(null);
    setRenameDraft('');
    setActionError(null);
  };

  const submitRename = async (contentId: string) => {
    const trimmed = renameDraft.trim();
    if (!trimmed) {
      setActionError({ id: contentId, message: 'Escribe un título antes de guardar.' });
      return;
    }
    setActionBusyId(contentId);
    setActionError(null);
    try {
      await renameImportedContent(contentId, trimmed);
      setRenamingId(null);
      setRenameDraft('');
    } catch (error) {
      setActionError({
        id: contentId,
        message: error instanceof Error ? error.message : 'No se pudo cambiar el título.',
      });
    } finally {
      setActionBusyId(null);
    }
  };

  const confirmDelete = async (contentId: string) => {
    setActionBusyId(contentId);
    setActionError(null);
    try {
      await deleteImportedContent(contentId);
      setConfirmDeleteId(null);
      if (renamingId === contentId) {
        setRenamingId(null);
        setRenameDraft('');
      }
    } catch (error) {
      setActionError({
        id: contentId,
        message: error instanceof Error ? error.message : 'No se pudo eliminar el texto.',
      });
    } finally {
      setActionBusyId(null);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-4xl font-extrabold tracking-tight">Biblioteca</h1>
          <p className="text-xs font-medium text-[var(--muted)]">
            Diálogos iniciales A0 + textos auténticos importados · {pack.nativeName}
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
      <div className="flex flex-col gap-2.5">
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

        {/* Extra filters: minutes, collection, offline availability, new words */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {([
            { id: 'all', label: 'Cualquier duración' },
            { id: '5', label: '≤ 5 min' },
            { id: '10', label: '≤ 10 min' },
          ] as const).map((opt) => (
            <button
              key={opt.id}
              type="button"
              aria-pressed={maxMinutes === opt.id}
              onClick={() => setMaxMinutes(opt.id)}
              className={`min-h-11 rounded-full border px-3.5 font-bold transition ${
                maxMinutes === opt.id
                  ? 'border-[var(--ink)] bg-[var(--ink)] text-white'
                  : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]'
              }`}
            >
              {opt.label}
            </button>
          ))}

          <button
            type="button"
            aria-pressed={offlineOnly}
            onClick={() => setOfflineOnly((v) => !v)}
            className={`min-h-11 rounded-full border px-3.5 font-bold transition ${
              offlineOnly
                ? 'border-[var(--ink)] bg-[var(--ink)] text-white'
                : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]'
            }`}
          >
            Disponible sin red
          </button>

          <button
            type="button"
            aria-pressed={fewNewWordsOnly}
            onClick={() => setFewNewWordsOnly((v) => !v)}
            className={`min-h-11 rounded-full border px-3.5 font-bold transition ${
              fewNewWordsOnly
                ? 'border-[var(--ink)] bg-[var(--ink)] text-white'
                : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]'
            }`}
          >
            Pocas palabras nuevas (≤ 5)
          </button>

          {collectionNames.length > 0 && (
            <>
              <button
                type="button"
                aria-pressed={collectionFilter === 'all'}
                onClick={() => setCollectionFilter('all')}
                className={`min-h-11 rounded-full border px-3.5 font-bold transition ${
                  collectionFilter === 'all'
                    ? 'border-[var(--ink)] bg-[var(--warm)] text-[var(--ink)]'
                    : 'border-[var(--border)] bg-[var(--surface)] text-[var(--muted)]'
                }`}
              >
                Todas las colecciones
              </button>
              {collectionNames.map((name) => (
                <button
                  key={name}
                  type="button"
                  aria-pressed={collectionFilter === name}
                  onClick={() => setCollectionFilter(collectionFilter === name ? 'all' : name)}
                  className={`inline-flex min-h-11 items-center gap-1 rounded-full border px-3.5 font-bold transition ${
                    collectionFilter === name
                      ? 'border-[var(--ink)] bg-[var(--ink)] text-white'
                      : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]'
                  }`}
                >
                  <Bookmark className="h-3.5 w-3.5" />
                  {name} ({projection.collections.get(name)?.length ?? 0})
                </button>
              ))}
            </>
          )}
        </div>
      </div>

      {collectionFilter !== 'all' && selectedCollectionSentences.length > 0 && (
        <section className="rounded-3xl border border-[var(--border)] bg-[var(--warm)]/60 p-4">
          <h2 className="font-display text-base font-extrabold">
            Frases guardadas en «{collectionFilter}» ({selectedCollectionSentences.length})
          </h2>
          <ul className="mt-2 divide-y divide-[var(--border)] text-sm">
            {selectedCollectionSentences.map(({ content, sentence }) => (
              <li key={`${content.id}:${sentence.id}`} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div className="min-w-0 flex-1">
                  <p lang={pack.id} className="font-semibold">{sentence.text}</p>
                  {sentence.translationEs && <p className="text-xs text-[var(--muted)]">{sentence.translationEs}</p>}
                </div>
                <Link
                  to="/reader/$contentId"
                  params={{ contentId: content.id }}
                  className="inline-flex min-h-11 items-center rounded-full border border-[var(--ink)] bg-[var(--surface)] px-3 text-xs font-bold"
                >
                  Abrir texto
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <p className="text-xs text-[var(--muted)]">
        Si estás empezando desde cero, te conviene seguir primero la ruta en{' '}
        <Link to="/course" className="font-bold text-[var(--ink)] underline">
          Curso
        </Link>{' '}
        (teoría + práctica guiada antes de cada diálogo). Importar prensa y pódcasts reales brilla especialmente a partir de A1+.
      </p>

      {/* QA-22: Callout when all bundled dialogues have been completed */}
      {allSeedCompleted && (
        <section
          aria-label="Todos los diálogos completados"
          className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border-2 border-[var(--ink)] bg-[var(--warm)] p-4"
        >
          <div className="flex min-w-0 flex-1 items-start gap-2.5">
            <Sparkles className="mt-0.5 h-5 w-5 flex-none text-[var(--strand-study)]" />
            <div className="min-w-0">
              <p className="font-display text-base font-extrabold">
                Has completado todos los diálogos del curso
              </p>
              <p className="mt-0.5 text-xs text-[var(--ink)]/80">
                Puedes seguir trayendo artículos de DR Ligetil, notas de clase o episodios de pódcast con transcripción para seguir creciendo.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setImportOpen(true)}
            className="inline-flex h-10 flex-none items-center gap-1.5 rounded-full bg-[var(--ink)] px-4 text-xs font-bold text-white transition hover:opacity-90"
          >
            <FilePlus2 className="h-4 w-4" />
            Importar artículo o pódcast
          </button>
        </section>
      )}

      {/* Content List */}
      <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {filtered.map(({ item, coverage, completed }) => {
          const badge = BAND_BADGE[coverage.band];
          const isNextRecommended = item.id === recommendedId;
          const courseEntry = findCourseUnitByDialogueId(pack, item.id);
          const isImported =
            item.sourceType === 'imported_article' || item.sourceType === 'imported_podcast';
          const isRenaming = renamingId === item.id;
          const isConfirmingDelete = confirmDeleteId === item.id;
          const isBusy = actionBusyId === item.id;
          const itemError = actionError?.id === item.id ? actionError.message : null;

          return (
            <li
              key={item.id}
              className={`flex flex-col rounded-2xl transition ${
                isNextRecommended
                  ? 'border-2 border-[var(--ink)] bg-[var(--warm)]'
                  : 'border border-[var(--border)] bg-[var(--surface)] hover:border-[var(--ink)]'
              }`}
            >
              <Link
                to="/reader/$contentId"
                params={{ contentId: item.id }}
                className="flex min-h-[84px] items-center justify-between gap-3 p-4"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      lang={pack.id}
                      className="font-display truncate text-lg font-extrabold tracking-tight"
                    >
                      {item.title}
                    </span>
                    {isNextRecommended && (
                      <span className="inline-flex h-5 flex-none items-center rounded-full bg-[var(--ink)] px-2 text-[10px] font-bold text-white">
                        {item.id === plannedInputId ? 'Recomendado' : 'Siguiente'}
                      </span>
                    )}
                    {item.seriesId && item.episodeNumber && (
                      <span className="inline-flex h-5 flex-none items-center rounded-full bg-[var(--strand-fluency)]/60 px-2 text-[10px] font-bold text-[var(--ink)]">
                        Miniserie · Ep. {item.episodeNumber}
                      </span>
                    )}
                    {(!item.audioMediaId || localMediaIds.has(item.audioMediaId)) && (
                      <span className="inline-flex h-5 flex-none items-center rounded-full border border-[var(--border)] bg-[var(--bg)] px-2 text-[10px] font-bold text-[var(--muted)]">
                        Sin red
                      </span>
                    )}
                    {completed && (
                      <CheckCircle2
                        aria-label="Completado"
                        className="h-4 w-4 flex-none text-[var(--strand-study)]"
                      />
                    )}
                  </div>
                  <p className="truncate text-xs text-[var(--muted)]">
                    {courseEntry ? `Unidad ${courseEntry.unit.code} · ` : ''}
                    {item.subtitleEs} · ~{item.estimatedMinutes} min · {item.levelBand}
                    {item.sourceType === 'imported_article' ? ' · Importado' : ''}
                    {item.sourceType === 'imported_podcast' ? ' · Audio importado' : ''}
                  </p>
                </div>

                <div className="flex flex-none flex-col items-end">
                  <span className="text-lg font-bold tabular-nums">
                    {coverage.band === 'unassessable'
                      ? '—'
                      : projection.stage === 'A0' && item.sourceType === 'seed_dialogue'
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

              {/* QA-38: Rename & Delete actions for imported texts */}
              {isImported && (
                <div className="border-t border-[var(--border)]/80 px-4 py-2.5 text-xs">
                  {isRenaming ? (
                    <form
                      className="flex flex-wrap items-center gap-2"
                      onSubmit={(event) => {
                        event.preventDefault();
                        void submitRename(item.id);
                      }}
                    >
                      <input
                        type="text"
                        aria-label="Nuevo título"
                        value={renameDraft}
                        onChange={(event) => {
                          setRenameDraft(event.target.value);
                          if (itemError) setActionError(null);
                        }}
                        maxLength={300}
                        autoFocus
                        className="h-9 min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-2.5 text-xs font-semibold text-[var(--ink)]"
                      />
                      <button
                        type="submit"
                        disabled={isBusy}
                        className="h-9 rounded-full bg-[var(--ink)] px-3 font-bold text-white disabled:opacity-50"
                      >
                        {isBusy ? 'Guardando…' : 'Guardar'}
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={cancelRename}
                        className="h-9 rounded-full border border-[var(--border)] bg-[var(--bg)] px-3 font-semibold text-[var(--ink)]"
                      >
                        Cancelar
                      </button>
                    </form>
                  ) : isConfirmingDelete ? (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-[var(--ink)]">
                        {item.audioMediaId
                          ? '¿Eliminar este texto y su audio?'
                          : '¿Eliminar este texto?'}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void confirmDelete(item.id)}
                          className="h-8 rounded-full bg-[var(--strand-output)] px-3 font-bold text-white disabled:opacity-50"
                        >
                          {isBusy ? 'Eliminando…' : 'Eliminar'}
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            setConfirmDeleteId(null);
                            setActionError(null);
                          }}
                          className="h-8 rounded-full border border-[var(--border)] bg-[var(--bg)] px-3 font-semibold text-[var(--ink)]"
                        >
                          Cancelar
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => startRename(item.id, item.title)}
                        className="inline-flex h-8 items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--bg)] px-3 font-semibold text-[var(--ink)] hover:border-[var(--ink)]"
                      >
                        <Pencil className="h-3 w-3" />
                        Renombrar
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRenamingId(null);
                          setActionError(null);
                          setConfirmDeleteId(item.id);
                        }}
                        className="inline-flex h-8 items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--bg)] px-3 font-semibold text-[var(--strand-output)] hover:border-[var(--strand-output)]"
                      >
                        <Trash2 className="h-3 w-3" />
                        Eliminar
                      </button>
                    </div>
                  )}

                  {itemError && (
                    <p role="alert" className="mt-1.5 font-semibold text-[var(--strand-output)]">
                      {itemError}
                    </p>
                  )}
                </div>
              )}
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
