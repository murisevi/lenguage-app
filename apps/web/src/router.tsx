import {
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
} from '@tanstack/react-router';
import { AppShell } from './components/Layout.tsx';
import { EarPage } from './pages/EarPage.tsx';
import { LibraryPage } from './pages/LibraryPage.tsx';
import { ProgressPage } from './pages/ProgressPage.tsx';
import { ReaderPage } from './pages/ReaderPage.tsx';
import { SessionPage } from './pages/SessionPage.tsx';
import { TodayPage } from './pages/TodayPage.tsx';

const rootRoute = createRootRoute({
  component: () => (
    <AppShell>
      <Outlet />
    </AppShell>
  ),
});

const todayRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  component: TodayPage,
});

const libraryRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/library',
  component: LibraryPage,
});

const readerRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/reader/$contentId',
  component: ReaderPage,
});

const earRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/ear',
  component: EarPage,
});

const sessionRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/session',
  validateSearch: (search: Record<string, unknown>): { mode: 'standard' | 'rescue_2min' } => ({
    mode: search.mode === 'rescue_2min' ? 'rescue_2min' : 'standard',
  }),
  component: SessionPage,
});

const progressRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/progress',
  component: ProgressPage,
});

const routeTree = rootRoute.addChildren([
  todayRoute,
  libraryRoute,
  readerRoute,
  earRoute,
  sessionRoute,
  progressRoute,
]);

export const router = createRouter({ routeTree });

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
