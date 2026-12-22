import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  createEventId,
  DEFAULT_LEARNER_PREFERENCES,
  getCourseProgress,
  isLearnerDefinedNodeId,
  learnerDefinedSurface,
  makeCardKey,
  planDailySession,
  projectLearnerState,
  SYNCED_PREFERENCE_KEYS,
  type CardEnrollmentSource,
  type ContentItem,
  type CourseProgressSummary,
  type CourseUnitCompletedEvent,
  type DailySessionPlan,
  type DictationAttemptEvent,
  type FeedbackProvider,
  type KnowledgeNode,
  type LanguagePack,
  type LearnerPreferences,
  type LearnerProjection,
  type LearningEvent,
  type NodeId,
  type NumberDrillAttemptEvent,
  type SessionCompletedEvent,
  type SrsSkill,
  type SyncedPreferences,
  type WritingFeedback,
  type WritingIssueKind,
} from '@lenguage/core';
import { danishPack } from '@lenguage/lang-da';
import { recordedPairs } from '../audio/minimalPairs.ts';
import { PlaybackSpeedProvider } from '../audio/PlaybackSpeedProvider.tsx';
import { readDisplayPrefs } from './displayPrefs.ts';
import {
  clearQuarantinedEvent,
  getOrCreateDeviceId,
  getStoredPreferences,
  localDb,
  putValidatedEvent,
  putValidatedEvents,
  queueContentDelete,
  retryFailedUploadInDb,
  rowToEvent,
  saveStoredPreferences,
  validateContentItem,
  type FailedUploadInfo,
  type PendingContentDeleteRow,
  type QuarantinedEventInfo,
  type StoredEventRow,
  type StoredImportedContentRow,
  type StoredMediaRow,
} from '../db/localDb.ts';
import {
  ApiClientError,
  requestTranslation,
  requestWritingFeedback,
  syncWithServer,
  type SyncState,
} from '../sync/syncEngine.ts';

export const LANGUAGE_PACKS: Record<string, LanguagePack> = {
  'da-DK': danishPack,
};

export type NewEventInput = {
  [K in LearningEvent['kind']]: { kind: K; payload: Extract<LearningEvent, { kind: K }>['payload'] };
}[LearningEvent['kind']];

export interface WritingSubmissionInput {
  prompt: string;
  responseText: string;
  contentId?: string;
  durationMs: number;
  /** Invoked once if correction takes longer than usual (QA-23). */
  onSlow?: () => void;
  /** Set when the sentence practises again an issue corrected days before. */
  followUpOf?: string;
  focusKind?: WritingIssueKind;
}

export interface WritingSubmissionResult {
  submissionId: string;
  feedback: WritingFeedback | null;
  /** Set when the server rejected the submission with a permanent 4xx error (QA-16). */
  error?: string;
  isClientError?: boolean;
}

export interface EnrollNodesOptions {
  /** Enforces `maxNewPerDay` by default for new receptive cards; pass `false` to explicitly bypass. */
  respectDailyCap?: boolean;
}

export interface EnrollNodesResult {
  enrolled: NodeId[];
  deferred: NodeId[];
  alreadyEnrolled: NodeId[];
}

export interface TranslateContentResult {
  translatedCount: number;
  provider: FeedbackProvider | null;
}

export interface MediaInput {
  id: string;
  blob: Blob;
  mimeType: string;
}

/** Shown for a word outside the pack lexicon until the learner writes its meaning. */
export const MISSING_GLOSS = 'Sin significado guardado todavía';
const QUEUE_HANDOFF_MS = 24 * 60 * 60 * 1000;
const MAX_CONTEXT_CHARS = 5000;
const TRANSLATE_BATCH_SIZE = 100;
const CLOCK_TICK_MS = 60_000;

interface LearnerContextValue {
  pack: LanguagePack;
  nodeMap: Map<NodeId, KnowledgeNode>;
  allContents: ContentItem[];
  importedContents: ContentItem[];
  events: LearningEvent[];
  /** False until the local history, deviceId, and preferences have been read from the device. */
  historyLoaded: boolean;
  /** Reactive clock updated every minute and when the app returns to focus (QA-03). */
  now: Date;
  preferences: LearnerPreferences;
  projection: LearnerProjection;
  courseProgress: CourseProgressSummary;
  sessionPlan: DailySessionPlan;
  rescuePlan: DailySessionPlan;
  /** Remaining new cards allowed today under `preferences.maxNewPerDay` (QA-07). */
  remainingNewToday: number;
  deviceId: string;
  syncStatus: SyncState;
  lastSyncError: string | null;
  pendingSyncCount: number;
  lastSyncedAt: string | null;
  quarantinedEvents: QuarantinedEventInfo[];
  failedUploads: FailedUploadInfo[];
  /** Submissions still waiting for a correction that this device will request. */
  pendingFeedbackCount: number;
  feedbackQueueBusy: boolean;

