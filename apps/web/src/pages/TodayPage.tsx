import { Link } from '@tanstack/react-router';
import { Cloud, CloudOff, Play, Plus, RefreshCw, X } from 'lucide-react';
import { useState } from 'react';
import { StrandHouses } from '../components/StrandHouses.tsx';
import { useLearner } from '../state/LearnerProvider.tsx';

function formatSpanishDate(d: Date): string {
  const s = new Intl.DateTimeFormat('es-ES', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(d);
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function TodayPage() {
  const {
    pack,
    projection,
    sessionPlan,
    preferences,
    syncStatus,
    pendingSyncCount,
    triggerSync,
    appendEvent,
  } = useLearner();

  const [extModalOpen, setExtModalOpen] = useState(false);
  const [extMinutes, setExtMinutes] = useState(15);
  const [extModality, setExtModality] = useState<'listening' | 'reading' | 'speaking' | 'class'>(
    'listening'
  );
  const [extSource, setExtSource] = useState('Dansk i ørerne / calle en Copenhague');

  const handleSaveExternal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (extMinutes <= 0) return;
    await appendEvent({
      kind: 'external_input',
      payload: {
        minutes: extMinutes,
        modality: extModality,
        sourceLabel: extSource.trim() || 'Práctica externa',
      },
    });
    setExtModalOpen(false);
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Header */}
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-[var(--muted)]">{formatSpanishDate(new Date())}</p>
          <h1 className="font-display text-4xl font-extrabold tracking-tight">Hoy</h1>
        </div>

        <button
          type="button"
          onClick={() => void triggerSync()}
          className="inline-flex h-10 items-center gap-2 rounded-full bg-[var(--warm)] px-3.5 text-xs font-bold text-[var(--ink)] md:hidden"
        >
          {syncStatus === 'offline' ? (
            <CloudOff className="h-4 w-4 text-[var(--strand-output)]" />
          ) : syncStatus === 'syncing' ? (
            <RefreshCw className="h-4 w-4 animate-spin text-[var(--strand-input)]" />
          ) : (
            <Cloud className="h-4 w-4 text-[var(--strand-study)]" />
          )}
          {syncStatus === 'offline'
            ? `Offline (${pendingSyncCount})`
            : syncStatus === 'syncing'
              ? 'Sincronizando…'
              : pendingSyncCount > 0
                ? `${pendingSyncCount} pendientes`
                : 'Sincronizado'}
        </button>
      </header>

      {/* Main Grid: Session Card + Street Houses */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2 lg:items-start">
        {/* Session Card */}
        <section
          aria-labelledby="c-sesion"
          className="flex flex-col gap-4 rounded-[28px] border-2 border-[var(--ink)] bg-[var(--strand-fluency)] p-5 sm:p-6"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 id="c-sesion" className="font-display text-2xl font-extrabold tracking-tight">
                Sesión de hoy
              </h2>
              <p className="text-xs font-semibold text-[var(--ink)]/75">
                {pack.nativeName} · {projection.stage} · {projection.knownCount} conocidas ·{' '}
                {projection.learningCount} en curso
              </p>
            </div>
            <span className="inline-flex h-8 items-center rounded-full bg-[var(--ink)] px-3 text-xs font-bold text-white tabular-nums">
              {sessionPlan.totalMinutes} min
            </span>
          </div>

          <ol className="flex flex-col">
            {sessionPlan.blocks.map((block) => (
              <li
                key={block.id}
                className="grid grid-cols-[92px_minmax(0,1fr)_44px] items-center gap-2 border-t border-[var(--ink)]/20 py-2 text-sm"
              >
                <span className="font-bold">{block.titleEs}</span>
                <span className="truncate text-[var(--ink)]/85">{block.subtitleEs}</span>
                <span className="text-right font-medium tabular-nums">
                  {block.targetMinutes} min
                </span>
              </li>
            ))}
          </ol>

          <div className="flex gap-2.5 pt-1">
            <Link
              to="/session"
              search={{ mode: 'standard' }}
              className="flex h-14 flex-1 items-center justify-center gap-2 rounded-full bg-[var(--ink)] text-base font-bold text-white transition hover:opacity-90"
            >
              <Play className="h-4 w-4 fill-current" />
              Empezar
            </Link>
            <Link
              to="/session"
              search={{ mode: 'rescue_2min' }}
              aria-label="Sesión corta de rescate de 2 minutos"
              className="flex h-14 w-24 items-center justify-center rounded-full bg-[var(--surface)] text-sm font-bold text-[var(--ink)] transition hover:opacity-90"
            >
              2 min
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
            type="button"
            onClick={() => setExtModalOpen(true)}
            className="flex h-13 items-center justify-center gap-2 rounded-full border-2 border-[var(--ink)] bg-[var(--strand-study)] text-sm font-bold text-[var(--ink)] transition hover:opacity-90"
          >
            <Plus className="h-5 w-5" />
            Apuntar minutos fuera de la app
          </button>
        </div>
      </div>

      {/* External Input Modal */}
      {extModalOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 sm:items-center">
          <form
            onSubmit={(e) => void handleSaveExternal(e)}
            className="w-full max-w-md rounded-3xl border-2 border-[var(--ink)] bg-[var(--surface)] p-5 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-xl font-extrabold">Danés fuera de la app</h3>
              <button
                type="button"
                onClick={() => setExtModalOpen(false)}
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
                  type="number"
                  min={1}
                  max={240}
                  value={extMinutes}
                  onChange={(e) => setExtMinutes(Number(e.target.value))}
                  className="h-11 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-base font-semibold"
                />
              </label>

              <label className="flex flex-col gap-1 text-xs font-bold">
                Tipo de actividad
                <select
                  value={extModality}
                  onChange={(e) =>
                    setExtModality(e.target.value as 'listening' | 'reading' | 'speaking' | 'class')
                  }
                  className="h-11 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-sm font-semibold"
                >
                  <option value="listening">Escucha (pódcast, radio, DRTV) → Comprender</option>
                  <option value="reading">Lectura (DR Ligetil, calle) → Comprender</option>
                  <option value="speaking">Hablar con nativos / amigos → Producir</option>
                  <option value="class">Clase / estudio formal → Estudiar</option>
                </select>
              </label>

              <label className="flex flex-col gap-1 text-xs font-bold">
                Fuente (opcional)
                <input
                  type="text"
                  value={extSource}
                  onChange={(e) => setExtSource(e.target.value)}
                  className="h-11 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-sm"
                />
              </label>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setExtModalOpen(false)}
                className="h-11 rounded-full border border-[var(--border)] px-4 text-sm font-semibold"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="h-11 rounded-full bg-[var(--ink)] px-5 text-sm font-bold text-white"
              >
                Guardar
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
