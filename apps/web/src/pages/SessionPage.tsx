import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import {
  AlertCircle,
  Check,
  Cloud,
  CloudOff,
  Eye,
  Lightbulb,
  Mic,
  PauseCircle,
  Shuffle,
  RefreshCw,
  RotateCcw,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  findCourseUnitByDialogueId,
  isLearnerDefinedNodeId,
  learnerDefinedNodeId,
  explainDue,
  isLeech,
  maskClozeSentence,
  type AnswerCheckResult,
  type ClozeMaskResult,
  type ContentToken,
  type KnowledgeNode,
  type NodeId,
  type SrsCardState,
  type Strand,
} from '@lenguage/core';
import { buildPerceptionRound } from '../audio/minimalPairs.ts';
import { sentenceClip, stopPlayback, type AudioClip } from '../audio/playback.ts';
import { useAudioPlayback, useVoiceRecorder } from '../audio/speechEngine.ts';
import { NON_LEXICAL_PREFIX, NodeInspectorSheet } from '../components/NodeInspectorSheet.tsx';
import { PlaybackSpeedControl } from '../components/PlaybackSpeedControl.tsx';
import type { TutorContext } from '../components/TutorPanel.tsx';
import { WritingPractice } from '../components/WritingPractice.tsx';
import { learnerNode, useLearner } from '../state/LearnerProvider.tsx';
import type { SyncState } from '../sync/syncEngine.ts';

const SESSION_PROGRESS_KEY = 'klang:session-progress:v1';

interface SavedSessionProgress {
  dayKey: string;
  mode: 'standard' | 'rescue_2min';
  blockId: string;
  blockIndex: number;
  itemIndex: number;
  /** Blocks finished, not counting the skipped ones. */
  blocksDone: number;
  updatedAt: string;
}