  appendEvent: (ev: NewEventInput) => Promise<string>;
  enrollNodes: (
    nodeIds: NodeId[],
    skill?: SrsSkill,
    source?: CardEnrollmentSource,
    options?: EnrollNodesOptions
  ) => Promise<EnrollNodesResult>;
  completeContentWithImplicitExposures: (options: {
    content: ContentItem;
    mode: 'input' | 'fluency' | 'shadowing';
    durationMs: number;
    lookedUpNodeIds: Set<NodeId>;
    /** Set when the content is the dialogue of a guided course unit. */
    unitId?: string;
  }) => Promise<{ implicitCount: number }>;
  recordSessionCompleted: (payload: SessionCompletedEvent['payload']) => Promise<string>;
  recordCourseUnitCompleted: (payload: CourseUnitCompletedEvent['payload']) => Promise<string>;
  recordNumberDrillAttempt: (payload: NumberDrillAttemptEvent['payload']) => Promise<string>;
  recordDictationAttempt: (payload: DictationAttemptEvent['payload']) => Promise<string>;
  saveImportedContent: (item: ContentItem, media?: MediaInput) => Promise<void>;
  /** Saves an edit (e.g. sentence timings); the newest copy wins on other devices. */
  updateImportedContent: (item: ContentItem) => Promise<void>;
  renameImportedContent: (contentId: string, newTitle: string) => Promise<void>;
  deleteImportedContent: (contentId: string) => Promise<void>;
  translateContentSentences: (
    contentId: string,
    sentenceIds?: string[],
    options?: { onSlow?: () => void }
  ) => Promise<TranslateContentResult>;
  submitWriting: (input: WritingSubmissionInput) => Promise<WritingSubmissionResult>;
  processFeedbackQueue: () => Promise<number>;
  updatePreferences: (patch: Partial<LearnerPreferences>) => Promise<void>;
  dismissQuarantinedEvent: (eventId: string) => Promise<void>;
  retryFailedUpload: (kind: 'content' | 'media', id: string) => Promise<void>;
  triggerSync: () => Promise<void>;
}

const LearnerContext = createContext<LearnerContextValue | null>(null);
const NO_EVENT_ROWS: StoredEventRow[] = [];
const NO_IMPORTED_ROWS: StoredImportedContentRow[] = [];
const NO_MEDIA_ROWS: StoredMediaRow[] = [];
const NO_PENDING_DELETES: PendingContentDeleteRow[] = [];

function contentContext(content: ContentItem | undefined): string | undefined {
  if (!content) return undefined;
  const text = content.sentences.map((sentence) => sentence.text).join(' ');
  return text.length > MAX_CONTEXT_CHARS ? `${text.slice(0, MAX_CONTEXT_CHARS)}…` : text;
}

function clampPreferencesPatch(patch: Partial<LearnerPreferences>): Partial<LearnerPreferences> {
  const clean: Partial<LearnerPreferences> = { ...patch };
  if (clean.dailyMinutes !== undefined) {
    clean.dailyMinutes = Math.min(180, Math.max(5, Math.round(clean.dailyMinutes)));
  }
  if (clean.maxNewPerDay !== undefined) {
    clean.maxNewPerDay = Math.min(50, Math.max(0, Math.round(clean.maxNewPerDay)));
  }
  if (clean.desiredRetentionReceptive !== undefined) {
    clean.desiredRetentionReceptive = Math.min(0.97, Math.max(0.7, clean.desiredRetentionReceptive));
  }
  if (clean.desiredRetentionProductive !== undefined) {
    clean.desiredRetentionProductive = Math.min(0.97, Math.max(0.7, clean.desiredRetentionProductive));
  }
  if (clean.weeklyGoalTarget !== undefined) {
    clean.weeklyGoalTarget = Math.min(1500, Math.max(1, Math.round(clean.weeklyGoalTarget)));
  }
  return clean;
}

const isLocalOnly = () => readDisplayPrefs().correctionMode === 'local_only';

/** Correction with the pack's own rules, for texts that must not leave the device. */
function reviewLocally(pack: LanguagePack, text: string): WritingFeedback | null {
  const review = pack.reviewWriting?.(text);
  if (!review) return null;
  return {
    correctedText: review.correctedText,
    explanation:
      review.explanation ??
      (review.issues.length > 0
        ? 'Revisión local con las reglas básicas del curso (modo «Solo local» activo).'
        : 'Sin errores detectados por las reglas básicas locales.'),
    isCorrect: review.issues.length === 0,
    issues: review.issues,
    reinforceNodeIds: [],
    grammarNoteIds: review.grammarNoteIds,
    provider: 'local_heuristic',
  };
}

export function learnerNode(pack: LanguagePack, nodeId: NodeId, display: string, example?: string): KnowledgeNode {
  return {
    id: nodeId,
    languageId: pack.id,
    kind: 'lemma',
    canonicalKey: `RAW.${learnerDefinedSurface(nodeId)}`,
    display,
    glossEs: MISSING_GLOSS,
    partOfSpeech: 'palabra de un texto importado',
    exampleSentence: example,
  };
}

