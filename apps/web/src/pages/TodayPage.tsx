import { Link } from '@tanstack/react-router';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Cloud,
  CloudOff,
  Flame,
  Play,
  Plus,
  RefreshCw,
  RotateCw,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { recommendTodayAction, type StudyContext } from '@lenguage/core';
import { ChoiceChips } from '../components/ChoiceChips.tsx';
import { StrandHouses } from '../components/StrandHouses.tsx';
import { TodayActionCard } from '../components/TodayActionCard.tsx';
import { WeeklyGoalCard } from '../components/WeeklyGoalCard.tsx';
import { readAvailableMinutes, readStudyContext, saveAvailableMinutes, saveStudyContext } from '../state/studyContext.ts';
import { useLearner } from '../state/LearnerProvider.tsx';
import { buildTodayExtras } from '../state/todayExtras.ts';
import type { SyncState } from '../sync/syncEngine.ts';

const SESSION_PROGRESS_KEY = 'klang:session-progress:v1';

type ExternalModality = 'listening' | 'reading' | 'speaking' | 'class';

const EXTERNAL_ACTIVITIES: { value: ExternalModality; label: string; descriptionEs: string }[] = [
  { value: 'listening', label: 'Escuchar', descriptionEs: 'Pódcast, radio, DRTV · cuenta como Comprender' },
  { value: 'reading', label: 'Leer', descriptionEs: 'DR Ligetil, carteles, la calle · cuenta como Comprender' },
  { value: 'speaking', label: 'Hablar', descriptionEs: 'Con nativos o amigos · cuenta como Producir' },
  { value: 'class', label: 'Clase', descriptionEs: 'Clase o estudio formal · cuenta como Estudiar' },
];

interface SavedSessionProgress {
  dayKey: string;
  mode: 'standard' | 'rescue_2min';
  blockId: string;
  blockIndex: number;
  itemIndex: number;
  updatedAt: string;
}

function readSavedSessionProgress(todayKey: string): SavedSessionProgress | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(SESSION_PROGRESS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedSessionProgress>;
    if (
      !parsed ||
      parsed.dayKey !== todayKey ||
      (parsed.mode !== 'standard' && parsed.mode !== 'rescue_2min') ||
      typeof parsed.blockId !== 'string' ||
      typeof parsed.blockIndex !== 'number' ||
      typeof parsed.itemIndex !== 'number'
    ) {
      return null;
    }
    return {
      dayKey: parsed.dayKey,
      mode: parsed.mode,
      blockId: parsed.blockId,
      blockIndex: parsed.blockIndex,
      itemIndex: parsed.itemIndex,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : '',
    };
  } catch {
    return null;
  }
}