function readSavedSessionProgress(): SavedSessionProgress | null {
  try {
    const raw = window.localStorage.getItem(SESSION_PROGRESS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedSessionProgress>;
    if (
      typeof parsed.dayKey !== 'string' ||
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
      blockIndex: Math.max(0, Math.floor(parsed.blockIndex)),
      itemIndex: Math.max(0, Math.floor(parsed.itemIndex)),
      blocksDone: typeof parsed.blocksDone === 'number' ? Math.max(0, Math.floor(parsed.blocksDone)) : 0,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

function writeSavedSessionProgress(progress: SavedSessionProgress): void {
  try {
    window.localStorage.setItem(SESSION_PROGRESS_KEY, JSON.stringify(progress));
  } catch {
    // Ignore private-browsing or quota errors.
  }
}

function clearSavedSessionProgress(): void {
  try {
    window.localStorage.removeItem(SESSION_PROGRESS_KEY);
  } catch {
    // Ignore storage errors.
  }
}

const STRAND_COLOR: Record<Strand, string> = {
  input: 'var(--strand-input)',
  study: 'var(--strand-study)',
  output: 'var(--strand-output)',
  fluency: 'var(--strand-fluency)',
};

const STRAND_LABEL: Record<Strand, string> = {
  input: 'Comprender',
  study: 'Estudiar',
  output: 'Producir',
  fluency: 'Fluidez',
};

const ATTACHED_CLOSING_PUNCT = /^[.,!?:;…)\]}»”"']+$/u;
const ATTACHED_OPENING_PUNCT = /^[(\[{«“"¿¡]+$/u;

const spacingCache = new WeakMap<readonly ContentToken[], boolean[]>();
function spacing(text: string, tokens: readonly ContentToken[]): boolean[] {
  const cached = spacingCache.get(tokens);
  if (cached) return cached;
  let cursor = 0;
  const result = tokens.map((token, index) => {
    if (index === 0) {
      const at = text.indexOf(token.surface, cursor);
      if (at >= 0) cursor = at + token.surface.length;
      return false;
    }
    const prev = tokens[index - 1]!;
    const at = text.indexOf(token.surface, cursor);
    if (at < 0) {
      if (token.isPunctuation && ATTACHED_CLOSING_PUNCT.test(token.surface)) return false;
      if (prev.isPunctuation && ATTACHED_OPENING_PUNCT.test(prev.surface)) return false;
      return !token.isPunctuation;
    }
    const spaced = at > 0 && /\s/.test(text[at - 1]!);
    cursor = at + token.surface.length;
    if (token.isPunctuation && ATTACHED_CLOSING_PUNCT.test(token.surface)) return false;
    return spaced;
  });
  spacingCache.set(tokens, result);
  return result;
}

const minutesFormatEs = new Intl.NumberFormat('es-ES', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 1,
});

function syncSummaryMeta(
  syncStatus: SyncState,
  pendingSyncCount: number,
  lastSyncError: string | null
): { label: string; detail?: string; icon: 'synced' | 'syncing' | 'offline' | 'error' } {
  if (syncStatus === 'syncing') {
    return { label: 'Sincronizando…', icon: 'syncing' };
  }
  if (syncStatus === 'offline') {
    return { label: 'Sin conexión · guardado en este dispositivo', icon: 'offline' };
  }
  if (syncStatus === 'error' || syncStatus === 'unauthorized') {
    return {
      label: 'Error de sincronización · guardado en este dispositivo',
      detail: lastSyncError ?? undefined,
      icon: 'error',
    };
  }
  if (syncStatus === 'synced' && pendingSyncCount === 0) {
    return { label: 'Sincronizado', icon: 'synced' };
  }
  if (pendingSyncCount > 0) {
    return { label: 'Guardado en este dispositivo · pendiente de sincronizar', icon: 'syncing' };
  }
  return { label: 'Sincronizado', icon: 'synced' };
}

interface SessionStats {
  reviewsDone: number;
  reviewsPassed: number;
  perceptionDone: number;
  perceptionCorrect: number;
  enrolledNodeIds: NodeId[];
  deferredEnrollCount: number;
  writingDone: boolean;
  inputCompletedTitle: string | null;
  fluencyCompletedTitle: string | null;
  blocksDone: number;
  minutesByStrand: Record<Strand, number>;
}

export function SessionPage() {
  const { historyLoaded } = useLearner();
  const { mode } = useSearch({ from: '/session' });
  // The plan is fixed when the session starts, so it must be built from the loaded history.
  if (!historyLoaded) {
    return <p role="status" className="py-10 text-center text-sm text-[var(--muted)]">Cargando tu historial…</p>;
  }
  return <SessionRunner key={mode} mode={mode} />;
}

export function PendingReviewPage() {
  const { historyLoaded } = useLearner();
  if (!historyLoaded) return <p role="status">Cargando tus tarjetas…</p>;
  return <SessionRunner mode="rescue_2min" pendingOnly />;
}

function SessionRunner({ mode, pendingOnly = false }: { mode: SavedSessionProgress['mode']; pendingOnly?: boolean }) {
  const navigate = useNavigate();
  const {
    pack,
    nodeMap,
    allContents,
    projection,
    preferences,
    remainingNewToday,
    sessionPlan,
    rescuePlan,
    syncStatus,
    pendingSyncCount,
    lastSyncError,
    appendEvent,
    enrollNodes,
    completeContentWithImplicitExposures,
    recordSessionCompleted,
    now,
  } = useLearner();

  // Freeze initial session plan so completing cards doesn't shift indices mid-session
  const [plan] = useState(() => pendingOnly
    ? { ...rescuePlan, blocks: rescuePlan.blocks.filter(block => block.kind === 'review') }
    : mode === 'rescue_2min' ? rescuePlan : sessionPlan);
  const returnTo = pendingOnly ? '/review' : '/';
  const returnLabel = pendingOnly ? 'Volver a Repaso' : 'Volver a Hoy';

  // Restore saved same-day progress for this mode if available (QA-28)
  const [initialResume] = useState(() => {
    const saved = pendingOnly ? null : readSavedSessionProgress();
    if (!saved || saved.dayKey !== projection.todayKey || saved.mode !== mode) {
      return { blockIdx: 0, itemIndex: 0, blocksDone: 0 };
    }
    const matchedIdx = plan.blocks.findIndex((b) => b.id === saved.blockId);
    if (matchedIdx < 0) return { blockIdx: 0, itemIndex: 0, blocksDone: 0 };
    return { blockIdx: matchedIdx, itemIndex: saved.itemIndex, blocksDone: Math.min(saved.blocksDone, matchedIdx) };
  });

  const initialBlock = plan.blocks[initialResume.blockIdx];

  const [blockIdx, setBlockIdx] = useState(initialResume.blockIdx);
  const blockIdxRef = useRef(blockIdx);
  blockIdxRef.current = blockIdx;

  const [done, setDone] = useState(plan.blocks.length === 0);
  const [exitConfirmOpen, setExitConfirmOpen] = useState(false);

  // Per-block progress stats for honest end summary (QA-32)
  const sessionStartRef = useRef(Date.now());
  const [stats, setStats] = useState<SessionStats>(() => ({
    reviewsDone: 0,
    reviewsPassed: 0,
    perceptionDone: 0,
    perceptionCorrect: 0,
    enrolledNodeIds: [],
    deferredEnrollCount: 0,
    writingDone: false,
    inputCompletedTitle: null,
    fluencyCompletedTitle: null,
    blocksDone: initialResume.blocksDone,
    minutesByStrand: { input: 0, study: 0, output: 0, fluency: 0 },
  }));
  const statsRef = useRef(stats);
  statsRef.current = stats;
  const [capNotice, setCapNotice] = useState<string | null>(null);

  // Double-tap / idempotency guards (QA-04 & QA-20)
  const submittingRef = useRef(false);
  const [submitting, setSubmitting] = useState(false);
  const lastAdvancedBlockIdRef = useRef<string | null>(null);
  const lastSubmittedCardKeyRef = useRef<string | null>(null);
  const completionRecordedRef = useRef(false);

  // Perception sub-state
  const [percStep, setPercStep] = useState(() =>
    initialBlock?.kind === 'perception' ? initialResume.itemIndex : 0
  );
  const [percSide, setPercSide] = useState<'A' | 'B'>(() => (Math.random() < 0.5 ? 'A' : 'B'));
  const [percResult, setPercResult] = useState<{ chosen: 'A' | 'B'; correct: boolean } | null>(null);
  const [heardPairAt, setHeardPairAt] = useState<number | null>(null);
  const [stepStartMs, setStepStartMs] = useState(Date.now());

  // Review sub-state (Active Recall — NO multiple choice!)
  const [cardIdx, setCardIdx] = useState(() =>
    initialBlock?.kind === 'review' ? initialResume.itemIndex : 0
  );
  const [revealed, setRevealed] = useState(false);
  const [replays, setReplays] = useState(0);
  const [typedCloze, setTypedCloze] = useState('');
  const [hinted, setHinted] = useState(false);
  const [exampleIdx, setExampleIdx] = useState(0);
  const [clozeCheck, setClozeCheck] = useState<AnswerCheckResult | null>(null);

  // Comprehend (input) interactive sub-state (QA-30)
  const [revealedInputTransIds, setRevealedInputTransIds] = useState<Set<string>>(new Set());
  const [listenedInputIds, setListenedInputIds] = useState<Set<string>>(new Set());
  const [lookedUpInInput, setLookedUpInInput] = useState<Set<NodeId>>(new Set());
  const [inspectedNode, setInspectedNode] = useState<KnowledgeNode | null>(null);
  const [inspectedMwes, setInspectedMwes] = useState<KnowledgeNode[]>([]);
  const [inspectedSentenceId, setInspectedSentenceId] = useState<string | undefined>();
  const [tutorContext, setTutorContext] = useState<TutorContext | undefined>();

  // Production writing sub-state
  const [prodSubmitted, setProdSubmitted] = useState(false);

  // Fluency sub-state
  const [fluencyListened, setFluencyListened] = useState(false);

  // Audio & voice recorder
  const recorder = useVoiceRecorder();
  const audio = useAudioPlayback();

  const currentBlock = plan.blocks[blockIdx];

  // Trials for the current perception block
  const perceptionItems = useMemo(() => {
    if (currentBlock?.kind !== 'perception') return [];
    const contrasts = (currentBlock.contrastIds ?? []).flatMap(
      (id) => pack.contrasts.find((candidate) => candidate.id === id) ?? []
    );
    return buildPerceptionRound(contrasts, Math.max(6, currentBlock.targetMinutes * 3));
  }, [currentBlock, pack.contrasts]);

  // Clamp resumed item index safely if saved itemIndex exceeds current items
  useEffect(() => {
    if (currentBlock?.kind === 'perception' && perceptionItems.length > 0 && percStep >= perceptionItems.length) {
      setPercStep(0);
    }
  }, [currentBlock?.kind, perceptionItems.length, percStep]);

  const reviewCards: SrsCardState[] = useMemo(() => {
    if (currentBlock?.kind !== 'review') return [];
    return (currentBlock.dueCards ?? []).filter((due) => nodeMap.has(due.nodeId));
  }, [currentBlock, nodeMap]);

  useEffect(() => {
    if (currentBlock?.kind === 'review' && reviewCards.length > 0 && cardIdx >= reviewCards.length) {
      setCardIdx(0);
    }
  }, [currentBlock?.kind, reviewCards.length, cardIdx]);

  // Persist active session progress to localStorage (QA-28)
  useEffect(() => {
    if (pendingOnly) return;
    if (done || !currentBlock) {
      clearSavedSessionProgress();
      return;
    }
    const itemIndex =
      currentBlock.kind === 'perception'
        ? percStep
        : currentBlock.kind === 'review'
          ? cardIdx
          : 0;
    writeSavedSessionProgress({
      dayKey: projection.todayKey,
      mode,
      blockId: currentBlock.id,
      blockIndex: blockIdx,
      itemIndex,
      blocksDone: stats.blocksDone,
      updatedAt: new Date().toISOString(),
    });
  }, [blockIdx, cardIdx, currentBlock, done, mode, pendingOnly, percStep, projection.todayKey, stats.blocksDone]);

  // Record session completion exactly once when done (QA-20)
  useEffect(() => {
    if (!done || completionRecordedRef.current || (pendingOnly && !plan.blocks.length)) return;
    completionRecordedRef.current = true;
    if (!pendingOnly) clearSavedSessionProgress();
    // Every block skipped: there is no session to record.
    if (statsRef.current.blocksDone === 0) return;
    const durationMs = Math.max(1000, Date.now() - sessionStartRef.current);
    void recordSessionCompleted({
      mode,
      durationMs,
      plannedMinutes: plan.totalMinutes,
      blocksDone: statsRef.current.blocksDone,
      blocksPlanned: plan.blocks.length,
    });
  }, [done, mode, pendingOnly, plan.blocks.length, plan.totalMinutes, recordSessionCompleted]);

  // Escape closes exit confirmation modal
  useEffect(() => {
    if (!exitConfirmOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setExitConfirmOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [exitConfirmOpen]);

  const addStrandMinutes = useCallback((strand: Strand, minutes: number) => {
    if (minutes <= 0) return;
    setStats((prev) => ({
      ...prev,
      minutesByStrand: {
        ...prev.minutesByStrand,
        [strand]: prev.minutesByStrand[strand] + minutes,
      },
    }));
  }, []);

  // Helper to find a real sentence containing a node (for contextual audio-first SRS & QA-05 cloze)
  const findContextForNode = (
    node: KnowledgeNode,
    exampleIndex = 0
  ): {
    sentence: string;
    clip: AudioClip;
    translationEs: string;
    targetSurface: string;
    cloze: ClozeMaskResult;
    exampleCount: number;
  } => {
    const hits: { s: (typeof allContents)[number]['sentences'][number]; hit: ContentToken }[] = [];
    const seenTexts = new Set<string>();
    for (const c of allContents) {
      for (const s of c.sentences) {
        const hit = s.tokens.find(
          (t) => t.nodeId === node.id || t.mweIds?.includes(node.id)
        );
        if (hit && !seenTexts.has(s.text)) {
          seenTexts.add(s.text);
          hits.push({ s, hit });
        }
      }
    }
    const chosen = hits.length > 0 ? hits[exampleIndex % hits.length] : undefined;
    if (chosen) {
      const { s, hit } = chosen;
      const cloze = maskClozeSentence(s, node);
      return {
        sentence: s.text,
        clip: sentenceClip(s, pack.bcp47SpeechTag),
        translationEs: s.translationEs,
        targetSurface: cloze.expectedAnswer || (node.kind === 'mwe' ? node.display : hit.surface),
        cloze,
        exampleCount: hits.length,
      };
    }
    const text = node.surfaceForms?.[0] ?? node.display;
    const example = node.audioUrl ? undefined : node.exampleSentence;
    const sentenceText = example ?? text;
    const cloze = maskClozeSentence(
      { text: sentenceText, tokens: pack.tokenizeSentence(sentenceText) },
      node
    );
    return {
      sentence: sentenceText,
      clip: node.audioUrl
        ? { url: node.audioUrl }
        : { text: sentenceText, langTag: pack.bcp47SpeechTag },
      translationEs: example ? node.exampleTranslationEs ?? node.glossEs : node.glossEs,
      targetSurface: cloze.expectedAnswer || text,
      cloze,
      exampleCount: 1,
    };
  };

  // A block only counts when the learner did something in it; otherwise its button skips it.
  const inputWorked = listenedInputIds.size > 0 || lookedUpInInput.size > 0 || revealedInputTransIds.size > 0;
  const fluencyWorked = fluencyListened || Boolean(recorder.recordedUrl);

  // Idempotent block advancement guarded by expectedBlockId (QA-04)
  const advanceBlock = useCallback(
    (expectedBlockId: string, countedAsDone = true) => {
      const active = plan.blocks[blockIdxRef.current];
      if (!active || active.id !== expectedBlockId) return;
      if (lastAdvancedBlockIdRef.current === expectedBlockId) return;
      lastAdvancedBlockIdRef.current = expectedBlockId;

      if (countedAsDone) {
        setStats((prev) => ({ ...prev, blocksDone: prev.blocksDone + 1 }));
      }

      audio.stop();
      recorder.clearRecording();
      setPercStep(0);
      setPercResult(null);
      setHeardPairAt(null);
      setCardIdx(0);
      setRevealed(false);
      setReplays(0);
      setTypedCloze('');
      setHinted(false);
      setExampleIdx(0);
      setClozeCheck(null);
      setProdSubmitted(false);
      setFluencyListened(false);
      setRevealedInputTransIds(new Set());
      setListenedInputIds(new Set());
      setLookedUpInInput(new Set());
      setInspectedNode(null);
      setInspectedMwes([]);
      setInspectedSentenceId(undefined);
      setTutorContext(undefined);
      setStepStartMs(Date.now());

      if (blockIdxRef.current + 1 >= plan.blocks.length) {
        setDone(true);
      } else {
        setBlockIdx((i) => i + 1);
      }
    },
    [audio, plan.blocks, recorder]
  );

  // ============================================================================
  // Render Completion Summary (QA-32)
  // ============================================================================
  if (done || !currentBlock) {
    if (pendingOnly && !plan.blocks.length) {
      return <section className="grid gap-4 py-6">
        <h1 className="font-display text-3xl font-bold">Estás al día</h1>
        <p>Ya has repasado las tarjetas pendientes.</p>
        <Link to="/review" className="font-bold underline">Volver a Repaso</Link>
      </section>;
    }
    const elapsedMin = Math.max(1, Math.round((Date.now() - sessionStartRef.current) / 60_000));
    const syncInfo = syncSummaryMeta(syncStatus, pendingSyncCount, lastSyncError);
    const enrolledNodes = Array.from(new Set(stats.enrolledNodeIds))
      .map((id) => nodeMap.get(id))
      .filter((n): n is KnowledgeNode => Boolean(n));
    const creditedStrands = (['input', 'study', 'output', 'fluency'] as const).filter(
      (strand) => stats.minutesByStrand[strand] > 0
    );
    const hasMetrics =
      stats.reviewsDone > 0 ||
      stats.perceptionDone > 0 ||
      Boolean(stats.inputCompletedTitle) ||
      stats.writingDone ||
      Boolean(stats.fluencyCompletedTitle);

    return (
      <div className="flex flex-col gap-5 py-4">
        <div className="flex items-center gap-3">
          <Link
            to={returnTo}
            aria-label={returnLabel}
            className="flex h-11 w-11 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)]"
          >
            <X className="h-5 w-5" />
          </Link>
          <div className="flex flex-1 gap-1.5">
            {plan.blocks.map((b) => (
              <div
                key={b.id}
                className="h-2 rounded-full"
                style={{ flex: b.targetMinutes, background: STRAND_COLOR[b.strand] }}
              />
            ))}
          </div>
        </div>

        <h1 className="font-display text-4xl font-extrabold tracking-tight">{stats.blocksDone === 0 ? 'Sesión sin hacer' : pendingOnly ? 'Ronda completada' : 'Hecho por hoy'}</h1>

        <section className="flex flex-col gap-4 rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="text-4xl font-bold tabular-nums">{elapsedMin} min</p>
              <p className="mt-0.5 text-xs text-[var(--muted)]">
                {stats.blocksDone} de {plan.blocks.length}{' '}
                {plan.blocks.length === 1 ? 'bloque completado' : 'bloques completados'}
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--bg)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)]">
              {syncInfo.icon === 'synced' && <Cloud className="h-3.5 w-3.5 text-[var(--strand-study)]" />}
              {syncInfo.icon === 'syncing' && <RefreshCw className="h-3.5 w-3.5 animate-spin text-[var(--strand-input)]" />}
              {syncInfo.icon === 'offline' && <CloudOff className="h-3.5 w-3.5 text-[var(--strand-output)]" />}
              {syncInfo.icon === 'error' && <AlertCircle className="h-3.5 w-3.5 text-[var(--strand-output)]" />}
              {syncInfo.label}
            </span>
          </div>
          {syncInfo.detail && (
            <p className="text-xs text-[var(--strand-output)]">{syncInfo.detail}</p>
          )}

          {hasMetrics && (
            <dl className="grid grid-cols-1 gap-3 border-t border-[var(--border)] pt-4 text-sm sm:grid-cols-2">
              {stats.perceptionDone > 0 && (
                <div>
                  <dt className="text-xs text-[var(--muted)]">Oído · pares mínimos</dt>
                  <dd className="font-bold tabular-nums">
                    {stats.perceptionCorrect}/{stats.perceptionDone} aciertos
                  </dd>
                </div>
              )}
              {stats.reviewsDone > 0 && (
                <div>
                  <dt className="text-xs text-[var(--muted)]">Repaso activo</dt>
                  <dd className="font-bold tabular-nums">
                    {stats.reviewsPassed}/{stats.reviewsDone} aciertos
                  </dd>
                </div>
              )}
              {stats.inputCompletedTitle && (
                <div>
                  <dt className="text-xs text-[var(--muted)]">Comprender</dt>
                  <dd lang={pack.id} className="font-bold">
                    {stats.inputCompletedTitle}
                  </dd>
                </div>
              )}
              {stats.writingDone && (
                <div>
                  <dt className="text-xs text-[var(--muted)]">Producir</dt>
                  <dd className="font-bold">Respuesta escrita enviada</dd>
                </div>
              )}
              {stats.fluencyCompletedTitle && (
                <div>
                  <dt className="text-xs text-[var(--muted)]">Fluidez · shadowing</dt>
                  <dd lang={pack.id} className="font-bold">
                    {stats.fluencyCompletedTitle}
                  </dd>
                </div>
              )}
            </dl>
          )}

          {enrolledNodes.length > 0 && (
            <div className="border-t border-[var(--border)] pt-4">
              <p className="text-xs font-semibold text-[var(--muted)]">
                Añadidas al repaso ({enrolledNodes.length})
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {enrolledNodes.map((n) => (
                  <span
                    key={n.id}
                    className="rounded-full bg-[var(--warm)] px-2.5 py-1 text-xs font-semibold"
                  >
                    <span lang={pack.id} className="font-bold">{n.display}</span> · {n.glossEs}
                  </span>
                ))}
              </div>
            </div>
          )}

          {stats.deferredEnrollCount > 0 && (
            <p className="rounded-2xl bg-[var(--bg)] px-3.5 py-2.5 text-xs text-[var(--muted)]">
              {stats.deferredEnrollCount === 1
                ? `1 palabra nueva quedó para mañana para respetar tu límite diario (${preferences.maxNewPerDay}/día).`
                : `${stats.deferredEnrollCount} palabras nuevas quedaron para mañana para respetar tu límite diario (${preferences.maxNewPerDay}/día).`}
            </p>
          )}

          {creditedStrands.length > 0 && (
            <div className="border-t border-[var(--border)] pt-4">
              <p className="text-xs font-semibold text-[var(--muted)]">Minutos acreditados hoy</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {creditedStrands.map((strand) => (
                  <span
                    key={strand}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--bg)] px-3 py-1 text-xs font-semibold tabular-nums"
                  >
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ background: STRAND_COLOR[strand] }}
                    />
                    {STRAND_LABEL[strand]}: {minutesFormatEs.format(Math.max(0.1, stats.minutesByStrand[strand]))} min
                  </span>
                ))}
              </div>
            </div>
          )}
        </section>

        <Link
          to={returnTo}
          className="flex h-14 items-center justify-center rounded-full bg-[var(--ink)] text-base font-bold text-white"
        >
          {returnLabel}
        </Link>
      </div>
    );
  }

  // ============================================================================
  // Render Active Block
  // ============================================================================
  const blockContent = currentBlock.contentId
    ? allContents.find((c) => c.id === currentBlock.contentId)
    : undefined;

  // QA-50: Accurate fractional progress within the active block
  let activeBlockFraction = 0;
  if (currentBlock.kind === 'perception') {
    activeBlockFraction =
      perceptionItems.length > 0
        ? (percStep + (percResult ? 1 : 0)) / perceptionItems.length
        : 0;
  } else if (currentBlock.kind === 'review') {
    activeBlockFraction =
      reviewCards.length > 0
        ? (cardIdx + (revealed || clozeCheck ? 0.5 : 0)) / reviewCards.length
        : 0;
  } else if (currentBlock.kind === 'input') {
    const totalSentences = blockContent?.sentences.length ?? 0;
    activeBlockFraction =
      totalSentences > 0 ? Math.min(0.95, listenedInputIds.size / totalSentences) : 0;
  } else if (currentBlock.kind === 'production') {
    activeBlockFraction = prodSubmitted ? 1 : 0;
  } else if (currentBlock.kind === 'fluency') {
    activeBlockFraction = fluencyListened ? 0.65 : 0;
  }
  const activeBlockPct = Math.min(100, Math.max(0, Math.round(activeBlockFraction * 100)));

  const hasProgress =
    blockIdx > 0 ||
    percStep > 0 ||
    Boolean(percResult) ||
    cardIdx > 0 ||
    prodSubmitted ||
    listenedInputIds.size > 0 ||
    lookedUpInInput.size > 0 ||
    fluencyListened ||
    stats.reviewsDone > 0 ||
    stats.perceptionDone > 0;

  const handleExitClick = () => {
    if (pendingOnly) {
      stopPlayback();
      void navigate({ to: '/review' });
      return;
    }
    if (!hasProgress) {
      stopPlayback();
      clearSavedSessionProgress();
      void navigate({ to: '/' });
      return;
    }
    setExitConfirmOpen(true);
  };

  const handleInputTokenClick = (token: ContentToken, sentenceId: string) => {
    if (!blockContent) return;
    const sentence = blockContent.sentences.find((entry) => entry.id === sentenceId);
    const mweNodes = (token.mweIds ?? [])
      .map((id) => nodeMap.get(id))
      .filter((n): n is KnowledgeNode => Boolean(n));

    const properNameNote = pack.properNames?.[token.surface];
    const isName =
      Boolean(properNameNote) || (!token.nodeId && /^\p{Lu}/u.test(token.surface));

    if (token.isNonLexical || isName) {
      const isNumber = /\p{N}/u.test(token.surface) && !properNameNote;
      setInspectedNode({
        id: `${NON_LEXICAL_PREFIX}${token.surface}`,
        languageId: pack.id,
        kind: 'lemma',
        canonicalKey: token.surface,
        display: token.surface,
        glossEs: properNameNote
          ? `Nombre propio · ${properNameNote}`
          : isNumber
            ? 'Cifra'
            : 'Nombre propio',
        partOfSpeech: 'no cuenta en la cobertura',
      });
      if (token.mweIds?.length) {
        setLookedUpInInput((prev) => new Set([...prev, ...(token.mweIds ?? [])]));
      }
    } else {
      const nodeId = token.nodeId ?? learnerDefinedNodeId(pack.id, token.surface);
      const existingNode = nodeMap.get(nodeId);
      const node =
        existingNode ??
        {
          ...learnerNode(pack, nodeId, token.surface.toLowerCase(), sentence?.text),
          partOfSpeech:
            blockContent.sourceType === 'seed_dialogue'
              ? 'fuera del glosario inicial'
              : 'palabra de un texto importado',
        };
      setInspectedNode(node);
      setLookedUpInInput((prev) => new Set([...prev, node.id, ...(token.mweIds ?? [])]));
      void appendEvent({
        kind: 'node_lookup',
        payload: { nodeId: node.id, contentId: blockContent.id, sentenceId, addedToSrs: false },
      });
    }

    setInspectedMwes(mweNodes);
    setInspectedSentenceId(sentenceId);
    setTutorContext(
      sentence
        ? {
            sentence: sentence.text,
            translationEs: sentence.translationEs || undefined,
            focus: token.surface,
            focusNodeId: token.nodeId,
          }
        : undefined
    );
  };

  return (
    <div className="flex min-h-[calc(100dvh-40px)] flex-col gap-5">
      {/* Top Distraction-Free Segmented Progress Bar */}
      <div className="flex items-center gap-3">
        <button
          type="button"
          aria-label="Salir de la sesión"
          onClick={handleExitClick}
          className="flex h-11 w-11 flex-none items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)]"
        >
          <X className="h-5 w-5" />
        </button>
        <div
          className="flex flex-1 gap-1.5"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(((blockIdx + activeBlockFraction) / Math.max(1, plan.blocks.length)) * 100)}
          aria-label={`Bloque ${blockIdx + 1} de ${plan.blocks.length}`}
        >
          {plan.blocks.map((b, i) => (
            <div
              key={b.id}
              className="h-2 overflow-hidden rounded-full bg-[var(--border)]"
              style={{ flex: b.targetMinutes }}
            >
              <div
                className="h-full transition-all duration-300"
                style={{
                  width: i < blockIdx ? '100%' : i === blockIdx ? `${activeBlockPct}%` : '0%',
                  background: STRAND_COLOR[b.strand],
                }}
              />
            </div>
          ))}
        </div>
      </div>

      {/* Exit confirmation modal (QA-28) */}
      {exitConfirmOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => setExitConfirmOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="exit-session-title"
            onClick={(event) => event.stopPropagation()}
            className="w-full max-w-sm rounded-3xl border-2 border-[var(--ink)] bg-[var(--surface)] p-5 shadow-2xl"
          >
            <h2 id="exit-session-title" className="font-display text-xl font-extrabold">
              ¿Salir de la sesión?
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-[var(--muted)]">
              Todo lo que ya completaste queda guardado. Si guardas tu punto actual, podrás retomarlo hoy desde Hoy.
            </p>
            <div className="mt-4 flex flex-col gap-2">
              <button
                type="button"
                onClick={() => setExitConfirmOpen(false)}
                className="h-11 rounded-full bg-[var(--ink)] px-4 text-sm font-bold text-white"
              >
                Seguir en la sesión
              </button>
              <button
                type="button"
                onClick={() => {
                  stopPlayback();
                  setExitConfirmOpen(false);
                  void navigate({ to: '/' });
                }}
                className="h-11 rounded-full border-2 border-[var(--ink)] bg-[var(--strand-fluency)] px-4 text-sm font-bold text-[var(--ink)]"
              >
                Guardar y salir
              </button>
              <button
                type="button"
                onClick={() => {
                  stopPlayback();
                  clearSavedSessionProgress();
                  setExitConfirmOpen(false);
                  void navigate({ to: '/' });
                }}
                className="h-11 rounded-full border border-[var(--border)] bg-[var(--bg)] px-4 text-sm font-bold text-[var(--muted)] hover:text-[var(--ink)]"
              >
                Salir sin guardar
              </button>
            </div>
          </div>
        </div>
      )}

      {currentBlock.kind !== 'production' && <PlaybackSpeedControl />}
      {audio.error && <p role="status" className="text-xs text-[var(--strand-output)]">{audio.error}</p>}
      {capNotice && (
        <div
          role="status"
          className="flex items-center justify-between gap-2 rounded-2xl bg-[var(--warm)] px-4 py-2.5 text-xs font-semibold text-[var(--ink)]"
        >
          <span>{capNotice}</span>
          <button
            type="button"
            aria-label="Cerrar aviso"
            onClick={() => setCapNotice(null)}
            className="flex h-7 w-7 flex-none items-center justify-center rounded-full bg-[var(--surface)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* BLOCK 1: PERCEPTION */}
      {currentBlock.kind === 'perception' &&
        (perceptionItems[percStep] ? (
          (() => {
            const currentTrial = perceptionItems[percStep]!;
            const { contrast, pair, speaker } = currentTrial;
            const expectedWord = percSide === 'A' ? pair.wordA : pair.wordB;
            return (
              <div className="flex flex-1 flex-col">
                <p className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
                  Oído · par mínimo ({percStep + 1}/{perceptionItems.length})
                </p>
                <Link to="/ear" className="self-start text-xs font-bold underline">Abrir el laboratorio de Oído</Link>
                <h1 className="font-display mt-1 text-3xl font-extrabold tracking-tight">
                  ¿Qué palabra oyes?
                </h1>

                {!percResult && (
                  <details className="mt-2 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-xs">
                    <summary className="cursor-pointer font-bold text-[var(--ink)]">
                      {contrast.title} · escuchar ejemplo antes de probar
                    </summary>
                    <p className="mt-1.5 leading-relaxed text-[var(--muted)]">
                      {contrast.descriptionEs}
                    </p>
                    <p className="mt-1 leading-relaxed text-[var(--ink)]/85">
                      {contrast.articulationTipEs}
                    </p>
                    <div className="mt-2.5 grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => audio.play([{ url: speaker.urls.A }])}
                        className="inline-flex h-9 items-center justify-center gap-1.5 rounded-full border border-[var(--ink)]/40 bg-[var(--bg)] px-2.5 text-xs font-bold"
                      >
                        <Volume2 className="h-3.5 w-3.5 flex-none" />
                        <span lang={pack.id}>{pair.wordA.text}</span> ({pair.wordA.glossEs})
                      </button>
                      <button
                        type="button"
                        onClick={() => audio.play([{ url: speaker.urls.B }])}
                        className="inline-flex h-9 items-center justify-center gap-1.5 rounded-full border border-[var(--ink)]/40 bg-[var(--bg)] px-2.5 text-xs font-bold"
                      >
                        <Volume2 className="h-3.5 w-3.5 flex-none" />
                        <span lang={pack.id}>{pair.wordB.text}</span> ({pair.wordB.glossEs})
                      </button>
                    </div>
                  </details>
                )}

                <div className="my-7 flex flex-col items-center gap-2">
                  <button
                    type="button"
                    aria-label="Escuchar palabra"
                    onClick={() => {
                      setHeardPairAt(null);
                      audio.play([{ url: speaker.urls[percSide] }], {
                        onEnd: () => setHeardPairAt(Date.now()),
                      });
                    }}
                    className="flex h-32 w-32 items-center justify-center rounded-full border-2 border-[var(--ink)] bg-[var(--strand-fluency)] text-[var(--ink)] transition active:scale-95"
                  >
                    <Volume2 className="h-12 w-12" />
                  </button>
                  <p className="text-xs text-[var(--muted)]">Toca para escuchar</p>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  {(['A', 'B'] as const).map((side) => {
                    const word = side === 'A' ? pair.wordA : pair.wordB;
                    const isTarget = side === percSide;
                    const isChosen = percResult?.chosen === side;

                    let cls = 'border-2 border-[var(--ink)] bg-[var(--surface)]';
                    if (percResult) {
                      if (isTarget) cls = 'border-2 border-[var(--ink)] bg-[var(--strand-study)] text-[var(--ink)]';
                      else if (isChosen) cls = 'border-2 border-[var(--ink)] bg-[var(--strand-output)] text-white';
                      else cls = 'border border-[var(--border)] bg-[var(--bg)] opacity-60';
                    }

                    return (
                      <button
                        key={side}
                        type="button"
                        disabled={Boolean(percResult) || heardPairAt === null || submitting}
                        onClick={async () => {
                          if (heardPairAt === null || percResult || submittingRef.current) return;
                          submittingRef.current = true;
                          setSubmitting(true);
                          try {
                            const correct = side === percSide;
                            const latencyMs = Math.max(0, Date.now() - heardPairAt);
                            setPercResult({ chosen: side, correct });
                            setStats((s) => ({
                              ...s,
                              perceptionDone: s.perceptionDone + 1,
                              perceptionCorrect: s.perceptionCorrect + (correct ? 1 : 0),
                            }));
                            addStrandMinutes('study', Math.min(Math.max(latencyMs / 60_000, 0.1), 1.0));
                            await appendEvent({
                              kind: 'perception_trial',
                              payload: {
                                contrastId: contrast.id,
                                pairId: pair.id,
                                speakerId: speaker.id,
                                correct,
                                latencyMs,
                              },
                            });
                          } finally {
                            submittingRef.current = false;
                            setSubmitting(false);
                          }
                        }}
                        className={`flex h-32 flex-col items-center justify-center gap-1 rounded-3xl p-3 transition disabled:cursor-default ${cls}`}
                      >
                        <span lang={pack.id} className="font-display text-3xl font-extrabold">
                          {word.text}
                        </span>
                        <span className="text-xs opacity-80">{word.glossEs}</span>
                      </button>
                    );
                  })}
                </div>

                <p className="mt-4 text-center text-xs text-[var(--muted)]">
                  Contraste: {contrast.title}
                </p>

                {audio.error && heardPairAt === null && (
                  <button
                    type="button"
                    onClick={() => advanceBlock(currentBlock.id, false)}
                    className="mx-auto mt-3 text-xs font-bold underline"
                  >
                    Saltar este bloque
                  </button>
                )}

                {/* QA-31: Explicit text feedback + replay both words for comparison */}
                {percResult && (
                  <div className="mt-auto flex flex-col gap-3 pt-5" role="status" aria-live="polite">
                    <div
                      className={`flex items-center gap-2 rounded-2xl border px-4 py-2.5 text-sm font-bold ${
                        percResult.correct
                          ? 'border-[var(--strand-study)] bg-[var(--strand-study)]/20 text-[var(--ink)]'
                          : 'border-[var(--strand-output)] bg-[var(--strand-output)]/15 text-[var(--ink)]'
                      }`}
                    >
                      {percResult.correct ? (
                        <>
                          <Check className="h-4 w-4 flex-none" />
                          <span>
                            Correcto · Era «<span lang={pack.id}>{expectedWord.text}</span>»
                          </span>
                        </>
                      ) : (
                        <>
                          <AlertCircle className="h-4 w-4 flex-none text-[var(--strand-output)]" />
                          <span>
                            Era «<span lang={pack.id}>{expectedWord.text}</span>» ({expectedWord.glossEs})
                          </span>
                        </>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => audio.play([{ url: speaker.urls.A }])}
                        className="inline-flex h-11 items-center justify-center gap-1.5 rounded-full border border-[var(--ink)] bg-[var(--surface)] px-3 text-xs font-bold"
                      >
                        <Volume2 className="h-4 w-4 flex-none" />
                        Escuchar «<span lang={pack.id}>{pair.wordA.text}</span>»
                      </button>
                      <button
                        type="button"
                        onClick={() => audio.play([{ url: speaker.urls.B }])}
                        className="inline-flex h-11 items-center justify-center gap-1.5 rounded-full border border-[var(--ink)] bg-[var(--surface)] px-3 text-xs font-bold"
                      >
                        <Volume2 className="h-4 w-4 flex-none" />
                        Escuchar «<span lang={pack.id}>{pair.wordB.text}</span>»
                      </button>
                    </div>

                    <p className="rounded-2xl bg-[var(--warm)] px-4 py-2.5 text-xs leading-relaxed">
                      {contrast.articulationTipEs}
                    </p>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => {
                        audio.stop();
                        setPercResult(null);
                        setHeardPairAt(null);
                        if (percStep + 1 < perceptionItems.length) {
                          setPercSide(Math.random() < 0.5 ? 'A' : 'B');
                          setPercStep((p) => p + 1);
                        } else {
                          advanceBlock(currentBlock.id, true);
                        }
                      }}
                      className="flex h-14 w-full items-center justify-center rounded-full bg-[var(--ink)] text-base font-bold text-white disabled:opacity-50"
                    >
                      Continuar
                    </button>
                  </div>
                )}
              </div>
            );
          })()
        ) : (
          /* QA-13: Empty perception block fallback */
          <div className="flex flex-1 flex-col items-center justify-center gap-4 text-center">
            <p className="text-sm text-[var(--muted)]">
              No hay pares mínimos grabados disponibles para este bloque ahora mismo.
            </p>
            <button
              type="button"
              onClick={() => advanceBlock(currentBlock.id, false)}
              className="h-12 rounded-full bg-[var(--ink)] px-6 text-sm font-bold text-white"
            >
              Saltar bloque
            </button>
          </div>
        ))}

      {/* BLOCK 2: ACTIVE RECALL SRS REVIEW */}
      {currentBlock.kind === 'review' &&
        (() => {
          const card = reviewCards[cardIdx];
          const node = card ? nodeMap.get(card.nodeId) : undefined;
          if (!card || !node) {
            return (
              <div className="flex flex-1 flex-col items-center justify-center gap-4 text-center">
                <p className="text-sm text-[var(--muted)]">Sin tarjetas pendientes en este bloque.</p>
                <button
                  type="button"
                  onClick={() => advanceBlock(currentBlock.id, false)}
                  className="h-12 rounded-full bg-[var(--ink)] px-6 text-sm font-bold text-white"
                >
                  Siguiente bloque
                </button>
              </div>
            );
          }

          const ctx = findContextForNode(node, exampleIdx);
          const formNote = ctx.cloze.matched
            ? node.formNotesEs?.[ctx.targetSurface.toLocaleLowerCase(pack.id)]
            : undefined;
          const isCloze = card.skill === 'production_cloze';
          const submissionGuardKey = `${currentBlock.id}:${cardIdx}:${card.key}`;

          const submitReview = async (passed: boolean) => {
            if (submittingRef.current) return;
            if (lastSubmittedCardKeyRef.current === submissionGuardKey) return;
            submittingRef.current = true;
            lastSubmittedCardKeyRef.current = submissionGuardKey;
            setSubmitting(true);
            try {
              audio.stop();
              const latencyMs = Math.max(0, Date.now() - stepStartMs);
              setStats((s) => ({
                ...s,
                reviewsDone: s.reviewsDone + 1,
                reviewsPassed: s.reviewsPassed + (passed ? 1 : 0),
              }));
              addStrandMinutes(
                card.skill === 'listening_meaning' ? 'study' : 'output',
                Math.min(Math.max(latencyMs / 60_000, 0.15), 2.0)
              );
              await appendEvent({
                kind: 'recall_review',
                payload: {
                  nodeId: card.nodeId,
                  skill: card.skill,
                  passed,
                  latencyMs,
                  replays: Math.max(0, replays - 1),
                  ...(hinted ? { hinted: true } : {}),
                },
              });
              goToNextCard();
            } finally {
              submittingRef.current = false;
              setSubmitting(false);
            }
          };

          const blockId = currentBlock.id;
          const goToNextCard = () => {
            setRevealed(false);
            setStepStartMs(Date.now());
            setReplays(0);
            setTypedCloze('');
            setClozeCheck(null);
            setHinted(false);
            setExampleIdx(0);
            if (cardIdx + 1 < reviewCards.length) {
              setCardIdx((i) => i + 1);
            } else {
              advanceBlock(blockId, true);
            }
          };

          const suspendCard = async () => {
            if (submittingRef.current || !card) return;
            if (lastSubmittedCardKeyRef.current === submissionGuardKey) return;
            submittingRef.current = true;
            lastSubmittedCardKeyRef.current = submissionGuardKey;
            setSubmitting(true);
            try {
              audio.stop();
              await appendEvent({ kind: 'card_suspended', payload: { nodeId: card.nodeId, skill: card.skill, suspended: true } });
              goToNextCard();
            } finally {
              submittingRef.current = false;
              setSubmitting(false);
            }
          };

          const clozeHint = ctx.cloze.expectedAnswer
            ? `Empieza por «${ctx.cloze.expectedAnswer[0]}» y tiene ${[...ctx.cloze.expectedAnswer].length} letras.`
            : undefined;

          const checkClozeAnswer = () => {
            if (!typedCloze.trim() || clozeCheck) return;
            setClozeCheck(pack.checkTypedAnswer(typedCloze, ctx.cloze.expectedAnswer));
          };

          return (
            <div className="flex flex-1 flex-col">
              <p className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
                {isCloze ? 'Repaso · hueco con audio' : 'Repaso · escucha y recuerda'} (
                {cardIdx + 1}/{reviewCards.length})
              </p>
              <h1 className="font-display mt-1 text-2xl font-extrabold tracking-tight">
                {isCloze
                  ? 'Escribe la palabra que falta'
                  : 'Escucha y recuerda el significado antes de revelar'}
              </h1>
              <p className="mt-1 text-xs text-[var(--muted)]">
                <span className="font-semibold">¿Por qué ahora? </span>
                {explainDue(card, preferences, now)}
              </p>
              {isLeech(card) && (
                <p className="mt-2 rounded-xl bg-[var(--warm)] px-3 py-2 text-xs">
                  Esta tarjeta se te resiste ({card.lapses} fallos). Prueba con otro ejemplo, ábrela en la ficha de la palabra o
                  sácala del repaso un tiempo.
                </p>
              )}

              <div className="mt-5 flex items-start gap-3 rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5">
                <button
                  type="button"
                  aria-label={'url' in ctx.clip ? 'Escuchar' : 'Escuchar con la voz del dispositivo'}
                  onClick={() => {
                    setReplays((r) => r + 1);
                    audio.play([ctx.clip]);
                  }}
                  className="flex h-12 w-12 flex-none items-center justify-center rounded-full border-2 border-[var(--ink)] bg-[var(--strand-fluency)]"
                >
                  <Volume2 className="h-5 w-5" />
                </button>
                <div className="min-w-0 flex-1">
                  {'text' in ctx.clip && <p className="text-xs text-[var(--muted)]">Audio con voz del dispositivo</p>}
                  {isCloze ? (
                    <>
                      <p lang={pack.id} className="text-xl font-medium leading-relaxed">
                        {ctx.cloze.maskedText}
                      </p>
                      <p className="mt-1 text-sm text-[var(--muted)]">
                        {ctx.cloze.matched ? ctx.translationEs || node.glossEs : node.glossEs}
                      </p>
                      {hinted && clozeHint && <p className="mt-1 text-sm font-semibold">{clozeHint}</p>}
                    </>
                  ) : revealed ? (
                    <>
                      <p lang={pack.id} className="text-xl font-medium leading-relaxed">
                        {ctx.sentence}
                      </p>
                      <p className="mt-1 text-sm text-[var(--muted)]">{ctx.translationEs}</p>
                      {formNote && <p className="mt-2 text-sm">{formNote}</p>}
                    </>
                  ) : (
                    <div className="flex flex-col gap-1">
                      <p className="text-sm font-semibold text-[var(--muted)]">
                        El oído primero: recupera mentalmente el sentido de{' '}
                        <strong lang={pack.id} className="text-[var(--ink)]">
                          «{ctx.targetSurface}»
                        </strong>
                        .
                      </p>
                      {hinted && (
                        <p lang={pack.id} className="text-base font-medium">
                          {ctx.sentence}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </div>

              <div className="mt-3 flex flex-wrap gap-2 text-xs">
                {!hinted && !clozeCheck && !(revealed && !isCloze) && (
                  <button
                    type="button"
                    onClick={() => setHinted(true)}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3.5 font-bold"
                  >
                    <Lightbulb className="h-3.5 w-3.5" /> {isCloze ? 'Pista' : 'Pista: ver la frase escrita'}
                  </button>
                )}
                {ctx.exampleCount > 1 && (
                  <button
                    type="button"
                    onClick={() => setExampleIdx((value) => value + 1)}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3.5 font-bold"
                  >
                    <Shuffle className="h-3.5 w-3.5" /> Otro ejemplo
                  </button>
                )}
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void suspendCard()}
                  className="ml-auto inline-flex min-h-11 items-center gap-1.5 rounded-full px-3.5 font-bold text-[var(--muted)] hover:text-[var(--ink)] disabled:opacity-50"
                >
                  <PauseCircle className="h-3.5 w-3.5" /> Sacar del repaso
                </button>
              </div>
              {hinted && (
                <p className="mt-1 text-[11px] text-[var(--muted)]">
                  Con pista, si aciertas la tarjeta vuelve un poco antes.
                </p>
              )}

              {/* Production Cloze Typing UI */}
              {isCloze ? (
                <div className="mt-5 flex flex-col gap-3">
                  <input
                    type="text"
                    lang={pack.id}
                    value={typedCloze}
                    disabled={Boolean(clozeCheck) || submitting}
                    onChange={(e) => setTypedCloze(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        checkClozeAnswer();
                      }
                    }}
                    placeholder="Escribe en danés…"
                    className="h-14 rounded-2xl border-2 border-[var(--ink)] bg-[var(--surface)] px-4 text-xl font-semibold"
                  />
                  <div className="flex items-center gap-2">
                    {pack.specialChars.map((ch) => (
                      <button
                        key={ch}
                        type="button"
                        disabled={Boolean(clozeCheck) || submitting}
                        onClick={() => setTypedCloze((prev) => prev + ch)}
                        className="font-display h-11 w-11 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-lg font-bold disabled:opacity-40"
                      >
                        {ch}
                      </button>
                    ))}
                    {!clozeCheck && (
                      <button
                        type="button"
                        disabled={!typedCloze.trim() || submitting}
                        onClick={checkClozeAnswer}
                        className="ml-auto h-11 rounded-full bg-[var(--ink)] px-5 text-sm font-bold text-white disabled:opacity-40"
                      >
                        Comprobar
                      </button>
                    )}
                  </div>

                  {clozeCheck && (
                    <div className="mt-auto rounded-3xl border-2 border-[var(--ink)] bg-[var(--surface)] p-5">
                      <p className="font-display text-xl font-extrabold">
                        {clozeCheck.isAccepted ? 'Correcto' : 'Casi — repásala pronto'}
                      </p>
                      <p className="mt-1 text-sm">
                        <strong lang={pack.id}>{ctx.cloze.expectedAnswer}</strong> · {node.glossEs}
                      </p>
                      {formNote && <p className="mt-2 text-sm">{formNote}</p>}
                      {clozeCheck.feedbackEs && (
                        <p className="mt-1 text-xs text-[var(--muted)]">{clozeCheck.feedbackEs}</p>
                      )}
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => void submitReview(clozeCheck.isAccepted)}
                        className="mt-4 flex h-13 w-full items-center justify-center rounded-full bg-[var(--ink)] text-sm font-bold text-white disabled:opacity-50"
                      >
                        {submitting ? 'Guardando…' : 'Continuar'}
                      </button>
                    </div>
                  )}
                </div>
              ) : !revealed ? (
                <div className="mt-auto pt-6">
                  <button
                    type="button"
                    onClick={() => setRevealed(true)}
                    className="flex h-14 w-full items-center justify-center gap-2 rounded-full bg-[var(--ink)] text-base font-bold text-white"
                  >
                    <Eye className="h-5 w-5" />
                    Mostrar respuesta
                  </button>
                </div>
              ) : (
                /* Clean Binary Grading: Again vs Good */
                <div className="mt-auto flex flex-col gap-3 rounded-3xl border-2 border-[var(--ink)] bg-[var(--surface)] p-5">
                  <div>
                    <p lang={pack.id} className="font-display text-2xl font-extrabold">
                      {node.display}
                    </p>
                    <p className="text-sm font-semibold">{node.glossEs}</p>
                    {node.ipa && <p className="font-ipa mt-1 text-base text-[var(--muted)]">{node.ipa}</p>}
                  </div>
                  <div className="grid grid-cols-2 gap-3 pt-2">
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => void submitReview(false)}
                      className="flex h-14 items-center justify-center gap-2 rounded-full border-2 border-[var(--ink)] bg-[var(--strand-output)] text-base font-bold text-white disabled:opacity-50"
                    >
                      <RotateCcw className="h-4 w-4" />
                      Otra vez
                    </button>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => void submitReview(true)}
                      className="flex h-14 items-center justify-center gap-2 rounded-full border-2 border-[var(--ink)] bg-[var(--strand-study)] text-base font-bold text-[var(--ink)] disabled:opacity-50"
                    >
                      <Check className="h-5 w-5" />
                      Bien
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })()}

      {/* BLOCK 3: INPUT (COMPREHEND — QA-07 & QA-30) */}
      {currentBlock.kind === 'input' &&
        (blockContent ? (
          <div className="flex flex-1 flex-col gap-4">
            <p className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
              Comprender · {blockContent.sourceType === 'seed_dialogue' ? 'diálogo A0' : 'historia'}
            </p>
            <h1 lang={pack.id} className="font-display text-3xl font-extrabold tracking-tight">
              {blockContent.title}
            </h1>
            <p className="text-sm text-[var(--muted)]">
              Escucha cada frase primero. Toca cualquier palabra para ver su significado o abre la traducción cuando la necesites.
            </p>

            {blockContent.seedNodeIds && blockContent.seedNodeIds.length > 0 && (
              <p className="text-xs text-[var(--muted)]">
                {remainingNewToday > 0
                  ? `Al completar se añadirán al repaso las palabras nuevas que quepan en tu límite de hoy (quedan ${remainingNewToday} de ${preferences.maxNewPerDay}).`
                  : `Ya alcanzaste tu límite de ${preferences.maxNewPerDay} palabras nuevas hoy; las nuevas de este diálogo quedarán para mañana.`}
              </p>
            )}

            <div className="flex flex-col gap-2.5">
              {blockContent.sentences.map((s) => {
                const showTrans = revealedInputTransIds.has(s.id);
                const spaces = spacing(s.text, s.tokens);
                return (
                  <div
                    key={s.id}
                    className="flex items-start gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3.5"
                  >
                    <button
                      type="button"
                      aria-label={s.audioUrl || s.slowAudioUrl ? 'Escuchar frase' : 'Escuchar frase con la voz del dispositivo'}
                      onClick={() => {
                        setListenedInputIds((prev) => new Set([...prev, s.id]));
                        audio.play([sentenceClip(s, pack.bcp47SpeechTag)]);
                      }}
                      className="flex h-9 w-9 flex-none items-center justify-center rounded-full border border-[var(--ink)] bg-[var(--strand-fluency)]"
                    >
                      <Volume2 className="h-4 w-4" />
                    </button>
                    <div className="min-w-0 flex-1">
                      <p lang={pack.id} className="text-base font-semibold leading-relaxed">
                        {s.tokens.map((tok, tIdx) => {
                          const spaceBefore = spaces[tIdx] ? ' ' : '';
                          if (tok.isPunctuation) {
                            return <span key={tIdx}>{spaceBefore}{tok.surface}</span>;
                          }
                          const hasMwe = (tok.mweIds?.length ?? 0) > 0;
                          const isSelected =
                            inspectedNode?.id &&
                            (inspectedNode.id === tok.nodeId ||
                              tok.mweIds?.includes(inspectedNode.id));
                          const isNewWord = Boolean(
                            tok.nodeId &&
                              isLearnerDefinedNodeId(tok.nodeId) &&
                              (projection.nodes.get(tok.nodeId)?.status ?? 'unseen') === 'unseen'
                          );
                          return (
                            <span key={tIdx}>
                              {spaceBefore}
                              <button
                                type="button"
                                onClick={() => handleInputTokenClick(tok, s.id)}
                                className={`inline rounded px-0 py-0.5 align-baseline transition ${
                                  isSelected
                                    ? 'bg-[var(--surface)] ring-2 ring-[var(--ink)] ring-offset-1'
                                    : hasMwe
                                      ? 'underline decoration-[var(--strand-study)] decoration-2 underline-offset-4 hover:bg-[var(--warm)]'
                                      : isNewWord
                                        ? 'underline decoration-[var(--strand-output)] decoration-dotted underline-offset-4 hover:bg-[var(--warm)]'
                                        : 'hover:bg-[var(--warm)]'
                                }`}
                              >
                                {tok.surface}
                              </button>
                            </span>
                          );
                        })}
                      </p>

                      {s.translationEs && (
                        <div className="mt-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              setRevealedInputTransIds((prev) => {
                                const next = new Set(prev);
                                if (next.has(s.id)) next.delete(s.id);
                                else next.add(s.id);
                                return next;
                              })
                            }
                            className="rounded-full bg-[var(--bg)] px-2.5 py-0.5 text-xs font-semibold text-[var(--muted)] hover:text-[var(--ink)]"
                          >
                            {showTrans ? 'Ocultar traducción' : 'Ver traducción'}
                          </button>
                          {showTrans && (
                            <p className="mt-1.5 text-xs text-[var(--muted)]">{s.translationEs}</p>
                          )}
                        </div>
                      )}
                      {!s.audioUrl && !s.slowAudioUrl && (
                        <p className="mt-1 text-xs text-[var(--muted)]">Audio con voz del dispositivo</p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {inspectedNode && (
              <NodeInspectorSheet
                node={inspectedNode}
                mweNodes={inspectedMwes}
                contentId={blockContent.id}
                sentenceId={inspectedSentenceId}
                onClose={() => setInspectedNode(null)}
                onSelectNode={(n) => {
                  if (!n.id.startsWith(NON_LEXICAL_PREFIX)) {
                    setLookedUpInInput((prev) => new Set([...prev, n.id]));
                  }
                  setInspectedNode(n);
                  setTutorContext(
                    (previous) =>
                      previous && {
                        ...previous,
                        focus: n.kind === 'mwe' ? n.display.replace(/[…?!.]+$/u, '') : previous.focus,
                        focusNodeId: n.id,
                      }
                  );
                }}
                onAddedToSrs={(nodeId) => {
                  setLookedUpInInput((prev) => new Set([...prev, nodeId]));
                  setStats((s) => ({
                    ...s,
                    enrolledNodeIds: [...s.enrolledNodeIds, nodeId],
                  }));
                }}
                tutor={tutorContext}
              />
            )}

            <div className="mt-auto flex flex-wrap gap-2.5 pt-4">
              {!inputWorked && (
                <p className="w-full text-xs text-[var(--muted)]">Escucha o consulta alguna frase para que este bloque cuente.</p>
              )}
              <Link
                to="/reader/$contentId"
                params={{ contentId: blockContent.id }}
                className="flex h-13 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)] px-5 text-sm font-bold"
              >
                Abrir en Lector
              </Link>
              <button
                type="button"
                disabled={submitting}
                onClick={async () => {
                  if (submittingRef.current) return;
                  if (!inputWorked) {
                    advanceBlock(currentBlock.id, false);
                    return;
                  }
                  submittingRef.current = true;
                  setSubmitting(true);
                  try {
                    let newlyEnrolled: NodeId[] = [];
                    let deferredCount = 0;
                    if (blockContent.seedNodeIds?.length) {
                      const enrollRes = await enrollNodes(
                        blockContent.seedNodeIds,
                        'listening_meaning',
                        'seed',
                        { respectDailyCap: true }
                      );
                      newlyEnrolled = enrollRes.enrolled;
                      deferredCount = enrollRes.deferred.length;
                    }
                    const durationMs = Date.now() - stepStartMs;
                    await completeContentWithImplicitExposures({
                      content: blockContent,
                      mode: 'input',
                      durationMs,
                      lookedUpNodeIds: lookedUpInInput,
                    });
                    setStats((s) => ({
                      ...s,
                      enrolledNodeIds: [...s.enrolledNodeIds, ...newlyEnrolled],
                      deferredEnrollCount: s.deferredEnrollCount + deferredCount,
                      inputCompletedTitle: blockContent.title,
                    }));
                    if (deferredCount > 0) {
                      setCapNotice(
                        newlyEnrolled.length > 0
                          ? `Se añadieron ${newlyEnrolled.length} palabras nuevas al repaso; ${deferredCount} quedan para mañana por tu límite diario (${preferences.maxNewPerDay}/día).`
                          : `Límite diario alcanzado (${preferences.maxNewPerDay}/día): ${deferredCount} palabras nuevas de este diálogo quedan para mañana.`
                      );
                    }
                    addStrandMinutes('input', durationMs / 60_000);
                    advanceBlock(currentBlock.id, true);
                  } finally {
                    submittingRef.current = false;
                    setSubmitting(false);
                  }
                }}
                className="flex h-13 flex-1 items-center justify-center gap-2 rounded-full bg-[var(--ink)] text-sm font-bold text-white disabled:opacity-50"
              >
                <Check className="h-4 w-4" />
                {submitting ? 'Guardando…' : inputWorked ? 'Completar y seguir' : 'Saltar bloque'}
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-4 text-center">
            <p className="text-sm text-[var(--muted)]">No se encontró el texto de este bloque.</p>
            <button
              type="button"
              onClick={() => advanceBlock(currentBlock.id, false)}
              className="h-12 rounded-full bg-[var(--ink)] px-6 text-sm font-bold text-white"
            >
              Saltar bloque
            </button>
          </div>
        ))}

      {/* BLOCK 4: PRODUCTION (IMMEDIATE FEEDBACK WRITING) */}
      {currentBlock.kind === 'production' && (() => {
        const linkedUnit = blockContent ? findCourseUnitByDialogueId(pack, blockContent.id)?.unit : undefined;
        return (
          <div className="flex flex-1 flex-col gap-4">
            <p className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
              Producir · escritura con corrección
            </p>
            <h1 className="font-display text-2xl font-extrabold tracking-tight">
              {blockContent?.reflectionPromptEs ?? 'Escribe 1–2 frases en danés sobre lo que has estudiado hoy.'}
            </h1>

            <WritingPractice
              large
              contentId={blockContent?.id}
              prompt={blockContent?.reflectionPromptEs ?? 'Producción libre'}
              placeholder={linkedUnit?.production?.placeholderEs ?? 'Ej. Jeg vil gerne have en kaffe, tak.'}
              starterFrames={linkedUnit?.production?.starterFrames}
              wordBank={linkedUnit?.production?.wordBank}
              onSubmitted={() => {
                setProdSubmitted(true);
                setStats((s) => ({ ...s, writingDone: true }));
                const elapsedMin = Math.min(45, Math.max(0.25, (Date.now() - stepStartMs) / 60_000));
                addStrandMinutes('output', elapsedMin);
              }}
            />

            <div className="mt-auto flex gap-2 pt-4">
              <button
                type="button"
                onClick={() => advanceBlock(currentBlock.id, prodSubmitted)}
                className="flex h-14 w-full items-center justify-center rounded-full bg-[var(--ink)] text-base font-bold text-white"
              >
                {prodSubmitted ? 'Continuar' : 'Saltar por hoy'}
              </button>
            </div>
          </div>
        );
      })()}

      {/* BLOCK 5: FLUENCY / SHADOWING */}
      {currentBlock.kind === 'fluency' &&
        (blockContent ? (
          <div className="flex flex-1 flex-col gap-4">
            <p className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
              Fluidez · shadowing
            </p>
            <h1 lang={pack.id} className="font-display text-3xl font-extrabold tracking-tight">
              {blockContent.title}
            </h1>
            <p className="text-sm text-[var(--muted)]">
              Escucha e imita el ritmo y las reducciones casi al unísono. Puedes grabarte para comparar.
            </p>

            <div className="flex flex-wrap items-center gap-2.5 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
              <button
                type="button"
                onClick={() => {
                  if (audio.isPlaying) {
                    audio.stop();
                  } else {
                    setFluencyListened(true);
                    audio.play(blockContent.sentences.map((s) => sentenceClip(s, pack.bcp47SpeechTag)));
                  }
                }}
                className="inline-flex h-11 items-center gap-2 rounded-full border-2 border-[var(--ink)] bg-[var(--strand-fluency)] px-4 text-sm font-bold"
              >
                {audio.isPlaying ? <Square className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                {audio.isPlaying ? 'Detener audio' : 'Reproducir todo'}
              </button>
              {blockContent.sentences.some((s) => !s.audioUrl && !s.slowAudioUrl) && (
                <p className="text-xs text-[var(--muted)]">Las frases sin archivo se leen con la voz danesa del dispositivo.</p>
              )}

              <button
                type="button"
                disabled={recorder.isRequesting}
                onClick={
                  recorder.isRecording ? recorder.stopRecording : () => void recorder.startRecording()
                }
                className={`inline-flex h-11 items-center gap-2 rounded-full px-4 text-sm font-bold ${
                  recorder.isRecording
                    ? 'bg-[var(--strand-output)] text-white'
                    : 'border border-[var(--ink)] bg-[var(--bg)]'
                }`}
              >
                {recorder.isRecording ? <Square className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                {recorder.isRecording ? 'Parar' : recorder.isRequesting ? 'Esperando permiso…' : 'Grabar shadowing'}
              </button>
              {recorder.recordedUrl && (
                <audio controls src={recorder.recordedUrl} onPlay={stopPlayback} className="h-10 max-w-full" />
              )}
            </div>
            {recorder.error && <p role="status" className="text-xs text-[var(--strand-output)]">{recorder.error}</p>}

            <div className="mt-auto pt-4">
              {!fluencyWorked && (
                <p className="mb-2 text-xs text-[var(--muted)]">Escúchalo o grábate para que este bloque cuente.</p>
              )}
              <button
                type="button"
                disabled={submitting}
                onClick={async () => {
                  if (submittingRef.current) return;
                  if (!fluencyWorked) {
                    advanceBlock(currentBlock.id, false);
                    return;
                  }
                  submittingRef.current = true;
                  setSubmitting(true);
                  try {
                    const durationMs = Date.now() - stepStartMs;
                    await completeContentWithImplicitExposures({
                      content: blockContent,
                      mode: 'shadowing',
                      durationMs,
                      lookedUpNodeIds: new Set(),
                    });
                    setStats((s) => ({
                      ...s,
                      fluencyCompletedTitle: blockContent.title,
                    }));
                    addStrandMinutes('fluency', durationMs / 60_000);
                    advanceBlock(currentBlock.id, true);
                  } finally {
                    submittingRef.current = false;
                    setSubmitting(false);
                  }
                }}
                className="flex h-14 w-full items-center justify-center gap-2 rounded-full bg-[var(--ink)] text-base font-bold text-white disabled:opacity-50"
              >
                <Check className="h-5 w-5" />
                {submitting ? 'Guardando…' : fluencyWorked ? 'Terminar sesión' : 'Terminar sin este bloque'}
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-4 text-center">
            <p className="text-sm text-[var(--muted)]">No se encontró el texto de este bloque.</p>
            <button
              type="button"
              onClick={() => advanceBlock(currentBlock.id, false)}
              className="h-12 rounded-full bg-[var(--ink)] px-6 text-sm font-bold text-white"
            >
              Terminar sesión
            </button>
          </div>
        ))}
    </div>
  );
}