export function LearnerProvider({ children }: { children: ReactNode }) {
  const [activeLanguageId] = useState<string>('da-DK');
  const pack = LANGUAGE_PACKS[activeLanguageId] ?? danishPack;
  const sessionPack = useMemo(() => ({
    ...pack,
    contrasts: pack.contrasts
      .map((contrast) => ({ ...contrast, pairs: recordedPairs(contrast) }))
      .filter((contrast) => contrast.pairs.length > 0),
  }), [pack]);

  const [deviceId, setDeviceId] = useState<string>('');
  const deviceIdRef = useRef<string>('');
  const [localPreferences, setLocalPreferences] = useState<LearnerPreferences>(DEFAULT_LEARNER_PREFERENCES);
  const [bootstrapLoaded, setBootstrapLoaded] = useState(false);
  const [now, setNow] = useState<Date>(() => new Date());
  const [syncStatus, setSyncStatus] = useState<SyncState>('idle');
  const [lastSyncError, setLastSyncError] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [feedbackQueueBusy, setFeedbackQueueBusy] = useState(false);
  const syncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prefsMigratedRef = useRef(false);
  // Points at the latest debounced sync; assigned once triggerSync exists below.
  const scheduleSyncRef = useRef<() => void>(() => undefined);

  // Apply LanguagePack theme CSS variables dynamically
  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty('--bg', pack.theme.background);
    root.style.setProperty('--surface', pack.theme.surface);
    root.style.setProperty('--ink', pack.theme.ink);
    root.style.setProperty('--muted', pack.theme.muted);
    root.style.setProperty('--border', pack.theme.border);
    root.style.setProperty('--warm', pack.theme.accentWarm);
    root.style.setProperty('--strand-input', pack.theme.strandColors.input);
    root.style.setProperty('--strand-study', pack.theme.strandColors.study);
    root.style.setProperty('--strand-output', pack.theme.strandColors.output);
    root.style.setProperty('--strand-fluency', pack.theme.strandColors.fluency);
  }, [pack]);

  // QA-40: Load deviceId and stored preferences together BEFORE historyLoaded becomes true.
  useEffect(() => {
    let cancelled = false;
    void Promise.all([getOrCreateDeviceId(), getStoredPreferences()]).then(([resolvedDeviceId, storedPrefs]) => {
      if (cancelled) return;
      deviceIdRef.current = resolvedDeviceId;
      setDeviceId(resolvedDeviceId);
      setLocalPreferences(storedPrefs);
      setBootstrapLoaded(true);
    });
    if (navigator.storage && typeof navigator.storage.persist === 'function') {
      void navigator.storage.persist();
    }
    return () => {
      cancelled = true;
    };
  }, []);

  // QA-03: Keep `now` fresh every 60 seconds, on tab becoming visible, and on window focus.
  useEffect(() => {
    const refreshNow = () => setNow(new Date());
    const interval = setInterval(refreshNow, CLOCK_TICK_MS);
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') refreshNow();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('focus', refreshNow);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('focus', refreshNow);
    };
  }, []);

  // `undefined` until IndexedDB answers, so screens can wait for the real history.
  const loadedEventRows = useLiveQuery(
    () => localDb.events.where('languageId').equals(pack.id).toArray(),
    [pack.id]
  );
  const loadedImportedRows = useLiveQuery(
    () => localDb.importedContents.where('languageId').equals(pack.id).toArray(),
    [pack.id]
  );
  const loadedMediaRows = useLiveQuery(() => localDb.media.toArray(), []);
  const loadedPendingDeletes = useLiveQuery(() => localDb.pendingDeletes.toArray(), []);

  const eventRows = loadedEventRows ?? NO_EVENT_ROWS;
  const importedRows = loadedImportedRows ?? NO_IMPORTED_ROWS;
  const mediaRows = loadedMediaRows ?? NO_MEDIA_ROWS;
  const pendingDeleteRows = loadedPendingDeletes ?? NO_PENDING_DELETES;
  const historyLoaded =
    loadedEventRows !== undefined && loadedImportedRows !== undefined && bootstrapLoaded;

  const activeEventRows = useMemo(
    () => eventRows.filter((row) => !row.quarantined && row.synced !== -1),
    [eventRows]
  );

  const quarantinedEvents = useMemo<QuarantinedEventInfo[]>(
    () =>
      eventRows
        .filter((row) => row.quarantined || row.synced === -1)
        .map((row) => ({
          eventId: row.eventId,
          kind: row.kind,
          createdAt: row.createdAt,
          reason: row.syncError ?? 'Evento rechazado por el servidor',
        })),
    [eventRows]
  );

  const failedUploads = useMemo<FailedUploadInfo[]>(() => {
    const list: FailedUploadInfo[] = [];
    const titleByMediaId = new Map<string, string>();
    for (const row of importedRows) {
      if (row.content.audioMediaId) {
        titleByMediaId.set(row.content.audioMediaId, row.title);
      }
      if (row.synced === -1 || row.syncStatus === 'error') {
        list.push({
          kind: 'content',
          id: row.id,
          title: row.title,
          reason: row.syncError ?? 'No se pudo subir el texto al servidor.',
        });
      }
    }
    for (const row of mediaRows) {
      if (row.synced === -1 || row.syncStatus === 'error') {
        list.push({
          kind: 'media',
          id: row.id,
          title: titleByMediaId.get(row.id) ?? `Audio (${row.id})`,
          reason: row.syncError ?? 'No se pudo subir el audio al servidor.',
        });
      }
    }
    return list;
  }, [importedRows, mediaRows]);

  const pendingSyncCount = useMemo(
    () =>
      activeEventRows.filter((r) => r.synced === 0).length +
      importedRows.filter((r) => r.synced === 0).length +
      mediaRows.filter((r) => r.synced === 0).length +
      pendingDeleteRows.filter((r) => r.syncStatus !== 'error').length,
    [activeEventRows, importedRows, mediaRows, pendingDeleteRows]
  );

  const events = useMemo(() => activeEventRows.map(rowToEvent), [activeEventRows]);
  const importedContents = useMemo(
    () => importedRows.map((r) => r.content).sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? '')),
    [importedRows]
  );
  const allContents = useMemo(
    () => [...pack.seedContents, ...importedContents],
    [pack.seedContents, importedContents]
  );

  // QA-02 & QA-03: Projection applies synced `preferences_updated` events and uses reactive `now`.
  const projection = useMemo(
    () => projectLearnerState(events, localPreferences, now),
    [events, localPreferences, now]
  );
  const preferences = projection.preferences;
  const remainingNewToday = Math.max(0, preferences.maxNewPerDay - projection.newEnrolledToday);

  // Persist synced remote preferences back to local meta so cold startup & exports stay aligned.
  useEffect(() => {
    if (!bootstrapLoaded) return;
    if (Object.keys(projection.syncedPreferences).length === 0) return;
    let changed = false;
    for (const key of SYNCED_PREFERENCE_KEYS) {
      if (projection.preferences[key] !== localPreferences[key]) {
        changed = true;
        break;
      }
    }
    if (changed) {
      setLocalPreferences(projection.preferences);
      void saveStoredPreferences(projection.preferences);
    }
  }, [bootstrapLoaded, projection.preferences, projection.syncedPreferences, localPreferences]);

  // Pack nodes, plus nodes for words of imported texts that are outside the lexicon. The
  // learner's own gloss replaces the placeholder meaning.
  const nodeMap = useMemo(() => {
    const map = new Map<NodeId, KnowledgeNode>();
    for (const node of pack.nodes) map.set(node.id, node);
    for (const content of importedContents) {
      for (const sentence of content.sentences) {
        for (const token of sentence.tokens) {
          if (token.nodeId && !map.has(token.nodeId) && isLearnerDefinedNodeId(token.nodeId)) {
            map.set(token.nodeId, learnerNode(pack, token.nodeId, learnerDefinedSurface(token.nodeId), sentence.text));
          }
        }
      }
    }
    for (const card of projection.cards.values()) {
      if (!map.has(card.nodeId) && isLearnerDefinedNodeId(card.nodeId)) {
        map.set(card.nodeId, learnerNode(pack, card.nodeId, learnerDefinedSurface(card.nodeId)));
      }
    }
    for (const [nodeId, custom] of projection.customNodes) {
      const base = map.get(nodeId) ?? learnerNode(pack, nodeId, custom.display);
      map.set(nodeId, { ...base, display: custom.display, glossEs: custom.glossEs });
    }
    return map;
  }, [pack, importedContents, projection.cards, projection.customNodes]);

  const courseProgress = useMemo(
    () => getCourseProgress(pack, projection),
    [pack, projection]
  );

  const sessionPlan = useMemo(
    () =>
      planDailySession({
        projection,
        pack: sessionPack,
        importedContents,
        prefs: preferences,
        now,
        mode: 'standard',
      }),
    [projection, sessionPack, importedContents, preferences, now]
  );

  const rescuePlan = useMemo(
    () =>
      planDailySession({
        projection,
        pack: sessionPack,
        importedContents,
        prefs: preferences,
        now,
        mode: 'rescue_2min',
      }),
    [projection, sessionPack, importedContents, preferences, now]
  );

  const ensureDeviceId = useCallback(async (): Promise<string> => {
    if (deviceIdRef.current && deviceIdRef.current !== 'local') {
      return deviceIdRef.current;
    }
    const resolved = await getOrCreateDeviceId();
    deviceIdRef.current = resolved;
    setDeviceId(resolved);
    return resolved;
  }, []);

  const appendEvent = useCallback(
    async (ev: NewEventInput) => {
      const resolvedDeviceId = await ensureDeviceId();
      const eventId = createEventId();
      const event = {
        eventId,
        userId: 'personal-default',
        languageId: pack.id,
        deviceId: resolvedDeviceId,
        createdAt: new Date().toISOString(),
        kind: ev.kind,
        payload: ev.payload,
      } as LearningEvent;
      await putValidatedEvent(event, 0, localDb, { localOnly: isLocalOnly() });
      scheduleSyncRef.current();
      return eventId;
    },
    [ensureDeviceId, pack.id]
  );

  // QA-02: One-time migration of existing non-default local preferences into a synced event.
  useEffect(() => {
    if (!historyLoaded || prefsMigratedRef.current) return;
    prefsMigratedRef.current = true;
    if (events.some((event) => event.kind === 'preferences_updated')) return;
    const diff: Partial<SyncedPreferences> = {};
    for (const key of SYNCED_PREFERENCE_KEYS) {
      if (localPreferences[key] !== DEFAULT_LEARNER_PREFERENCES[key]) {
        (diff as Record<string, unknown>)[key] = localPreferences[key];
      }
    }
    if (Object.keys(diff).length > 0) {
      void appendEvent({ kind: 'preferences_updated', payload: { preferences: diff } });
    }
  }, [historyLoaded, events, localPreferences, appendEvent]);

  // ==========================================================================
  // Writing feedback queue: a submission is stored first, then corrected now or after reconnecting.
  // ==========================================================================
  const inFlight = useRef(new Set<string>());
  const permanentlyRejectedSubmissions = useRef(new Set<string>());
  const queueRunning = useRef(false);
  // Bumped when a submission leaves `inFlight` or is rejected, so the pending count is recomputed.
  const [inFlightVersion, setInFlightVersion] = useState(0);
  const latest = useRef({ projection, allContents, deviceId, preferences });
  latest.current = { projection, allContents, deviceId, preferences };

  const isQueuedHere = useCallback(
    (submission: LearnerProjection['productionSubmissions'][number], nowMs: number) =>
      submission.status === 'pending' &&
      !inFlight.current.has(submission.eventId) &&
      !permanentlyRejectedSubmissions.current.has(submission.eventId) &&
      (submission.deviceId === latest.current.deviceId || nowMs - Date.parse(submission.createdAt) > QUEUE_HANDOFF_MS),
    []
  );

  const pendingFeedbackCount = useMemo(() => {
    const nowMs = now.getTime();
    return projection.productionSubmissions.filter((submission) => isQueuedHere(submission, nowMs)).length;
  }, [projection.productionSubmissions, deviceId, now, isQueuedHere, inFlightVersion]);

  const processFeedbackQueue = useCallback(async () => {
    if (queueRunning.current || (typeof navigator !== 'undefined' && !navigator.onLine)) return 0;
    queueRunning.current = true;
    setFeedbackQueueBusy(true);
    let corrected = 0;
    try {
      const nowMs = Date.now();
      const queue = latest.current.projection.productionSubmissions
        .filter((submission) => isQueuedHere(submission, nowMs))
        .reverse();
      for (const submission of queue.slice(0, 10)) {
        inFlight.current.add(submission.eventId);
        try {
          const content = submission.contentId
            ? latest.current.allContents.find((item) => item.id === submission.contentId)
            : undefined;
          let feedback: WritingFeedback | null;
          if (isLocalOnly() || (await localDb.events.get(submission.eventId))?.privateText) {
            feedback = reviewLocally(pack, submission.responseText);
            if (!feedback) continue;
            await appendEvent({ kind: 'production_feedback', payload: { submissionId: submission.eventId, feedback } });
            corrected += 1;
            continue;
          }
          try {
            feedback = await requestWritingFeedback({
              languageId: pack.id,
              explanationLanguage: latest.current.preferences.explanationLanguage,
              prompt: submission.prompt,
              contextText: contentContext(content),
              learnerResponse: submission.responseText,
            });
          } catch (error) {
            if (
              error instanceof ApiClientError &&
              error.isClientError &&
              !error.isUnauthorized &&
              error.status !== 429
            ) {
              // QA-16: Permanent 4xx (e.g. >2000 chars) must not loop forever on every reconnect.
              permanentlyRejectedSubmissions.current.add(submission.eventId);
              continue;
            }
            // Auth or rate-limit error: stop processing queue until later.
            break;
          }
          // Server still unreachable: keep the rest queued for the next reconnection.
          if (!feedback) break;
          await appendEvent({ kind: 'production_feedback', payload: { submissionId: submission.eventId, feedback } });
          corrected += 1;
        } finally {
          inFlight.current.delete(submission.eventId);
        }
      }
    } finally {
      queueRunning.current = false;
      setFeedbackQueueBusy(false);
      setInFlightVersion((version) => version + 1);
    }
    return corrected;
  }, [appendEvent, isQueuedHere, pack]);

  const submitWriting = useCallback(
    async ({ prompt, responseText, contentId, durationMs, onSlow, followUpOf, focusKind }: WritingSubmissionInput): Promise<WritingSubmissionResult> => {
      const submissionId = await appendEvent({
        kind: 'production_submission',
        payload: {
          contentId,
          prompt,
          responseText,
          durationMs: Math.max(0, Math.round(durationMs)),
          ...(followUpOf ? { followUpOf } : {}),
          ...(focusKind ? { focusKind } : {}),
        },
      });
      inFlight.current.add(submissionId);
      try {
        if (isLocalOnly()) {
          const feedback = reviewLocally(pack, responseText);
          if (feedback) await appendEvent({ kind: 'production_feedback', payload: { submissionId, feedback } });
          return { submissionId, feedback };
        }
        const content = contentId ? latest.current.allContents.find((item) => item.id === contentId) : undefined;
        const feedback = await requestWritingFeedback(
          {
            languageId: pack.id,
            explanationLanguage: latest.current.preferences.explanationLanguage,
            prompt,
            contextText: contentContext(content),
            learnerResponse: responseText,
          },
          { onSlow }
        );
        if (feedback) {
          await appendEvent({ kind: 'production_feedback', payload: { submissionId, feedback } });
        }
        return { submissionId, feedback };
      } catch (error) {
        if (error instanceof ApiClientError && error.isClientError) {
          if (!error.isUnauthorized && error.status !== 429) {
            permanentlyRejectedSubmissions.current.add(submissionId);
          }
          return {
            submissionId,
            feedback: null,
            error: error.message,
            isClientError: true,
          };
        }
        return { submissionId, feedback: null };
      } finally {
        inFlight.current.delete(submissionId);
        setInFlightVersion((version) => version + 1);
      }
    },
    [appendEvent, pack]
  );

  const triggerSync = useCallback(async () => {
    setSyncStatus('syncing');
    const res = await syncWithServer(pack.id);
    setSyncStatus(res.status);
    setLastSyncError(res.lastError);
    if (res.status === 'synced') {
      setLastSyncedAt(new Date().toISOString());
      void processFeedbackQueue();
    }
  }, [pack.id, processFeedbackQueue]);

  scheduleSyncRef.current = () => {
    if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
    syncTimerRef.current = setTimeout(() => {
      void triggerSync();
    }, 1500);
  };

  // Sync on mount and when returning online
  useEffect(() => {
    void triggerSync();
    const onOnline = () => void triggerSync();
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('online', onOnline);
      if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
    };
  }, [triggerSync]);

  // Submissions written offline on this device are corrected as soon as the history and deviceId are loaded.
  useEffect(() => {
    if (historyLoaded && deviceId && pendingFeedbackCount > 0) void processFeedbackQueue();
  }, [historyLoaded, deviceId, pendingFeedbackCount, processFeedbackQueue]);

  const enrollNodes = useCallback(
    async (
      nodeIds: NodeId[],
      skill: SrsSkill = 'listening_meaning',
      source: CardEnrollmentSource = 'seed',
      options: EnrollNodesOptions = {}
    ): Promise<EnrollNodesResult> => {
      const uniqueIds = Array.from(new Set(nodeIds.filter((id) => Boolean(id))));
      const alreadyEnrolled: NodeId[] = [];
      const freshIds: NodeId[] = [];
      for (const nodeId of uniqueIds) {
        if (latest.current.projection.cards.has(makeCardKey(nodeId, skill))) {
          alreadyEnrolled.push(nodeId);
        } else {
          freshIds.push(nodeId);
        }
      }

      const respectDailyCap = options.respectDailyCap ?? true;
      let enrolled = freshIds;
      let deferred: NodeId[] = [];
      if (skill === 'listening_meaning' && respectDailyCap) {
        const remaining = Math.max(
          0,
          latest.current.preferences.maxNewPerDay - latest.current.projection.newEnrolledToday
        );
        enrolled = freshIds.slice(0, remaining);
        deferred = freshIds.slice(remaining);
      }

      if (enrolled.length > 0) {
        const resolvedDeviceId = await ensureDeviceId();
        const nowIso = new Date().toISOString();
        const eventsToStore: LearningEvent[] = enrolled.map((nodeId) => ({
          eventId: createEventId(),
          userId: 'personal-default',
          languageId: pack.id,
          deviceId: resolvedDeviceId,
          createdAt: nowIso,
          kind: 'card_enrolled',
          payload: { nodeId, skill, source },
        }));
        await putValidatedEvents(eventsToStore, 0);
        scheduleSyncRef.current();
      }

      return { enrolled, deferred, alreadyEnrolled };
    },
    [ensureDeviceId, pack.id]
  );

  const completeContentWithImplicitExposures = useCallback(
    async ({
      content,
      mode,
      durationMs,
      lookedUpNodeIds,
      unitId,
    }: {
      content: ContentItem;
      mode: 'input' | 'fluency' | 'shadowing';
      durationMs: number;
      lookedUpNodeIds: Set<NodeId>;
      unitId?: string;
    }) => {
      const uniqueNodes = new Set<NodeId>();
      for (const s of content.sentences) {
        for (const tok of s.tokens) {
          if (tok.nodeId) uniqueNodes.add(tok.nodeId);
          for (const mweId of tok.mweIds ?? []) uniqueNodes.add(mweId);
        }
      }

      const resolvedDeviceId = await ensureDeviceId();
      const nowIso = new Date().toISOString();
      const safeDurationMs = Math.max(0, Math.round(durationMs));
      const eventsToStore: LearningEvent[] = [
        {
          eventId: createEventId(),
          userId: 'personal-default',
          languageId: pack.id,
          deviceId: resolvedDeviceId,
          createdAt: nowIso,
          kind: 'content_completed',
          payload: { contentId: content.id, mode, durationMs: safeDurationMs, ...(unitId ? { unitId } : {}) },
        },
        ...[...uniqueNodes].map((nodeId): LearningEvent => ({
          eventId: createEventId(),
          userId: 'personal-default',
          languageId: pack.id,
          deviceId: resolvedDeviceId,
          createdAt: nowIso,
          kind: 'implicit_exposure',
          payload: {
            nodeId,
            contentId: content.id,
            mode: mode === 'input' ? 'read' : 'listen',
            lookedUp: lookedUpNodeIds.has(nodeId),
          },
        })),
      ];

      await putValidatedEvents(eventsToStore, 0);
      scheduleSyncRef.current();
      return { implicitCount: uniqueNodes.size };
    },
    [ensureDeviceId, pack.id]
  );

  const recordSessionCompleted = useCallback(
    (payload: SessionCompletedEvent['payload']) =>
      appendEvent({
        kind: 'session_completed',
        payload: {
          ...payload,
          durationMs: Math.max(0, Math.round(payload.durationMs)),
          plannedMinutes: Math.max(0, payload.plannedMinutes),
          blocksDone: Math.max(0, Math.round(payload.blocksDone)),
          blocksPlanned: Math.max(0, Math.round(payload.blocksPlanned)),
        },
      }),
    [appendEvent]
  );

  const recordCourseUnitCompleted = useCallback(
    (payload: CourseUnitCompletedEvent['payload']) =>
      appendEvent({
        kind: 'course_unit_completed',
        payload: {
          ...payload,
          durationMs: Math.max(0, Math.round(payload.durationMs)),
          practiceScore:
            payload.practiceScore !== undefined
              ? Math.min(1, Math.max(0, Number(payload.practiceScore.toFixed(3))))
              : undefined,
        },
      }),
    [appendEvent]
  );

  const recordNumberDrillAttempt = useCallback(
    (payload: NumberDrillAttemptEvent['payload']) =>
      appendEvent({
        kind: 'number_drill_attempt',
        payload: {
          ...payload,
          durationMs: Math.max(0, Math.round(payload.durationMs)),
        },
      }),
    [appendEvent]
  );

  const recordDictationAttempt = useCallback(
    (payload: DictationAttemptEvent['payload']) =>
      appendEvent({
        kind: 'dictation_attempt',
        payload: {
          ...payload,
          durationMs:
            payload.durationMs !== undefined ? Math.max(0, Math.round(payload.durationMs)) : undefined,
        },
      }),
    [appendEvent]
  );

  const saveImportedContent = useCallback(
    async (item: ContentItem, media?: MediaInput) => {
      const validated = validateContentItem(item);
      if (media) {
        await localDb.media.put({
          id: media.id,
          mimeType: media.mimeType,
          blob: media.blob,
          size: media.blob.size,
          synced: 0,
          syncStatus: 'pending',
          syncError: undefined,
          createdAt: new Date().toISOString(),
        });
      }
      await localDb.importedContents.put({
        id: validated.id,
        languageId: validated.languageId,
        title: validated.title,
        content: validated,
        synced: 0,
        syncStatus: 'pending',
        syncError: undefined,
        createdAt: validated.createdAt ?? new Date().toISOString(),
      });
      scheduleSyncRef.current();
    },
    []
  );

  const updateImportedContent = useCallback(
    (item: ContentItem) => saveImportedContent({ ...item, updatedAt: new Date().toISOString() }),
    [saveImportedContent]
  );

  const renameImportedContent = useCallback(
    async (contentId: string, newTitle: string) => {
      const trimmed = newTitle.trim();
      if (!trimmed) {
        throw new Error('El título no puede estar vacío.');
      }
      const existing = await localDb.importedContents.get(contentId);
      if (!existing) {
        throw new Error('No se encontró el texto importado.');
      }
      const updated = validateContentItem({
        ...existing.content,
        title: trimmed.slice(0, 300),
        updatedAt: new Date().toISOString(),
      });
      await localDb.importedContents.put({
        ...existing,
        title: updated.title,
        content: updated,
        synced: 0,
        syncStatus: 'pending',
        syncError: undefined,
      });
      scheduleSyncRef.current();
    },
    []
  );

  const deleteImportedContent = useCallback(async (contentId: string) => {
    const existing = await localDb.importedContents.get(contentId);
    await queueContentDelete(contentId, existing?.content.audioMediaId);
    scheduleSyncRef.current();
  }, []);

  const translateContentSentences = useCallback(
    async (
      contentId: string,
      sentenceIds?: string[],
      options?: { onSlow?: () => void }
    ): Promise<TranslateContentResult> => {
      const existing = await localDb.importedContents.get(contentId);
      if (!existing) {
        throw new Error('No se encontró el texto importado.');
      }
      const idFilter = sentenceIds ? new Set(sentenceIds) : null;
      const targets = existing.content.sentences.filter((sentence) => {
        if (!sentence.text.trim()) return false;
        if (idFilter) return idFilter.has(sentence.id);
        return !sentence.translationEs.trim();
      });

      if (targets.length === 0) {
        return { translatedCount: 0, provider: null };
      }

      const translationsById = new Map<string, string>();
      let lastProvider: FeedbackProvider | null = null;
      let slowNotified = false;
      const onSlowOnce = options?.onSlow
        ? () => {
            if (!slowNotified) {
              slowNotified = true;
              options.onSlow?.();
            }
          }
        : undefined;

      for (let i = 0; i < targets.length; i += TRANSLATE_BATCH_SIZE) {
        const batch = targets.slice(i, i + TRANSLATE_BATCH_SIZE);
        const res = await requestTranslation(
          {
            languageId: existing.content.languageId,
            targetLanguage: latest.current.preferences.explanationLanguage,
            sentences: batch.map((sentence) => sentence.text),
          },
          { onSlow: onSlowOnce }
        );
        lastProvider = res.provider;
        for (let j = 0; j < batch.length; j++) {
          const translated = res.translations[j];
          if (typeof translated === 'string' && translated.trim()) {
            translationsById.set(batch[j]!.id, translated.trim());
          }
        }
      }

      if (translationsById.size === 0) {
        return { translatedCount: 0, provider: lastProvider };
      }

      const updated = validateContentItem({
        ...existing.content,
        updatedAt: new Date().toISOString(),
        sentences: existing.content.sentences.map((sentence) => {
          const nextTranslation = translationsById.get(sentence.id);
          return nextTranslation !== undefined
            ? { ...sentence, translationEs: nextTranslation }
            : sentence;
        }),
      });

      await localDb.importedContents.put({
        ...existing,
        content: updated,
        synced: 0,
        syncStatus: 'pending',
        syncError: undefined,
      });
      scheduleSyncRef.current();
      return { translatedCount: translationsById.size, provider: lastProvider };
    },
    []
  );

  // Texts imported before unknown words were tagged: tag them again once so coverage is real.
  useEffect(() => {
    for (const row of importedRows) {
      const item = row.content;
      if (item.updatedAt || item.sourceType !== 'imported_article') continue;
      const rebuilt = pack.tokenizeImportedText(
        item.title,
        item.sentences.map((sentence) => sentence.text).join('\n\n'),
        {
          id: item.id,
          subtitleEs: item.subtitleEs,
          sourceUrl: item.sourceUrl,
          now: item.createdAt ? new Date(item.createdAt) : new Date(),
        }
      );
      void saveImportedContent({
        ...rebuilt,
        createdAt: item.createdAt ?? rebuilt.createdAt,
        updatedAt: new Date().toISOString(),
      });
    }
  }, [importedRows, pack, saveImportedContent]);

  const updatePreferences = useCallback(
    async (patch: Partial<LearnerPreferences>) => {
      const cleanPatch = clampPreferencesPatch(patch);
      const next = { ...latest.current.preferences, ...cleanPatch };
      setLocalPreferences(next);
      await saveStoredPreferences(next);

      const syncedPatch: Partial<SyncedPreferences> = {};
      for (const key of SYNCED_PREFERENCE_KEYS) {
        if (cleanPatch[key] !== undefined) {
          (syncedPatch as Record<string, unknown>)[key] = cleanPatch[key];
        }
      }
      if (Object.keys(syncedPatch).length > 0) {
        await appendEvent({ kind: 'preferences_updated', payload: { preferences: syncedPatch } });
      }
    },
    [appendEvent]
  );

  const dismissQuarantinedEvent = useCallback(async (eventId: string) => {
    await clearQuarantinedEvent(eventId);
  }, []);

  const retryFailedUpload = useCallback(
    async (kind: 'content' | 'media', id: string) => {
      await retryFailedUploadInDb(kind, id);
      await triggerSync();
    },
    [triggerSync]
  );

  const value: LearnerContextValue = {
    pack,
    nodeMap,
    allContents,
    importedContents,
    events,
    historyLoaded,
    now,
    preferences,
    projection,
    courseProgress,
    sessionPlan,
    rescuePlan,
    remainingNewToday,
    deviceId: deviceId || 'local',
    syncStatus,
    lastSyncError,
    pendingSyncCount,
    lastSyncedAt,
    quarantinedEvents,
    failedUploads,
    pendingFeedbackCount,
    feedbackQueueBusy,
    appendEvent,
    enrollNodes,
    completeContentWithImplicitExposures,
    recordSessionCompleted,
    recordCourseUnitCompleted,
    recordNumberDrillAttempt,
    recordDictationAttempt,
    saveImportedContent,
    updateImportedContent,
    renameImportedContent,
    deleteImportedContent,
    translateContentSentences,
    submitWriting,
    processFeedbackQueue,
    updatePreferences,
    dismissQuarantinedEvent,
    retryFailedUpload,
    triggerSync,
  };

  return (
    <LearnerContext.Provider value={value}>
      <PlaybackSpeedProvider rates={pack.speechConfig.defaultSpeeds}>{children}</PlaybackSpeedProvider>
    </LearnerContext.Provider>
  );
}

export function useLearner(): LearnerContextValue {
  const ctx = useContext(LearnerContext);
  if (!ctx) throw new Error('useLearner must be used within LearnerProvider');
  return ctx;
}