function formatSpanishDate(d: Date): string {
  const s = new Intl.DateTimeFormat('es-ES', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(d);
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function formatSyncBadge(status: SyncState, pendingCount: number): string {
  switch (status) {
    case 'offline':
      return pendingCount > 0 ? `Sin conexión (${pendingCount})` : 'Sin conexión';
    case 'syncing':
      return 'Sincronizando…';
    case 'error':
      return 'Error de sincronización';
    case 'unauthorized':
      return 'Sin autorización';
    case 'synced':
      return pendingCount > 0 ? `${pendingCount} pendientes` : 'Sincronizado';
    case 'idle':
    default:
      return pendingCount > 0 ? `${pendingCount} pendientes` : 'Sin cambios pendientes';
  }
}

export function TodayPage() {
  const {
    pack,
    projection,
    courseProgress,
    sessionPlan,
    preferences,
    remainingNewToday,
    now,
    syncStatus,
    pendingSyncCount,
    triggerSync,
    appendEvent,
    events,
    rescuePlan,
    historyLoaded,
  } = useLearner();

  const [studyContext, setStudyContext] = useState<StudyContext>(() => readStudyContext());
  const dailyMinutes = projection.preferences.dailyMinutes;
  const [availableMinutes, setAvailableMinutes] = useState(() => readAvailableMinutes(projection.todayKey) ?? dailyMinutes);
  const minuteOptions = useMemo(() => [...new Set([2, 5, 10, dailyMinutes])].sort((a, b) => a - b), [dailyMinutes]);
  const todayPlan = useMemo(
    () =>
      recommendTodayAction({
        pack,
        projection,
        events,
        now,
        availableMinutes,
        context: studyContext,
        dueCount: rescuePlan.dueCount,
        sessionMinutes: sessionPlan.totalMinutes,
        extras: buildTodayExtras(pack, projection, now),
      }),
    [pack, projection, events, now, availableMinutes, studyContext, rescuePlan.dueCount, sessionPlan.totalMinutes]
  );

  const [extModalOpen, setExtModalOpen] = useState(false);
  const [extMinutesDraft, setExtMinutesDraft] = useState('15');
  const [extModality, setExtModality] = useState<ExternalModality>('listening');
  const [extSource, setExtSource] = useState('');
  const [extError, setExtError] = useState<string | null>(null);
  const [extSaving, setExtSaving] = useState(false);

  const extTriggerRef = useRef<HTMLButtonElement | null>(null);
  const extMinutesInputRef = useRef<HTMLInputElement | null>(null);

  const [savedProgress, setSavedProgress] = useState<SavedSessionProgress | null>(() =>
    readSavedSessionProgress(projection.todayKey)
  );

  useEffect(() => {
    const refresh = () => setSavedProgress(readSavedSessionProgress(projection.todayKey));
    refresh();
    window.addEventListener('focus', refresh);
    window.addEventListener('storage', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      window.removeEventListener('storage', refresh);
    };
  }, [projection.todayKey, now]);

  const closeExtModal = useCallback(() => {
    setExtModalOpen(false);
    setExtError(null);
    requestAnimationFrame(() => {
      extTriggerRef.current?.focus();
    });
  }, []);

  const openExtModal = () => {
    setExtError(null);
    setExtModalOpen(true);
  };

  useEffect(() => {
    if (!extModalOpen) return;
    extMinutesInputRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeExtModal();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [extModalOpen, closeExtModal]);

  const handleSaveExternal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (extSaving) return;
    const trimmed = extMinutesDraft.trim();
    const parsed = Number(trimmed);
    if (!trimmed || !Number.isFinite(parsed) || parsed < 1) {
      setExtError('Introduce al menos 1 minuto.');
      extMinutesInputRef.current?.focus();
      return;
    }
    if (parsed > 240) {
      setExtError('Puedes apuntar hasta 240 minutos por registro.');
      extMinutesInputRef.current?.focus();
      return;
    }
    const minutes = Math.round(parsed);
    setExtError(null);
    setExtSaving(true);
    try {
      await appendEvent({
        kind: 'external_input',
        payload: {
          minutes,
          modality: extModality,
          sourceLabel: extSource.trim() || 'Práctica externa',
        },
      });
      setExtMinutesDraft('15');
      setExtSource('');
      closeExtModal();
    } catch {
      setExtError('No se pudo guardar el registro. Inténtalo de nuevo.');
    } finally {
      setExtSaving(false);
    }
  };

  const todayActivity = projection.activityByDay.get(projection.todayKey);
  const doneToday =
    sessionPlan.doneToday ||
    (todayActivity?.standardSessionsCompleted ?? 0) > 0 ||
    (todayActivity?.sessionsCompleted ?? 0) > 0;
  const todayMinutes = Math.round(todayActivity?.minutes ?? todayActivity?.sessionMinutes ?? 0);
  const hasSavedSession = savedProgress !== null;
  const { levelCounts } = projection;

  return (
    <div className="flex flex-col gap-5">
      {/* Header */}
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-[var(--muted)]">{formatSpanishDate(now)}</p>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-display text-4xl font-extrabold tracking-tight">Hoy</h1>
            <span
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-bold tabular-nums"
              title="Días seguidos con una sesión estándar completa"
            >
              <Flame
                className={`h-3.5 w-3.5 ${
                  projection.streakDays > 0
                    ? 'text-[var(--strand-output)]'
                    : 'text-[var(--muted)]'
                }`}
              />
              Sesiones seguidas: {projection.streakDays} {projection.streakDays === 1 ? 'día' : 'días'}
            </span>
            {doneToday && (
              <span className="inline-flex h-8 items-center gap-1 rounded-full bg-[var(--strand-study)] px-3 text-xs font-bold text-[var(--ink)]">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Hecho hoy
              </span>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={() => void triggerSync()}
          className="inline-flex h-10 items-center gap-2 rounded-full bg-[var(--warm)] px-3.5 text-xs font-bold text-[var(--ink)] md:hidden"
        >
          {syncStatus === 'offline' ? (
            <CloudOff className="h-4 w-4 text-[var(--strand-output)]" />
          ) : syncStatus === 'error' || syncStatus === 'unauthorized' ? (
            <AlertTriangle className="h-4 w-4 text-[var(--strand-output)]" />
          ) : syncStatus === 'syncing' ? (
            <RefreshCw className="h-4 w-4 animate-spin text-[var(--strand-input)]" />
          ) : (
            <Cloud className="h-4 w-4 text-[var(--strand-study)]" />
          )}
          {formatSyncBadge(syncStatus, pendingSyncCount)}
        </button>
      </header>

      <WeeklyGoalCard projection={projection} />

      {historyLoaded && events.length === 0 && (
        <section className="flex flex-col gap-3 rounded-[28px] border-2 border-[var(--ink)] bg-[var(--strand-fluency)] p-5">
          <h2 className="font-display text-2xl font-extrabold">Primera vez en Klang</h2>
          <p className="text-sm">Dos preguntas y tu primera frase en danés: unos 90 segundos.</p>
          <Link to="/welcome" className="inline-flex min-h-12 w-fit items-center rounded-full bg-[var(--ink)] px-6 text-sm font-bold text-white">
            Empezar
          </Link>
        </section>
      )}

      <TodayActionCard
        plan={todayPlan}
        context={studyContext}
        onContextChange={(value) => {
          setStudyContext(value);
          saveStudyContext(value);
        }}
        availableMinutes={availableMinutes}
        minuteOptions={minuteOptions}
        onMinutesChange={(value) => {
          setAvailableMinutes(value);
          saveAvailableMinutes(projection.todayKey, value);
        }}
      />

      {projection.tutorObservations.length > 0 && (() => {
        const latest = projection.tutorObservations[0]!;
        const ageDays = (now.getTime() - Date.parse(latest.createdAt)) / 86_400_000;
        if (ageDays > 14) return null;
        return (
          <section
            aria-label="Observación de profesor o tándem"
            className="flex flex-col gap-1.5 rounded-3xl border border-[var(--ink)]/30 bg-[var(--warm)] p-4 text-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold text-[var(--ink)]">
                Observación de {latest.from}
              </span>
              <Link to="/exam" className="font-bold underline">
                Ver en carpeta
              </Link>
            </div>
            <p className="text-sm text-[var(--ink)]">{latest.noteEs}</p>
          </section>
        );
      })()}

      {pack.situations && pack.situations.length > 0 && (
        <div className="flex flex-wrap gap-2">
          <Link
            to="/outing"
            className="inline-flex min-h-11 items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 text-xs font-bold text-[var(--ink)] hover:border-[var(--ink)]"
          >
            Voy a salir · frases rápidas y registro
          </Link>
        </div>
      )}

      {/* Main Grid: Session Card + Street Houses */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2 lg:items-start">
        {/* Session Card */}
        <section
          aria-labelledby="c-sesion"
          className={`flex flex-col gap-4 rounded-[28px] border-2 border-[var(--ink)] p-5 sm:p-6 ${
            doneToday && !hasSavedSession ? 'bg-[var(--surface)]' : 'bg-[var(--strand-fluency)]'
          }`}
        >
          {doneToday && !hasSavedSession ? (
            <>
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2.5">
                  <CheckCircle2 className="mt-0.5 h-7 w-7 flex-none text-[var(--strand-study)]" />
                  <div>
                    <h2 id="c-sesion" className="font-display text-2xl font-extrabold tracking-tight">
                      Hecho hoy
                    </h2>
                    <p className="text-xs font-semibold text-[var(--muted)]">
                      {pack.nativeName} · {projection.stage} · {todayMinutes} min practicados hoy
                    </p>
                  </div>
                </div>
                <span className="inline-flex h-8 items-center gap-1 rounded-full bg-[var(--warm)] px-3 text-xs font-bold text-[var(--ink)] tabular-nums">
                  <Flame className="h-3.5 w-3.5 text-[var(--strand-output)]" />
                  {projection.streakDays} {projection.streakDays === 1 ? 'día' : 'días'}
                </span>
              </div>

              <p className="text-sm text-[var(--ink)]/85">
                Buen trabajo. Ya completaste tu práctica de hoy; descansar también consolida lo que escuchaste y repasaste.
              </p>
            </>
          ) : (
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 id="c-sesion" className="font-display text-2xl font-extrabold tracking-tight">
                  {hasSavedSession ? 'Sesión en curso' : 'Sesión de hoy'}
                </h2>
                <p className="text-xs font-semibold text-[var(--ink)]/75">
                  {pack.nativeName} · {projection.stage}
                  {hasSavedSession
                    ? ` · retomas en el bloque ${savedProgress.blockIndex + 1}`
                    : ''}
                </p>
              </div>
              <span className="inline-flex h-8 items-center rounded-full bg-[var(--ink)] px-3 text-xs font-bold text-white tabular-nums">
                {sessionPlan.totalMinutes} min
              </span>
            </div>
          )}

          {/* Intermediate Mastery Levels (QA-42) */}
          <div
            aria-label="Vocabulario por nivel"
            className={`grid grid-cols-4 gap-1.5 rounded-2xl p-2.5 text-center text-xs ${
              doneToday && !hasSavedSession
                ? 'border border-[var(--border)] bg-[var(--bg)]'
                : 'bg-[var(--surface)]/75'
            }`}
          >
            <div>
              <p className="font-display text-base font-extrabold tabular-nums">{levelCounts.seen}</p>
              <p className="text-[11px] font-medium text-[var(--muted)]">vistas</p>
            </div>
            <div>
              <p className="font-display text-base font-extrabold tabular-nums">{levelCounts.learning}</p>
              <p className="text-[11px] font-medium text-[var(--muted)]">aprendiendo</p>
            </div>
            <div>
              <p className="font-display text-base font-extrabold tabular-nums">{levelCounts.learned}</p>
              <p className="text-[11px] font-medium text-[var(--muted)]">aprendidas</p>
            </div>
            <div>
              <p className="font-display text-base font-extrabold tabular-nums">{levelCounts.known}</p>
              <p className="text-[11px] font-medium text-[var(--muted)]">conocidas</p>
            </div>
          </div>

          {/* Remaining new words quota (QA-07) */}
          <p
            className={`text-xs font-semibold ${
              doneToday && !hasSavedSession ? 'text-[var(--muted)]' : 'text-[var(--ink)]/80'
            }`}
          >
            {preferences.maxNewPerDay === 0
              ? 'Palabras nuevas pausadas hoy (tope en 0).'
              : remainingNewToday > 0
                ? `Palabras nuevas disponibles hoy: ${remainingNewToday} de ${preferences.maxNewPerDay}.`
                : `Cupo diario de palabras nuevas cubierto (${preferences.maxNewPerDay} de ${preferences.maxNewPerDay}).`}
          </p>

          {/* Blocks list */}
          {sessionPlan.blocks.length > 0 && (
            <ol className="flex flex-col">
              {sessionPlan.blocks.map((block) => (
                <li
                  key={block.id}
                  className="grid grid-cols-[92px_minmax(0,1fr)_48px] items-center gap-2 border-t border-[var(--ink)]/15 py-2 text-sm"
                >
                  {block.kind === 'perception'
                    ? <Link to="/ear" className="font-bold underline">{block.titleEs}</Link>
                    : <span className="font-bold">{block.titleEs}</span>}
                  <span className="truncate text-[var(--ink)]/80">{block.subtitleEs}</span>
                  <span className="text-right font-medium tabular-nums">
                    {block.targetMinutes} min
                  </span>
                </li>
              ))}
            </ol>
          )}

          {/* All content completed notice (QA-22) */}
          {sessionPlan.allContentCompleted && (
            <div
              className={`flex flex-wrap items-center justify-between gap-2 rounded-2xl border p-3 text-xs ${
                doneToday && !hasSavedSession
                  ? 'border-[var(--border)] bg-[var(--warm)]'
                  : 'border-[var(--ink)]/20 bg-[var(--surface)]/85'
              }`}
            >
              <p className="min-w-0 flex-1 font-medium text-[var(--ink)]">
                Ya has leído todos los diálogos disponibles. Puedes repasar los más antiguos o importar textos reales en danés.
              </p>
              <Link
                to="/library"
                className="inline-flex h-8 flex-none items-center gap-1.5 rounded-full bg-[var(--ink)] px-3 font-bold text-white"
              >
                <BookOpen className="h-3.5 w-3.5" />
                Biblioteca
              </Link>
            </div>
          )}

          {/* Action buttons */}
          <div className="flex gap-2.5 pt-1">
            {hasSavedSession ? (
              <Link
                to="/session"
                search={{ mode: savedProgress.mode }}
                className="flex h-14 flex-1 items-center justify-center gap-2 rounded-full bg-[var(--ink)] text-base font-bold text-white transition hover:opacity-90"
              >
                <RotateCw className="h-4 w-4" />
                Continuar sesión
              </Link>
            ) : doneToday ? (
              <Link
                to="/session"
                search={{ mode: 'standard' }}
                className="flex h-12 flex-1 items-center justify-center gap-2 rounded-full border-2 border-[var(--ink)] bg-[var(--bg)] text-sm font-bold text-[var(--ink)] transition hover:bg-[var(--warm)]"
              >
                <Play className="h-4 w-4 fill-current" />
                Sesión extra
              </Link>
            ) : (
              <Link
                to="/session"
                search={{ mode: 'standard' }}
                className="flex h-14 flex-1 items-center justify-center gap-2 rounded-full bg-[var(--ink)] text-base font-bold text-white transition hover:opacity-90"
              >
                <Play className="h-4 w-4 fill-current" />
                Empezar
              </Link>
            )}
            <Link
              to={sessionPlan.dueCount > 0 ? '/review/pending' : '/review'}
              className={`flex shrink-0 flex-col items-center justify-center rounded-full px-3 text-sm font-bold text-[var(--ink)] transition ${
                doneToday && !hasSavedSession
                  ? 'h-12 border border-[var(--border)] bg-[var(--bg)] hover:border-[var(--ink)]'
                  : 'h-14 bg-[var(--surface)] hover:opacity-90'
              }`}
            >
              <span>{sessionPlan.dueCount > 0 ? 'Repasar pendientes' : 'Ir a Repaso'}</span>
              {sessionPlan.dueCount > 0 && <span className="text-xs font-medium text-[var(--muted)]">{sessionPlan.dueCount} {sessionPlan.dueCount === 1 ? 'tarjeta' : 'tarjetas'}</span>}
            </Link>
          </div>
        </section>

        {/* Right column: Strand Houses + External Input CTA */}
        <div className="flex flex-col gap-4">
          <StrandHouses
            weeklyMinutes={projection.weeklyMinutesByStrand}
            stage={projection.stage}
            dailyMinutes={preferences.dailyMinutes}
            laggingStrand={sessionPlan.laggingStrand}
          />

          <button
            ref={extTriggerRef}
            type="button"
            onClick={openExtModal}
            className="flex h-13 items-center justify-center gap-2 rounded-full border-2 border-[var(--ink)] bg-[var(--strand-study)] text-sm font-bold text-[var(--ink)] transition hover:opacity-90"
          >
            <Plus className="h-5 w-5" />
            Apuntar minutos fuera de la app
          </button>
        </div>
      </div>

      {/* External Input Modal (QA-25 & QA-36) */}
      {extModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 sm:items-center"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeExtModal();
          }}
        >
          <form
            role="dialog"
            aria-modal="true"
            aria-labelledby="ext-modal-title"
            noValidate
            onSubmit={(e) => void handleSaveExternal(e)}
            className="w-full max-w-md rounded-3xl border-2 border-[var(--ink)] bg-[var(--surface)] p-5 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 id="ext-modal-title" className="font-display text-xl font-extrabold">
                Danés fuera de la app
              </h3>
              <button
                type="button"
                aria-label="Cerrar"
                onClick={closeExtModal}
                className="flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-1 text-xs text-[var(--muted)]">
              Suma pódcasts, radio, lectura real o conversaciones en Copenhague a tus hebras semanales.
            </p>

            <div className="mt-4 flex flex-col gap-3">
              <label className="flex flex-col gap-1 text-xs font-bold">
                Minutos
                <input
                  ref={extMinutesInputRef}
                  type="text"
                  inputMode="numeric"
                  value={extMinutesDraft}
                  onChange={(e) => {
                    setExtMinutesDraft(e.target.value);
                    if (extError) setExtError(null);
                  }}
                  placeholder="Ej. 15"
                  aria-invalid={extError ? 'true' : undefined}
                  className="h-11 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-base font-semibold tabular-nums"
                />
              </label>

              {extError && (
                <p role="alert" className="text-xs font-semibold text-[var(--strand-output)]">
                  {extError}
                </p>
              )}

              <div className="flex flex-col gap-1.5">
                <ChoiceChips
                  legend="Tipo de actividad"
                  value={extModality}
                  options={EXTERNAL_ACTIVITIES}
                  onChange={setExtModality}
                />
                <p className="text-xs text-[var(--muted)]">
                  {EXTERNAL_ACTIVITIES.find((activity) => activity.value === extModality)?.descriptionEs}
                </p>
              </div>

              <label className="flex flex-col gap-1 text-xs font-bold">
                Fuente (opcional)
                <input
                  type="text"
                  value={extSource}
                  onChange={(e) => setExtSource(e.target.value)}
                  placeholder="Ej. Dansk i ørerne / calle en Copenhague"
                  className="h-11 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-sm font-normal"
                />
              </label>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={closeExtModal}
                className="h-11 rounded-full border border-[var(--border)] px-4 text-sm font-semibold"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={extSaving}
                className="h-11 rounded-full bg-[var(--ink)] px-5 text-sm font-bold text-white disabled:opacity-50"
              >
                {extSaving ? 'Guardando…' : 'Guardar'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
