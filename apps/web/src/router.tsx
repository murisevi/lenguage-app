import {
  createRootRoute,
  createRoute,
  createRouter,
  Link,
  Outlet,
} from '@tanstack/react-router';
import { AppShell } from './components/Layout.tsx';
import { CoursePage } from './pages/CoursePage.tsx';
import { EarPage } from './pages/EarPage.tsx';
import { ExamPage } from './pages/ExamPage.tsx';
import { LibraryPage } from './pages/LibraryPage.tsx';
import { MissionPage } from './pages/MissionPage.tsx';
import { OutingPage } from './pages/OutingPage.tsx';
import { PlacementPage } from './pages/PlacementPage.tsx';
import { WelcomePage } from './pages/WelcomePage.tsx';
import { ProgressPage } from './pages/ProgressPage.tsx';
import { ReaderPage } from './pages/ReaderPage.tsx';
import { PendingReviewPage, SessionPage } from './pages/SessionPage.tsx';
import { ReviewPage } from './pages/ReviewPage.tsx';
import { VocabularyPage } from './pages/VocabularyPage.tsx';
import { TodayPage } from './pages/TodayPage.tsx';
import { UnitPage } from './pages/UnitPage.tsx';
import { WritingPage } from './pages/WritingPage.tsx';

function NotFoundPage() {
  return (
    <section className="mx-auto my-10 flex max-w-md flex-col items-center gap-4 rounded-[28px] border-2 border-[var(--ink)] bg-[var(--surface)] p-6 text-center">
      <p className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">Error 404</p>
      <h1 className="font-display text-3xl font-extrabold tracking-tight">Página no encontrada</h1>
      <p className="text-sm text-[var(--muted)]">
        La dirección que has abierto no existe o ya no está disponible.
      </p>
      <Link
        to="/"
        className="inline-flex h-12 items-center justify-center rounded-full bg-[var(--ink)] px-6 text-sm font-bold text-white transition hover:opacity-90"
      >
        Volver a Hoy
      </Link>
    </section>
  );
}

const rootRoute = createRootRoute({
  component: () => (
    <AppShell>
      <Outlet />
    </AppShell>
  ),
  notFoundComponent: NotFoundPage,
});

const todayRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  component: TodayPage,
});

const courseRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/course',
  component: CoursePage,
});

const unitRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/course/$unitId',
  component: UnitPage,
});

const vocabularyRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/course/vocabulary',
  validateSearch: (search: Record<string, unknown>): { unit?: string } =>
    typeof search.unit === 'string' ? { unit: search.unit } : {},
  component: VocabularyPage,
});

const reviewRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/review',
  component: ReviewPage,
});

const pendingRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/review/pending',
  component: PendingReviewPage,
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

const missionRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/mission/$missionId',
  component: MissionPage,
});

const outingRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/outing',
  validateSearch: (search: Record<string, unknown>): { situation?: string } =>
    typeof search.situation === 'string' && search.situation ? { situation: search.situation } : {},
  component: OutingPage,
});

const examRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/exam',
  component: ExamPage,
});

const welcomeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/welcome',
  component: WelcomePage,
});

const placementRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/placement',
  component: PlacementPage,
});

const writeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/write',
  validateSearch: (search: Record<string, unknown>): { followUp?: string } =>
    typeof search.followUp === 'string' && search.followUp ? { followUp: search.followUp } : {},
  component: WritingPage,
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
  courseRoute,
  unitRoute,
  vocabularyRoute,
  reviewRoute,
  pendingRoute,
  libraryRoute,
  readerRoute,
  earRoute,
  missionRoute,
  outingRoute,
  examRoute,
  writeRoute,
  welcomeRoute,
  placementRoute,
  sessionRoute,
  progressRoute,
]);

export const router = createRouter({ routeTree });

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
