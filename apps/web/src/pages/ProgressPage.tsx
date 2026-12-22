import { Link } from '@tanstack/react-router';
import {
  AlertTriangle,
  CalendarDays,
  Check,
  Download,
  Flame,
  PenLine,
  RefreshCw,
  RotateCcw,
  Trash2,
  Upload,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { HabitSettings } from '../components/HabitSettings.tsx';
import { simulateRetentionLoad, toLocalDayKey } from '@lenguage/core';
import { FeedbackCard } from '../components/WritingPractice.tsx';
import {
  describeBackup,
  exportFullBackup,
  exportPortableBackup,
  getLastBackupAt,
  getMediaInventory,
  importPortableBackup,
  markBackupExported,
  type ImportBackupReport,
} from '../db/localDb.ts';
import { useLearner } from '../state/LearnerProvider.tsx';
import {
  readDisplayPrefs,
  saveDisplayPrefs,
  type CorrectionMode,
  type DisplayPreferences,
  type TextScale,
  type TextSpacing,
} from '../state/displayPrefs.ts';
import { readStorageDiagnostics, type StorageDiagnostics } from '../state/offline.ts';
import {
  createPairingCode,
  listPairedDevices,
  pairDeviceWithCode,
  revokePairedDevice,
  type PairedDeviceSummary,
  type SyncState,
} from '../sync/syncEngine.ts';

const HOURS_FORMATTER = new Intl.NumberFormat('es-ES', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

const INTEGER_FORMATTER = new Intl.NumberFormat('es-ES', {
  maximumFractionDigits: 0,
});

const SYNC_STATUS_LABEL: Record<SyncState, string> = {
  idle: 'Sin cambios pendientes',
  syncing: 'Sincronizando…',
  synced: 'Sincronizado',
  offline: 'Sin conexión',
  error: 'Error de sincronización',
  unauthorized: 'Sin autorización',
};

const EVENT_KIND_LABEL: Record<string, string> = {
  card_enrolled: 'Alta en repaso',
  recall_review: 'Repaso de tarjeta',
  implicit_exposure: 'Lectura completada',
  node_lookup: 'Consulta de palabra',
  node_marked_known: 'Palabra marcada conocida',
  perception_trial: 'Práctica de oído',
  dictation_attempt: 'Dictado',
  content_completed: 'Texto completado',
  production_submission: 'Respuesta escrita',
  production_feedback: 'Corrección de escritura',
  node_annotated: 'Significado guardado',
  external_input: 'Minutos fuera de la app',
  number_drill_attempt: 'Práctica de números',
  preferences_updated: 'Ajustes de estudio',
  session_completed: 'Sesión completada',
  course_unit_completed: 'Unidad del curso',
  mission_attempt: 'Misión práctica',
  unit_progress_saved: 'Avance de unidad',
  production_rewrite: 'Reescritura',
  card_suspended: 'Tarjeta suspendida',
};

function parseSpanishNumber(raw: string): number {
  const normalized = raw.trim().replace(',', '.');
  if (!normalized) return Number.NaN;
  return Number(normalized);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function buildRecentDays(now: Date, count: number): { dayKey: string; date: Date; weekdayShort: string; dayNum: number }[] {
  const days: { dayKey: string; date: Date; weekdayShort: string; dayNum: number }[] = [];
  const weekdayFmt = new Intl.DateTimeFormat('es-ES', { weekday: 'narrow' });
  for (let offset = count - 1; offset >= 0; offset--) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset, 12, 0, 0, 0);
    days.push({
      dayKey: toLocalDayKey(d),
      date: d,
      weekdayShort: weekdayFmt.format(d).toUpperCase(),
      dayNum: d.getDate(),
    });
  }
  return days;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(0, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toLocaleString('es-ES', { maximumFractionDigits: 1 })} MB`;
}

export function ProgressPage() {
  const {
    pack,
    projection,
    preferences,
    now,
    deviceId,
    syncStatus,
    lastSyncError,
    pendingSyncCount,
    lastSyncedAt,
    quarantinedEvents,
    failedUploads,
    pendingFeedbackCount,
    feedbackQueueBusy,
    processFeedbackQueue,
    updatePreferences,
    dismissQuarantinedEvent,
    retryFailedUpload,
    triggerSync,
  } = useLearner();

  const recentWriting = projection.productionSubmissions.slice(0, 6);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [backupNotice, setBackupNotice] = useState<string | null>(null);
  const [importReport, setImportReport] = useState<ImportBackupReport | null>(null);
  const [mediaInventory, setMediaInventory] = useState<{ count: number; bytes: number } | null>(null);
  const [lastBackupAt, setLastBackupAt] = useState<string | null>(null);
  const [storageDiag, setStorageDiag] = useState<StorageDiagnostics | null>(null);
  const [persistingStorage, setPersistingStorage] = useState(false);
  const [displayPrefs, setDisplayPrefs] = useState<DisplayPreferences>(() => readDisplayPrefs());
  const [pairedDevices, setPairedDevices] = useState<PairedDeviceSummary[]>([]);
  const [pairCodeInfo, setPairCodeInfo] = useState<{ code: string; expiresAt: string } | null>(null);
  const [pairCodeInput, setPairCodeInput] = useState('');
  const [pairNameInput, setPairNameInput] = useState('');
  const [pairMsg, setPairMsg] = useState<string | null>(null);
  const [pairBusy, setPairBusy] = useState(false);

  const refreshDevices = async () => {
    setPairedDevices(await listPairedDevices());
  };

  const updateDisplay = (patch: Partial<DisplayPreferences>) => {
    const next = { ...displayPrefs, ...patch };
    setDisplayPrefs(next);
    saveDisplayPrefs(next);
  };
  useEffect(() => {
    void getMediaInventory().then(setMediaInventory).catch(() => setMediaInventory(null));
    void getLastBackupAt().then(setLastBackupAt).catch(() => setLastBackupAt(null));
    void readStorageDiagnostics().then(setStorageDiag).catch(() => setStorageDiag(null));
  }, []);

  const handleRequestPersist = async () => {
    if (persistingStorage || typeof navigator === 'undefined' || !navigator.storage?.persist) return;
    setPersistingStorage(true);
    try {
      await navigator.storage.persist();
      setStorageDiag(await readStorageDiagnostics());
    } finally {
      setPersistingStorage(false);
    }
  };
  const [retryingUploadKey, setRetryingUploadKey] = useState<string | null>(null);
  const [dismissingEventId, setDismissingEventId] = useState<string | null>(null);

  // QA-25: String drafts for numeric settings so typing and clearing work smoothly.
  const [dailyMinutesDraft, setDailyMinutesDraft] = useState(() => String(preferences.dailyMinutes));
  const [maxNewDraft, setMaxNewDraft] = useState(() => String(preferences.maxNewPerDay));
  const [retentionReceptiveDraft, setRetentionReceptiveDraft] = useState(() =>
    String(Math.round(preferences.desiredRetentionReceptive * 100))
  );
  const [retentionProductiveDraft, setRetentionProductiveDraft] = useState(() =>
    String(Math.round(preferences.desiredRetentionProductive * 100))
  );
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [settingsSavedMsg, setSettingsSavedMsg] = useState<string | null>(null);
  const [settingsSaving, setSettingsSaving] = useState(false);

  useEffect(() => {
    setDailyMinutesDraft(String(preferences.dailyMinutes));
    setMaxNewDraft(String(preferences.maxNewPerDay));
    setRetentionReceptiveDraft(String(Math.round(preferences.desiredRetentionReceptive * 100)));
    setRetentionProductiveDraft(String(Math.round(preferences.desiredRetentionProductive * 100)));
  }, [
    preferences.dailyMinutes,
    preferences.maxNewPerDay,
    preferences.desiredRetentionReceptive,
    preferences.desiredRetentionProductive,
  ]);

  const retentionPreview = useMemo(() => {
    const parsedRec = parseSpanishNumber(retentionReceptiveDraft);
    const parsedProd = parseSpanishNumber(retentionProductiveDraft);
    const avgPct =
      Number.isFinite(parsedRec) && Number.isFinite(parsedProd)
        ? clamp((parsedRec + parsedProd) / 2, 70, 97)
        : Math.round(((preferences.desiredRetentionReceptive + preferences.desiredRetentionProductive) / 2) * 100);
    const avg = Math.round(avgPct) / 100;
    const currentAvg = (preferences.desiredRetentionReceptive + preferences.desiredRetentionProductive) / 2;
    return {
      pct: Math.round(avgPct),
      proposedMinPerDay: simulateRetentionLoad(projection, avg, 30, { now, pack }),
      currentMinPerDay: simulateRetentionLoad(projection, currentAvg, 30, { now, pack }),
    };
  }, [
    retentionReceptiveDraft,
    retentionProductiveDraft,
    preferences.desiredRetentionReceptive,
    preferences.desiredRetentionProductive,
    projection,
    now,
    pack,
  ]);

  const settingsDirty =
    dailyMinutesDraft.trim() !== String(preferences.dailyMinutes) ||
    maxNewDraft.trim() !== String(preferences.maxNewPerDay) ||
    retentionReceptiveDraft.trim() !== String(Math.round(preferences.desiredRetentionReceptive * 100)) ||
    retentionProductiveDraft.trim() !== String(Math.round(preferences.desiredRetentionProductive * 100));

  const clampDraftOnBlur = (
    raw: string,
    min: number,
    max: number,
    setter: (value: string) => void
  ) => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    const num = parseSpanishNumber(trimmed);
    if (!Number.isFinite(num)) return;
    const rounded = Math.round(clamp(num, min, max));
    if (String(rounded) !== trimmed) {
      setter(String(rounded));
    }
  };

  const handleSaveSettings = async (event: React.FormEvent) => {
    event.preventDefault();
    if (settingsSaving) return;
    setSettingsError(null);
    setSettingsSavedMsg(null);

    const parsedDaily = parseSpanishNumber(dailyMinutesDraft);
    if (!Number.isFinite(parsedDaily) || parsedDaily < 5 || parsedDaily > 180) {
      setSettingsError('La duración diaria debe estar entre 5 y 180 minutos.');
      return;
    }

    const parsedMaxNew = parseSpanishNumber(maxNewDraft);
    if (!Number.isFinite(parsedMaxNew) || parsedMaxNew < 0 || parsedMaxNew > 50) {
      setSettingsError('Las palabras nuevas al día deben estar entre 0 y 50.');
      return;
    }

    const parsedReceptive = parseSpanishNumber(retentionReceptiveDraft);
    if (!Number.isFinite(parsedReceptive) || parsedReceptive < 70 || parsedReceptive > 97) {
      setSettingsError('La retención objetivo de comprensión debe estar entre 70 % y 97 %.');
      return;
    }

    const parsedProductive = parseSpanishNumber(retentionProductiveDraft);
    if (!Number.isFinite(parsedProductive) || parsedProductive < 70 || parsedProductive > 97) {
      setSettingsError('La retención objetivo de producción debe estar entre 70 % y 97 %.');
      return;
    }

    const dailyMinutes = Math.round(clamp(parsedDaily, 5, 180));
    const maxNewPerDay = Math.round(clamp(parsedMaxNew, 0, 50));
    const desiredRetentionReceptive = Math.round(clamp(parsedReceptive, 70, 97)) / 100;
    const desiredRetentionProductive = Math.round(clamp(parsedProductive, 70, 97)) / 100;

    setSettingsSaving(true);
    try {
      await updatePreferences({
        dailyMinutes,
        maxNewPerDay,
        desiredRetentionReceptive,
        desiredRetentionProductive,
      });
      setDailyMinutesDraft(String(dailyMinutes));
      setMaxNewDraft(String(maxNewPerDay));
      setRetentionReceptiveDraft(String(Math.round(desiredRetentionReceptive * 100)));
      setRetentionProductiveDraft(String(Math.round(desiredRetentionProductive * 100)));
      setSettingsSavedMsg('Ajustes guardados.');
    } catch {
      setSettingsError('No se pudieron guardar los ajustes. Inténtalo de nuevo.');
    } finally {
      setSettingsSaving(false);
    }
  };

  const nextMilestone =
    pack.milestones.find((m) => projection.knownCount < m.targetKnownNodes) ??
    pack.milestones[pack.milestones.length - 1];

  // QA-34: Use Web Share API with files on iOS PWA when supported, falling back to anchor download.
  const handleExport = async (kind: 'light' | 'full') => {
    setImportReport(null);
    try {
      const json = kind === 'full' ? await exportPortableBackup() : await exportFullBackup();
      const summary = describeBackup(json);
      const filename = `klang-copia${kind === 'full' ? '-completa' : ''}-${pack.id}-${projection.todayKey}.json`;
      const inventory = `${INTEGER_FORMATTER.format(summary.events)} registros, ${summary.contents} textos${
        kind === 'full' ? ` y ${summary.media} audios (${formatBytes(summary.mediaBytes)})` : ', sin audio'
      }`;
      const markDone = async () => {
        const at = new Date();
        await markBackupExported(at);
        setLastBackupAt(at.toISOString());
      };
      const blob = new Blob([json], { type: 'application/json' });

      if (
        typeof File !== 'undefined' &&
        typeof navigator !== 'undefined' &&
        typeof navigator.share === 'function' &&
        typeof navigator.canShare === 'function'
      ) {
        const file = new File([blob], filename, { type: 'application/json' });
        if (navigator.canShare({ files: [file] })) {
          try {
            await navigator.share({
              files: [file],
              title: 'Copia de Klang',
            });
            await markDone();
            setBackupNotice(`Copia compartida: ${inventory}.`);
            return;
          } catch (err) {
            if (err instanceof DOMException && err.name === 'AbortError') {
              return;
            }
            // Fall through to desktop blob download if sharing failed unexpectedly.
          }
        }
      }

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
      await markDone();
      setBackupNotice(`Copia descargada: ${inventory}.`);
    } catch {
      setBackupNotice('No se pudo generar la copia de seguridad.');
    }
  };

  // QA-14: Strict Zod import report with skipped counts and warnings.
  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportReport(null);
    setBackupNotice(null);
    try {
      const text = await file.text();
      const report = await importPortableBackup(text);
      setImportReport(report);
      const parts = [
        `${report.importedEvents} registro${report.importedEvents === 1 ? '' : 's'} nuevo${report.importedEvents === 1 ? '' : 's'}`,
        `${report.importedContents} texto${report.importedContents === 1 ? '' : 's'}`,
        `${report.importedMedia} audio${report.importedMedia === 1 ? '' : 's'}`,
      ];
      if (report.preferencesApplied) {
        parts.push('ajustes aplicados');
      }
      const skippedTotal = report.skippedEvents + report.skippedContents;
      const skippedSuffix =
        skippedTotal > 0
          ? ` (${report.skippedEvents} registro${report.skippedEvents === 1 ? '' : 's'} y ${report.skippedContents} texto${report.skippedContents === 1 ? '' : 's'} omitidos)`
          : '';
      setBackupNotice(`Copia importada: ${parts.join(', ')}${skippedSuffix}.`);
      void triggerSync();
      void getMediaInventory().then(setMediaInventory);
    } catch (error) {
      setBackupNotice(
        error instanceof Error && error.message
          ? error.message
          : 'No se pudo leer el archivo de copia de seguridad.'
      );
    }
    e.target.value = '';
  };

  const handleRetryUpload = async (kind: 'content' | 'media', id: string) => {
    const key = `${kind}:${id}`;
    setRetryingUploadKey(key);
    try {
      await retryFailedUpload(kind, id);
    } finally {
      setRetryingUploadKey(null);
    }
  };

  const handleDismissQuarantined = async (eventId: string) => {
    setDismissingEventId(eventId);
    try {
      await dismissQuarantinedEvent(eventId);
    } finally {
      setDismissingEventId(null);
    }
  };

  const totalMonthHours = (projection.monthlyMinutesInApp + projection.monthlyMinutesExternal) / 60;
  const appMonthHours = projection.monthlyMinutesInApp / 60;
  const extMonthHours = projection.monthlyMinutesExternal / 60;

  const recentDays = useMemo(() => buildRecentDays(now, 14), [now]);
  const { levelCounts } = projection;
  const totalTrackedWords =
    levelCounts.seen + levelCounts.learning + levelCounts.learned + levelCounts.known;

  return (
    <div className="flex flex-col gap-5">
      <header>
        <h1 className="font-display text-4xl font-extrabold tracking-tight">Progreso</h1>
        <p className="text-xs font-medium text-[var(--muted)]">
          Resumen de tu historial de práctica · {pack.nativeName} ({projection.stage})
        </p>
      </header>

      {/* Top Honest Metric Cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <section className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5">
          <h2 className="text-xs font-semibold text-[var(--muted)]">Vocabulario</h2>
          <p className="mt-1 text-4xl font-bold tabular-nums">
            {INTEGER_FORMATTER.format(totalTrackedWords)}
          </p>
          <p className="mt-1 text-xs text-[var(--muted)]">
            {INTEGER_FORMATTER.format(levelCounts.known)} conocidas ·{' '}
            {INTEGER_FORMATTER.format(levelCounts.learned)} aprendidas
          </p>
        </section>

        <section className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5">
          <h2 className="text-xs font-semibold text-[var(--muted)]">Retención observada</h2>
          <p className="mt-1 text-4xl font-bold tabular-nums">
            {projection.observedRetention !== null
              ? `${INTEGER_FORMATTER.format(Math.round(projection.observedRetention * 100))} %`
              : '—'}
          </p>
          <p className="mt-1 text-xs text-[var(--muted)]">
            {projection.retentionSampleSize > 0
              ? `objetivo ${INTEGER_FORMATTER.format(Math.round(preferences.desiredRetentionReceptive * 100))} % · muestra de ${INTEGER_FORMATTER.format(projection.retentionSampleSize)} repasos en días distintos`
              : `Aún sin muestra: los repasos del mismo día no cuentan (${INTEGER_FORMATTER.format(projection.totalReviews)} en total).`}
          </p>
        </section>

        <section className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5">
          <h2 className="text-xs font-semibold text-[var(--muted)]">Horas últimos 30 días</h2>
          <p className="mt-1 text-4xl font-bold tabular-nums">
            {HOURS_FORMATTER.format(totalMonthHours)} h
          </p>
          <p className="mt-1 text-xs text-[var(--muted)]">
            {HOURS_FORMATTER.format(appMonthHours)} h en la app ·{' '}
            {HOURS_FORMATTER.format(extMonthHours)} h fuera
          </p>
        </section>
      </div>

      {/* QA-42: 4-Level Mastery Breakdown */}
      <section className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-display text-lg font-extrabold">Niveles de dominio</h2>
          <span className="text-xs font-medium text-[var(--muted)]">
            Cada palabra sube según tus lecturas y repasos
          </span>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <div className="rounded-2xl border border-[var(--border)] bg-[var(--bg)] p-3">
            <p className="text-xs font-semibold text-[var(--muted)]">Vistas</p>
            <p className="mt-1 font-display text-2xl font-extrabold tabular-nums">
              {INTEGER_FORMATTER.format(levelCounts.seen)}
            </p>
            <p className="mt-0.5 text-[11px] text-[var(--muted)]">Encontradas en textos</p>
          </div>
          <div className="rounded-2xl border border-[var(--border)] bg-[var(--bg)] p-3">
            <p className="text-xs font-semibold text-[var(--muted)]">Aprendiendo</p>
            <p className="mt-1 font-display text-2xl font-extrabold tabular-nums">
              {INTEGER_FORMATTER.format(levelCounts.learning)}
            </p>
            <p className="mt-0.5 text-[11px] text-[var(--muted)]">En repaso activo</p>
          </div>
          <div className="rounded-2xl border border-[var(--border)] bg-[var(--bg)] p-3">
            <p className="text-xs font-semibold text-[var(--muted)]">Aprendidas</p>
            <p className="mt-1 font-display text-2xl font-extrabold tabular-nums">
              {INTEGER_FORMATTER.format(levelCounts.learned)}
            </p>
            <p className="mt-0.5 text-[11px] text-[var(--muted)]">Estables más de 7 días</p>
          </div>
          <div className="rounded-2xl border border-[var(--ink)]/25 bg-[var(--warm)] p-3">
            <p className="text-xs font-semibold text-[var(--ink)]">Conocidas</p>
            <p className="mt-1 font-display text-2xl font-extrabold tabular-nums">
              {INTEGER_FORMATTER.format(levelCounts.known)}
            </p>
            <p className="mt-0.5 text-[11px] text-[var(--ink)]/75">Estables a largo plazo</p>
          </div>
        </div>
      </section>

      {/* QA-43: Habit Streak & 14-day Local Activity Strip */}
      <section className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CalendarDays className="h-5 w-5" />
            <h2 className="font-display text-lg font-extrabold">Constancia (últimos 14 días)</h2>
          </div>
          <span className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--warm)] px-3 text-xs font-bold tabular-nums">
            <Flame
              className={`h-3.5 w-3.5 ${
                projection.streakDays > 0
                  ? 'text-[var(--strand-output)]'
                  : 'text-[var(--muted)]'
              }`}
            />
            Racha de sesiones completas: {projection.streakDays} {projection.streakDays === 1 ? 'día' : 'días'}
          </span>
        </div>

        <div
          className="mt-3 grid grid-cols-7 gap-1.5 sm:grid-cols-14"
          role="list"
          aria-label="Actividad de los últimos 14 días"
        >
          {recentDays.map((day) => {
            const activity = projection.activityByDay.get(day.dayKey);
            const hasSession = (activity?.sessionsCompleted ?? 0) > 0;
            const minutes = Math.round(activity?.minutes ?? 0);
            const hasPractice = minutes > 0;
            const isToday = day.dayKey === projection.todayKey;
            const labelDate = day.date.toLocaleDateString('es-ES', {
              weekday: 'long',
              day: 'numeric',
              month: 'short',
            });
            const statusText = hasSession
              ? `${activity!.sessionsCompleted} sesión${activity!.sessionsCompleted === 1 ? '' : 'es'}, ${minutes} min`
              : hasPractice
                ? `${minutes} min de práctica`
                : 'Sin práctica';

            return (
              <div
                key={day.dayKey}
                role="listitem"
                title={`${labelDate}: ${statusText}`}
                aria-label={`${labelDate}: ${statusText}`}
                className={`flex flex-col items-center justify-center rounded-2xl border py-2 text-center ${
                  hasSession
                    ? 'border-[var(--ink)] bg-[var(--strand-study)] text-[var(--ink)]'
                    : hasPractice
                      ? 'border-[var(--ink)]/50 bg-[var(--strand-fluency)] text-[var(--ink)]'
                      : 'border-[var(--border)] bg-[var(--bg)] text-[var(--muted)]'
                } ${isToday ? 'ring-2 ring-[var(--ink)] ring-offset-1' : ''}`}
              >
                <span className="text-[10px] font-bold">{day.weekdayShort}</span>
                <span className="mt-0.5 text-xs font-extrabold tabular-nums">{day.dayNum}</span>
                <span className="mt-0.5 flex h-3.5 items-center justify-center text-[10px] font-bold tabular-nums">
                  {hasSession ? (
                    <Check className="h-3 w-3" />
                  ) : hasPractice ? (
                    `${minutes}m`
                  ) : (
                    '·'
                  )}
                </span>
              </div>
            );
          })}
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-4 text-[11px] text-[var(--muted)]">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-3 w-3 rounded border border-[var(--ink)] bg-[var(--strand-study)]" />
            Sesión completada
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-3 w-3 rounded border border-[var(--ink)]/50 bg-[var(--strand-fluency)]" />
            Minutos practicados
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-3 w-3 rounded border border-[var(--border)] bg-[var(--bg)]" />
            Sin actividad
          </span>
        </div>
      </section>

      {/* Milestone Progress */}
      {nextMilestone && (
        <section className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h2 className="font-display text-lg font-extrabold">
                Siguiente hito: {nextMilestone.label} ({nextMilestone.cefr})
              </h2>
              <p className="text-xs text-[var(--muted)]">{nextMilestone.descriptionEs}</p>
            </div>
            {pack.examTasks && pack.examTasks.length > 0 && (
              <Link
                to="/exam"
                className="inline-flex min-h-11 items-center rounded-full border border-[var(--ink)] bg-[var(--warm)] px-4 text-xs font-bold text-[var(--ink)]"
              >
                Practicar tareas y carpeta de evidencias ({projection.examAttempts.length})
              </Link>
            )}
            <span className="text-sm font-bold tabular-nums" title="Palabras conocidas / recuento orientativo">
              {INTEGER_FORMATTER.format(projection.knownCount)} /{' '}
              {INTEGER_FORMATTER.format(nextMilestone.targetKnownNodes)} palabras
            </span>
          </div>
          {nextMilestone.levels && (
            <ul className="mt-3 flex flex-wrap gap-2" aria-label="Nivel por parte de la prueba">
              {nextMilestone.levels.map((level) => (
                <li key={level.partEs} className="rounded-full bg-[var(--bg)] px-3 py-1 text-xs font-bold">
                  {level.partEs}: {level.cefr}
                </li>
              ))}
            </ul>
          )}
          {nextMilestone.canDoEs && (
            <div className="mt-3">
              <p className="text-xs font-bold">Qué podrás hacer</p>
              <ul className="mt-1 list-disc pl-5 text-xs text-[var(--muted)]">
                {nextMilestone.canDoEs.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          )}
          <p className="mt-3 text-[11px] text-[var(--muted)]">
            El recuento de palabras es orientativo y no lo exige ninguna prueba. El curso actual enseña{' '}
            {INTEGER_FORMATTER.format(pack.nodes.length)} palabras y expresiones.
            {nextMilestone.sourceUrl && (
              <>
                {' '}Niveles y tareas según la{' '}
                <a href={nextMilestone.sourceUrl} target="_blank" rel="noreferrer" className="font-bold underline">
                  ficha oficial
                </a>
                {nextMilestone.reviewedOn ? `, revisada el ${new Intl.DateTimeFormat('es-ES', { dateStyle: 'long' }).format(new Date(`${nextMilestone.reviewedOn}T12:00:00`))}` : ''}.
              </>
            )}
          </p>
          <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-[var(--border)]">
            <div
              className="h-full rounded-full bg-[var(--strand-input)] transition-all"
              style={{
                width: `${Math.min(
                  100,
                  Math.round((projection.knownCount / nextMilestone.targetKnownNodes) * 100)
                )}%`,
              }}
            />
          </div>
        </section>
      )}

      {/* Writing history with immediate or queued corrections */}
      <section className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 font-display text-lg font-extrabold">
            <PenLine className="h-5 w-5" /> Escritura
          </h2>
          {pendingFeedbackCount > 0 && (
            <button
              type="button"
              disabled={feedbackQueueBusy}
              onClick={() => void processFeedbackQueue()}
              className="inline-flex h-10 items-center gap-1.5 rounded-full bg-[var(--ink)] px-4 text-xs font-bold text-white disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${feedbackQueueBusy ? 'animate-spin' : ''}`} />
              {feedbackQueueBusy
                ? 'Corrigiendo…'
                : `Corregir ${pendingFeedbackCount} pendiente${pendingFeedbackCount === 1 ? '' : 's'}`}
            </button>
          )}
        </div>
        <p className="mt-1 text-xs text-[var(--muted)]">
          {INTEGER_FORMATTER.format(projection.productionSubmissions.length)} respuestas escritas. Las que escribes sin conexión se corrigen solas al reconectar.{' '}
          <Link to="/write" search={{}} className="font-bold text-[var(--ink)] underline">
            Frases para fijar correcciones
          </Link>
        </p>
        {recentWriting.length > 0 && (
          <ul className="mt-3 divide-y divide-[var(--border)]">
            {recentWriting.map((entry) => (
              <li key={entry.eventId} className="py-3 text-sm">
                <details>
                  <summary className="cursor-pointer">
                    <span lang={pack.id} className="font-semibold">
                      {entry.responseText}
                    </span>
                    <span className="block text-xs text-[var(--muted)]">
                      {new Date(entry.createdAt).toLocaleDateString('es-ES', {
                        day: 'numeric',
                        month: 'short',
                      })}{' '}
                      ·{' '}
                      {entry.status === 'pending'
                        ? 'Corrección pendiente'
                        : entry.feedback
                          ? entry.feedback.isCorrect
                            ? 'Correcta'
                            : `${entry.feedback.issues.length || 'Con'} corrección${entry.feedback.issues.length === 1 ? '' : 'es'}`
                          : 'Corregida'}
                    </span>
                  </summary>
                  <div className="mt-2">
                    <p className="mb-2 text-xs text-[var(--muted)]">{entry.prompt}</p>
                    {entry.feedback ? (
                      <FeedbackCard feedback={entry.feedback} responseText={entry.responseText} />
                    ) : entry.feedbackText ? (
                      <p className="rounded-2xl bg-[var(--bg)] p-3 text-xs">{entry.feedbackText}</p>
                    ) : (
                      <p className="text-xs text-[var(--muted)]">
                        Se pedirá la corrección cuando haya conexión con el servidor.
                      </p>
                    )}
                  </div>
                </details>
              </li>
            ))}
          </ul>
        )}
      </section>

      <HabitSettings />

      {/* Settings & Sync */}
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        {/* QA-25 & QA-27: Study settings with string drafts and explicit validation */}
        <section className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5">
          <h2 className="font-display text-lg font-extrabold">Ajustes de estudio</h2>
          <form
            noValidate
            onSubmit={(e) => void handleSaveSettings(e)}
            className="mt-3 flex flex-col divide-y divide-[var(--border)] text-sm"
          >
            <label className="flex items-center justify-between gap-3 py-3">
              <span>
                <span className="block font-semibold">Duración diaria (min)</span>
                <span className="block text-xs text-[var(--muted)]">Entre 5 y 180 minutos</span>
              </span>
              <input
                type="text"
                inputMode="numeric"
                value={dailyMinutesDraft}
                onChange={(e) => {
                  setDailyMinutesDraft(e.target.value);
                  setSettingsError(null);
                  setSettingsSavedMsg(null);
                }}
                onBlur={() => clampDraftOnBlur(dailyMinutesDraft, 5, 180, setDailyMinutesDraft)}
                className="w-20 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-right font-bold tabular-nums"
              />
            </label>

            <label className="flex items-center justify-between gap-3 py-3">
              <span>
                <span className="block font-semibold">Palabras nuevas al día</span>
                <span className="block text-xs text-[var(--muted)]">Entre 0 y 50 palabras</span>
              </span>
              <input
                type="text"
                inputMode="numeric"
                value={maxNewDraft}
                onChange={(e) => {
                  setMaxNewDraft(e.target.value);
                  setSettingsError(null);
                  setSettingsSavedMsg(null);
                }}
                onBlur={() => clampDraftOnBlur(maxNewDraft, 0, 50, setMaxNewDraft)}
                className="w-20 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-right font-bold tabular-nums"
              />
            </label>

            <label className="flex items-center justify-between gap-3 py-3">
              <span>
                <span className="block font-semibold">Retención objetivo (comprensión, %)</span>
                <span className="block text-xs text-[var(--muted)]">Entre 70 % y 97 % (85 % recomendado)</span>
              </span>
              <input
                type="text"
                inputMode="numeric"
                value={retentionReceptiveDraft}
                onChange={(e) => {
                  setRetentionReceptiveDraft(e.target.value);
                  setSettingsError(null);
                  setSettingsSavedMsg(null);
                }}
                onBlur={() =>
                  clampDraftOnBlur(retentionReceptiveDraft, 70, 97, setRetentionReceptiveDraft)
                }
                className="w-20 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-right font-bold tabular-nums"
              />
            </label>

            <label className="flex items-center justify-between gap-3 py-3">
              <span>
                <span className="block font-semibold">Retención objetivo (producción, %)</span>
                <span className="block text-xs text-[var(--muted)]">Entre 70 % y 97 % (90 % recomendado)</span>
              </span>
              <input
                type="text"
                inputMode="numeric"
                value={retentionProductiveDraft}
                onChange={(e) => {
                  setRetentionProductiveDraft(e.target.value);
                  setSettingsError(null);
                  setSettingsSavedMsg(null);
                }}
                onBlur={() =>
                  clampDraftOnBlur(retentionProductiveDraft, 70, 97, setRetentionProductiveDraft)
                }
                className="w-20 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-right font-bold tabular-nums"
              />
            </label>

            {projection.cards.size > 0 && (
              <p className="py-2 text-xs text-[var(--muted)]">
                Carga estimada con retención media del {retentionPreview.pct} %:{' '}
                <strong className="text-[var(--ink)]">
                  ~{HOURS_FORMATTER.format(retentionPreview.proposedMinPerDay)} min/día
                </strong>{' '}
                (actual: ~{HOURS_FORMATTER.format(retentionPreview.currentMinPerDay)} min/día durante los próximos 30 días).
              </p>
            )}

            <div className="pt-3">
              {settingsError && (
                <p role="alert" className="mb-2 text-xs font-semibold text-[var(--strand-output)]">
                  {settingsError}
                </p>
              )}
              {settingsSavedMsg && (
                <p role="status" className="mb-2 text-xs font-semibold text-[var(--ink)]">
                  {settingsSavedMsg}
                </p>
              )}
              <button
                type="submit"
                disabled={settingsSaving || !settingsDirty}
                className="inline-flex h-10 items-center justify-center rounded-full bg-[var(--ink)] px-5 text-xs font-bold text-white disabled:opacity-40"
              >
                {settingsSaving ? 'Guardando…' : 'Guardar ajustes'}
              </button>
            </div>
          </form>

          {/* Device-only reading & privacy settings (15.1 & 15.2) */}
          <div className="mt-5 flex flex-col gap-3 border-t border-[var(--border)] pt-4 text-xs">
            <h3 className="font-display text-base font-extrabold">Lectura y privacidad (este dispositivo)</h3>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold">Tamaño de texto</span>
              <div className="flex gap-1.5" role="group" aria-label="Tamaño de texto">
                {([100, 115, 130] as TextScale[]).map((scale) => (
                  <button
                    key={scale}
                    type="button"
                    aria-pressed={displayPrefs.textScale === scale}
                    onClick={() => updateDisplay({ textScale: scale })}
                    className={`min-h-11 rounded-full border px-3.5 font-bold ${
                      displayPrefs.textScale === scale
                        ? 'border-[var(--ink)] bg-[var(--ink)] text-white'
                        : 'border-[var(--border)] bg-[var(--bg)]'
                    }`}
                  >
                    {scale} %
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold">Espaciado de lectura</span>
              <div className="flex gap-1.5" role="group" aria-label="Espaciado de lectura">
                {([
                  { id: 'normal', label: 'Normal' },
                  { id: 'wide', label: 'Amplio' },
                ] as { id: TextSpacing; label: string }[]).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={displayPrefs.spacing === opt.id}
                    onClick={() => updateDisplay({ spacing: opt.id })}
                    className={`min-h-11 rounded-full border px-3.5 font-bold ${
                      displayPrefs.spacing === opt.id
                        ? 'border-[var(--ink)] bg-[var(--ink)] text-white'
                        : 'border-[var(--border)] bg-[var(--bg)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="block font-semibold">Corrección de escritura y tutor</span>
                <span className="text-[var(--muted)]">
                  En «Solo local», lo que escribes desde ahora se queda en este dispositivo: ni se envía a corregir ni se
                  sincroniza con los demás, así que solo lo conservas aquí y en tu copia. Lo ya sincronizado sigue en el
                  servidor, y los textos que importas se sincronizan igual.
                </span>
              </div>
              <div className="flex gap-1.5" role="group" aria-label="Modo de corrección">
                {([
                  { id: 'auto', label: 'Automático' },
                  { id: 'local_only', label: 'Solo local' },
                ] as { id: CorrectionMode; label: string }[]).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={displayPrefs.correctionMode === opt.id}
                    onClick={() => updateDisplay({ correctionMode: opt.id })}
                    className={`min-h-11 rounded-full border px-3.5 font-bold ${
                      displayPrefs.correctionMode === opt.id
                        ? 'border-[var(--ink)] bg-[var(--ink)] text-white'
                        : 'border-[var(--border)] bg-[var(--bg)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Sync, Backup, Quarantined Events & Failed Uploads */}
        <section className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5">
          <h2 className="font-display text-lg font-extrabold">Sincronización y copia de seguridad</h2>
          <p className="mt-1 text-xs text-[var(--muted)]">
            Dispositivo: <code className="font-mono text-[var(--ink)]">{deviceId}</code> · Estado:{' '}
            <strong className="text-[var(--ink)]">{SYNC_STATUS_LABEL[syncStatus]}</strong> (
            {INTEGER_FORMATTER.format(pendingSyncCount)} pendientes)
            {lastSyncedAt && ` · Última: ${new Date(lastSyncedAt).toLocaleTimeString('es-ES')}`}
          </p>

          {/* QA-01: Clear sync error display */}
          {lastSyncError && (syncStatus === 'error' || syncStatus === 'unauthorized') && (
            <div
              role="alert"
              className="mt-3 flex items-start gap-2 rounded-2xl border border-[var(--strand-output)] bg-[var(--bg)] p-3 text-xs"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 flex-none text-[var(--strand-output)]" />
              <p className="font-semibold text-[var(--ink)]">{lastSyncError}</p>
            </div>
          )}

          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void triggerSync()}
              className="inline-flex h-10 items-center gap-1.5 rounded-full bg-[var(--ink)] px-4 text-xs font-bold text-white"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncStatus === 'syncing' ? 'animate-spin' : ''}`} />
              Sincronizar ahora
            </button>

            <button
              type="button"
              onClick={() => void handleExport('full')}
              className="inline-flex h-10 items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--bg)] px-4 text-xs font-bold"
            >
              <Download className="h-3.5 w-3.5" />
              Copia completa (con audio)
            </button>
            <button
              type="button"
              onClick={() => void handleExport('light')}
              className="inline-flex h-10 items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--bg)] px-4 text-xs font-bold"
            >
              <Download className="h-3.5 w-3.5" />
              Copia ligera (sin audio)
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex h-10 items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--bg)] px-4 text-xs font-bold"
            >
              <Upload className="h-3.5 w-3.5" />
              Importar copia
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json"
              onChange={(e) => void handleImportFile(e)}
              className="hidden"
            />
          </div>

          <p className="mt-2 text-xs text-[var(--muted)]">
            {mediaInventory
              ? `Audios importados en este dispositivo: ${mediaInventory.count} (${formatBytes(mediaInventory.bytes)}). La copia completa los incluye con su suma de comprobación y se restaura sin servidor.`
              : 'La copia completa incluye los audios importados y se restaura sin servidor.'}{' '}
            {lastBackupAt
              ? `Última copia: ${new Date(lastBackupAt).toLocaleString('es-ES', { dateStyle: 'medium', timeStyle: 'short' })}.`
              : 'Aún no has descargado ninguna copia en este dispositivo.'}
          </p>

          {/* Device storage & offline diagnostics (11.3) */}
          <div className="mt-4 rounded-2xl border border-[var(--border)] bg-[var(--bg)] p-3.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-bold text-[var(--ink)]">Estado del dispositivo</h3>
              {storageDiag?.canPersist && !storageDiag.persisted && (
                <button
                  type="button"
                  disabled={persistingStorage}
                  onClick={() => void handleRequestPersist()}
                  className="inline-flex min-h-11 items-center rounded-full border border-[var(--ink)] bg-[var(--surface)] px-3.5 font-bold text-[var(--ink)] disabled:opacity-50"
                >
                  {persistingStorage ? 'Solicitando…' : 'Proteger almacenamiento'}
                </button>
              )}
              {storageDiag?.persisted && (
                <span className="rounded-full bg-[var(--strand-study)]/20 px-2.5 py-1 text-[11px] font-bold text-[var(--ink)]">
                  Almacenamiento persistente activo
                </span>
              )}
            </div>
            <dl className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              <div>
                <dt className="text-[var(--muted)]">Eventos pendientes de subir</dt>
                <dd className="font-bold tabular-nums">{INTEGER_FORMATTER.format(pendingSyncCount)}</dd>
              </div>
              <div>
                <dt className="text-[var(--muted)]">Audios locales importados</dt>
                <dd className="font-bold tabular-nums">
                  {mediaInventory ? `${mediaInventory.count} (${formatBytes(mediaInventory.bytes)})` : '—'}
                </dd>
              </div>
              <div>
                <dt className="text-[var(--muted)]">Última sincronización</dt>
                <dd className="font-bold">
                  {lastSyncedAt
                    ? new Date(lastSyncedAt).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' })
                    : 'Sin sincronizar aún'}
                </dd>
              </div>
              <div>
                <dt className="text-[var(--muted)]">Espacio ocupado en el navegador</dt>
                <dd className="font-bold tabular-nums">
                  {storageDiag?.usageBytes !== undefined
                    ? `${formatBytes(storageDiag.usageBytes)}${
                        storageDiag.quotaBytes ? ` de ${formatBytes(storageDiag.quotaBytes)}` : ''
                      }`
                    : 'No informado por el navegador'}
                </dd>
              </div>
            </dl>
          </div>

          {/* Revocable device pairing (16.3) */}
          <details
            className="mt-4 rounded-2xl border border-[var(--border)] bg-[var(--bg)] p-3.5 text-xs"
            onToggle={(e) => {
              if ((e.currentTarget as HTMLDetailsElement).open) void refreshDevices();
            }}
          >
            <summary className="cursor-pointer font-bold text-[var(--ink)]">
              Emparejar otro dispositivo (token revocable)
            </summary>
            <div className="mt-3 flex flex-col gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={pairBusy}
                  onClick={async () => {
                    setPairBusy(true);
                    setPairMsg(null);
                    try {
                      const res = await createPairingCode();
                      if ('error' in res) setPairMsg(res.error);
                      else setPairCodeInfo(res);
                    } finally {
                      setPairBusy(false);
                    }
                  }}
                  className="inline-flex min-h-11 items-center rounded-full bg-[var(--ink)] px-4 font-bold text-white disabled:opacity-50"
                >
                  Generar código (10 min)
                </button>
                {pairCodeInfo && (
                  <span className="rounded-xl bg-[var(--warm)] px-3 py-2 font-mono text-sm font-extrabold tracking-widest text-[var(--ink)]">
                    {pairCodeInfo.code}
                  </span>
                )}
              </div>

              <form
                className="flex flex-wrap items-end gap-2"
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!pairCodeInput.trim() || !pairNameInput.trim() || pairBusy) return;
                  setPairBusy(true);
                  setPairMsg(null);
                  try {
                    const res = await pairDeviceWithCode(pairCodeInput.trim(), pairNameInput.trim());
                    if ('error' in res) {
                      setPairMsg(res.error);
                    } else {
                      setPairCodeInput('');
                      setPairNameInput('');
                      setPairMsg(`Dispositivo «${res.name}» vinculado. Sincronizando…`);
                      void triggerSync();
                      void refreshDevices();
                    }
                  } finally {
                    setPairBusy(false);
                  }
                }}
              >
                <label className="flex flex-col gap-1 font-semibold">
                  Código de 8 caracteres
                  <input
                    type="text"
                    maxLength={12}
                    value={pairCodeInput}
                    onChange={(e) => setPairCodeInput(e.target.value)}
                    placeholder="ABCD2345"
                    className="h-11 w-32 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-2.5 font-mono uppercase"
                  />
                </label>
                <label className="flex min-w-0 flex-1 flex-col gap-1 font-semibold">
                  Nombre de este dispositivo
                  <input
                    type="text"
                    maxLength={80}
                    value={pairNameInput}
                    onChange={(e) => setPairNameInput(e.target.value)}
                    placeholder="Ej. iPhone de casa"
                    className="h-11 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-2.5"
                  />
                </label>
                <button
                  type="submit"
                  disabled={pairBusy || !pairCodeInput.trim() || !pairNameInput.trim()}
                  className="inline-flex min-h-11 items-center rounded-full border border-[var(--ink)] bg-[var(--surface)] px-4 font-bold disabled:opacity-40"
                >
                  Vincular
                </button>
              </form>

              {pairMsg && <p role="status" className="font-semibold text-[var(--ink)]">{pairMsg}</p>}

              {pairedDevices.length > 0 && (
                <ul className="divide-y divide-[var(--border)]">
                  {pairedDevices.map((dev) => (
                    <li key={dev.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                      <div>
                        <span className="font-bold">{dev.name}</span>
                        <span className="ml-2 text-[var(--muted)]">
                          {dev.revokedAt ? 'Revocado' : 'Activo'} ·{' '}
                          {new Date(dev.createdAt).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })}
                        </span>
                      </div>
                      {!dev.revokedAt && (
                        <button
                          type="button"
                          onClick={async () => {
                            if (await revokePairedDevice(dev.id)) void refreshDevices();
                          }}
                          className="inline-flex min-h-11 items-center rounded-full border border-[var(--strand-output)] px-3 text-[11px] font-bold text-[var(--strand-output)]"
                        >
                          Revocar
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </details>

          {backupNotice && (
            <div role="status" className="mt-3 rounded-2xl bg-[var(--warm)] p-3 text-xs">
              <p className="font-semibold text-[var(--ink)]">{backupNotice}</p>
              {importReport && importReport.warnings.length > 0 && (
                <ul className="mt-2 list-disc space-y-1 pl-4 text-[11px] text-[var(--ink)]/85">
                  {importReport.warnings.map((warning, idx) => (
                    <li key={idx}>{warning}</li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {/* QA-01: Quarantined events panel */}
          {quarantinedEvents.length > 0 && (
            <div
              role="alert"
              className="mt-4 rounded-2xl border border-[var(--strand-output)] bg-[var(--bg)] p-3 text-xs"
            >
              <div className="flex items-center gap-1.5 font-bold text-[var(--ink)]">
                <AlertTriangle className="h-4 w-4 text-[var(--strand-output)]" />
                Registros apartados por error ({quarantinedEvents.length})
              </div>
              <p className="mt-1 text-[var(--muted)]">
                El resto de tu progreso sigue sincronizándose con normalidad. Puedes descartar los registros rechazados:
              </p>
              <ul className="mt-2 divide-y divide-[var(--border)]">
                {quarantinedEvents.map((ev) => (
                  <li key={ev.eventId} className="flex items-start justify-between gap-2 py-2">
                    <div className="min-w-0">
                      <p className="font-semibold text-[var(--ink)]">
                        {EVENT_KIND_LABEL[ev.kind] ?? ev.kind} ·{' '}
                        {new Date(ev.createdAt).toLocaleDateString('es-ES', {
                          day: 'numeric',
                          month: 'short',
                        })}
                      </p>
                      <p className="text-[11px] text-[var(--muted)]">{ev.reason}</p>
                    </div>
                    <button
                      type="button"
                      disabled={dismissingEventId === ev.eventId}
                      onClick={() => void handleDismissQuarantined(ev.eventId)}
                      className="inline-flex h-8 flex-none items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--surface)] px-2.5 text-[11px] font-bold text-[var(--ink)] disabled:opacity-50"
                    >
                      <Trash2 className="h-3 w-3" />
                      Descartar
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* QA-15: Failed text/audio uploads panel */}
          {failedUploads.length > 0 && (
            <div
              role="alert"
              className="mt-4 rounded-2xl border border-[var(--strand-output)] bg-[var(--bg)] p-3 text-xs"
            >
              <div className="flex items-center gap-1.5 font-bold text-[var(--ink)]">
                <AlertTriangle className="h-4 w-4 text-[var(--strand-output)]" />
                Subidas rechazadas ({failedUploads.length})
              </div>
              <p className="mt-1 text-[var(--muted)]">
                Estos archivos se guardaron en este dispositivo pero el servidor no los aceptó:
              </p>
              <ul className="mt-2 divide-y divide-[var(--border)]">
                {failedUploads.map((item) => {
                  const key = `${item.kind}:${item.id}`;
                  return (
                    <li key={key} className="flex items-start justify-between gap-2 py-2">
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-[var(--ink)]">
                          {item.kind === 'media' ? 'Audio' : 'Texto'}: {item.title}
                        </p>
                        <p className="text-[11px] text-[var(--muted)]">{item.reason}</p>
                      </div>
                      <button
                        type="button"
                        disabled={retryingUploadKey === key}
                        onClick={() => void handleRetryUpload(item.kind, item.id)}
                        className="inline-flex h-8 flex-none items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--surface)] px-2.5 text-[11px] font-bold text-[var(--ink)] disabled:opacity-50"
                      >
                        <RotateCcw className="h-3 w-3" />
                        {retryingUploadKey === key ? 'Reintentando…' : 'Reintentar'}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
