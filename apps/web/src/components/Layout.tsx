import { Link, useRouterState } from '@tanstack/react-router';
import {
  AlertTriangle,
  Layers,
  BarChart3,
  BookOpen,
  Calendar,
  Cloud,
  CloudOff,
  GraduationCap,
  RefreshCw,
} from 'lucide-react';
import { useEffect, type ReactNode } from 'react';
import { applyDisplayPrefs, readDisplayPrefs } from '../state/displayPrefs.ts';
import { useLearner } from '../state/LearnerProvider.tsx';
import type { SyncState } from '../sync/syncEngine.ts';

const SYNC_LABEL: Record<SyncState, string> = {
  idle: 'Sin cambios pendientes',
  syncing: 'Sincronizando…',
  synced: 'Sincronizado',
  offline: 'Sin conexión',
  error: 'Error de sincronización',
  unauthorized: 'Sin autorización',
};

const NAV_ITEMS = [
  { to: '/', label: 'Hoy', icon: Calendar },
  { to: '/course', label: 'Curso', icon: GraduationCap },
  { to: '/review', label: 'Repaso', icon: Layers },
  { to: '/library', label: 'Biblioteca', icon: BookOpen },
  { to: '/progress', label: 'Progreso', icon: BarChart3 },
] as const;

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const { pack, syncStatus, pendingSyncCount, triggerSync, projection } = useLearner();

  useEffect(() => {
    applyDisplayPrefs(readDisplayPrefs());
  }, []);

  // Hide persistent nav inside distraction-free Session and Unit runners
  const hideChrome = pathname.startsWith('/session') || pathname === '/review/pending' ||
    (pathname.startsWith('/course/') && pathname !== '/course/vocabulary');
  if (hideChrome) {
    return (
      <div className="min-h-dvh bg-[var(--bg)] text-[var(--ink)]">
        <div className="mx-auto w-full max-w-2xl px-4 py-5 sm:px-6">{children}</div>
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-[var(--bg)] text-[var(--ink)] md:grid md:grid-cols-[240px_1fr]">
      {/* Desktop Left Sidebar */}
      <aside className="hidden md:flex md:flex-col md:justify-between md:border-r md:border-[var(--border)] md:bg-[var(--surface)] md:p-5">
        <div className="flex flex-col gap-6">
          <div className="flex items-center justify-between">
            <div>
              <p className="font-display text-2xl font-extrabold tracking-tight">Klang</p>
              <p className="text-xs font-medium text-[var(--muted)]">
                {pack.nativeName} · {projection.stage}
              </p>
            </div>
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl border-2 border-[var(--ink)] bg-[var(--strand-fluency)] text-sm font-extrabold">
              DA
            </span>
          </div>

          <nav className="flex flex-col gap-1.5" aria-label="Navegación principal">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active =
                item.to === '/'
                  ? pathname === '/'
                  : pathname.startsWith(item.to) ||
                    (item.to === '/library' && pathname.startsWith('/reader')) || (item.to === '/review' && pathname === '/ear');
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  className={`flex items-center gap-3 rounded-2xl px-3.5 py-2.5 text-sm font-semibold transition-colors ${
                    active
                      ? 'bg-[var(--warm)] text-[var(--ink)]'
                      : 'text-[var(--muted)] hover:bg-[var(--bg)] hover:text-[var(--ink)]'
                  }`}
                >
                  <Icon className="h-5 w-5" />
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>

        <button
          type="button"
          onClick={() => void triggerSync()}
          className="flex items-center justify-between gap-2 rounded-2xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5 text-xs font-semibold text-[var(--muted)] transition hover:border-[var(--ink)] hover:text-[var(--ink)]"
        >
          <span className="flex min-w-0 items-center gap-2">
            {syncStatus === 'offline' ? (
              <CloudOff className="h-4 w-4 flex-none text-[var(--strand-output)]" />
            ) : syncStatus === 'error' || syncStatus === 'unauthorized' ? (
              <AlertTriangle className="h-4 w-4 flex-none text-[var(--strand-output)]" />
            ) : syncStatus === 'syncing' ? (
              <RefreshCw className="h-4 w-4 flex-none animate-spin text-[var(--strand-input)]" />
            ) : (
              <Cloud className="h-4 w-4 flex-none text-[var(--strand-study)]" />
            )}
            <span className="truncate">{SYNC_LABEL[syncStatus]}</span>
          </span>
          {pendingSyncCount > 0 && (
            <span className="rounded-full bg-[var(--warm)] px-2 py-0.5 text-[11px] font-bold text-[var(--ink)]">
              {pendingSyncCount}
            </span>
          )}
        </button>
      </aside>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-4xl px-4 pb-24 pt-5 sm:px-6 md:px-10 md:py-8">
        {children}
      </main>

      {/* Mobile Bottom Navigation (Thumb-friendly iPhone PWA bar) */}
      <nav
        aria-label="Secciones"
        className="pb-safe fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-[var(--border)] bg-[var(--surface)]/95 px-1 pt-1.5 backdrop-blur md:hidden"
      >
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active =
            item.to === '/'
              ? pathname === '/'
              : pathname.startsWith(item.to) ||
                (item.to === '/library' && pathname.startsWith('/reader')) || (item.to === '/review' && pathname === '/ear');
          return (
            <Link
              key={item.to}
              to={item.to}
              className={`flex min-h-[46px] flex-col items-center justify-center gap-0.5 text-[10px] ${
                active ? 'font-bold text-[var(--ink)]' : 'font-medium text-[var(--muted)]'
              }`}
            >
              <span
                className={`flex h-7 w-11 items-center justify-center rounded-full ${
                  active ? 'bg-[var(--warm)]' : ''
                }`}
              >
                <Icon className="h-5 w-5" />
              </span>
              {item.label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
