import { Download, RefreshCw, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { exportFullBackup, importFullBackup } from '../db/localDb.ts';
import { useLearner } from '../state/LearnerProvider.tsx';

export function ProgressPage() {
  const {
    pack,
    projection,
    preferences,
    deviceId,
    syncStatus,
    pendingSyncCount,
    lastSyncedAt,
    updatePreferences,
    triggerSync,
  } = useLearner();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [backupNotice, setBackupNotice] = useState<string | null>(null);

  const nextMilestone =
    pack.milestones.find((m) => projection.knownCount < m.targetKnownNodes) ??
    pack.milestones[pack.milestones.length - 1];

  const handleExport = async () => {
    const json = await exportFullBackup();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `klang-backup-${pack.id}-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setBackupNotice('Copia de seguridad descargada.');
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const res = await importFullBackup(text);
      setBackupNotice(
        `Importación lista: +${res.eventsAdded} eventos nuevos, +${res.contentsAdded} textos.`
      );
      void triggerSync();
    } catch {
      setBackupNotice('No se pudo leer el archivo JSON de copia.');
    }
    e.target.value = '';
  };

  const totalMonthHours =
    Math.round(((projection.monthlyMinutesInApp + projection.monthlyMinutesExternal) / 60) * 10) /
    10;
  const appMonthHours = Math.round((projection.monthlyMinutesInApp / 60) * 10) / 10;
  const extMonthHours = Math.round((projection.monthlyMinutesExternal / 60) * 10) / 10;

  return (
    <div className="flex flex-col gap-5">
      <header>
        <h1 className="font-display text-4xl font-extrabold tracking-tight">Progreso</h1>
        <p className="text-xs font-medium text-[var(--muted)]">
          Métricas honestas derivadas de tu Event Log · {pack.nativeName} ({projection.stage})
        </p>
      </header>

      {/* Top Honest Metric Cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <section className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5">
          <h2 className="text-xs font-semibold text-[var(--muted)]">Nodos conocidos</h2>
          <p className="mt-1 text-4xl font-bold tabular-nums">{projection.knownCount}</p>
          <p className="mt-1 text-xs text-[var(--muted)]">
            +{projection.learningCount} en aprendizaje activo
          </p>
        </section>

        <section className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5">
          <h2 className="text-xs font-semibold text-[var(--muted)]">Retención real (FSRS)</h2>
          <p className="mt-1 text-4xl font-bold tabular-nums">
            {projection.observedRetention !== null
              ? `${Math.round(projection.observedRetention * 100)} %`
              : '—'}
          </p>
          <p className="mt-1 text-xs text-[var(--muted)]">
            objetivo {Math.round(preferences.desiredRetentionReceptive * 100)} % ·{' '}
            {projection.totalReviews} repasos
          </p>
        </section>

        <section className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5">
          <h2 className="text-xs font-semibold text-[var(--muted)]">Horas últimos 30 días</h2>
          <p className="mt-1 text-4xl font-bold tabular-nums">{totalMonthHours} h</p>
          <p className="mt-1 text-xs text-[var(--muted)]">
            {appMonthHours} h app · {extMonthHours} h fuera
          </p>
        </section>
      </div>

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
            <span className="text-sm font-bold tabular-nums">
              {projection.knownCount} / {nextMilestone.targetKnownNodes}
            </span>
          </div>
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

      {/* Settings & Sync */}
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        <section className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5">
          <h2 className="font-display text-lg font-extrabold">Ajustes del motor</h2>
          <div className="mt-3 flex flex-col divide-y divide-[var(--border)] text-sm">
            <label className="flex items-center justify-between py-3">
              <span className="font-semibold">Duración diaria (min)</span>
              <input
                type="number"
                min={5}
                max={90}
                value={preferences.dailyMinutes}
                onChange={(e) =>
                  void updatePreferences({ dailyMinutes: Math.max(5, Number(e.target.value) || 20) })
                }
                className="w-20 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1 text-right font-bold tabular-nums"
              />
            </label>

            <label className="flex items-center justify-between py-3">
              <span className="font-semibold">Nodos nuevos al día</span>
              <input
                type="number"
                min={1}
                max={30}
                value={preferences.maxNewPerDay}
                onChange={(e) =>
                  void updatePreferences({ maxNewPerDay: Math.max(1, Number(e.target.value) || 8) })
                }
                className="w-20 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1 text-right font-bold tabular-nums"
              />
            </label>

            <label className="flex items-center justify-between py-3">
              <span className="font-semibold">Retención FSRS recepción</span>
              <select
                value={preferences.desiredRetentionReceptive}
                onChange={(e) =>
                  void updatePreferences({ desiredRetentionReceptive: Number(e.target.value) })
                }
                className="rounded-xl border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1 font-bold"
              >
                <option value={0.8}>0,80 (ligero)</option>
                <option value={0.85}>0,85 (recomendado)</option>
                <option value={0.9}>0,90 (intenso)</option>
              </select>
            </label>
          </div>
        </section>

        <section className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5">
          <h2 className="font-display text-lg font-extrabold">Sincronización y datos</h2>
          <p className="mt-1 text-xs text-[var(--muted)]">
            Dispositivo: <code className="font-mono text-[var(--ink)]">{deviceId}</code> · Estado:{' '}
            <strong className="text-[var(--ink)]">{syncStatus}</strong> ({pendingSyncCount}{' '}
            pendientes)
            {lastSyncedAt && ` · Última: ${new Date(lastSyncedAt).toLocaleTimeString('es-ES')}`}
          </p>

          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void triggerSync()}
              className="inline-flex h-10 items-center gap-1.5 rounded-full bg-[var(--ink)] px-4 text-xs font-bold text-white"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Sincronizar ahora
            </button>

            <button
              type="button"
              onClick={() => void handleExport()}
              className="inline-flex h-10 items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--bg)] px-4 text-xs font-bold"
            >
              <Download className="h-3.5 w-3.5" />
              Exportar JSON
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex h-10 items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--bg)] px-4 text-xs font-bold"
            >
              <Upload className="h-3.5 w-3.5" />
              Importar JSON
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json"
              onChange={(e) => void handleImportFile(e)}
              className="hidden"
            />
          </div>

          {backupNotice && (
            <p className="mt-3 rounded-xl bg-[var(--warm)] px-3 py-2 text-xs font-semibold">
              {backupNotice}
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
