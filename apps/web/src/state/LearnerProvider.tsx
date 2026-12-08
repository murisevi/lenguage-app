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
  isLearnerDefinedNodeId,
  learnerDefinedSurface,
  planDailySession,
  projectLearnerState,
  type CardEnrollmentSource,
  type ContentItem,
  type DailySessionPlan,
  type KnowledgeNode,
  type LanguagePack,
  type LearnerPreferences,
  type LearnerProjection,
  type LearningEvent,
  type NodeId,
  type SrsSkill,
  type WritingFeedback,
} from '@lenguage/core';
import { danishPack } from '@lenguage/lang-da';
import { recordedPairs } from '../audio/minimalPairs.ts';
import { PlaybackSpeedProvider } from '../audio/PlaybackSpeedProvider.tsx';
import {
  getOrCreateDeviceId,
  getStoredPreferences,
  localDb,
  rowToEvent,
  saveStoredPreferences,
  type StoredEventRow,
  type StoredImportedContentRow,
} from '../db/localDb.ts';
import { requestWritingFeedback, syncWithServer, type SyncState } from '../sync/syncEngine.ts';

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

interface LearnerContextValue {
  pack: LanguagePack;
  nodeMap: Map<NodeId, KnowledgeNode>;
  allContents: ContentItem[];
  importedContents: ContentItem[];
  events: LearningEvent[];
  /** False until the local history and preferences have been read from the device. */
  historyLoaded: boolean;
  preferences: LearnerPreferences;
  projection: LearnerProjection;
  sessionPlan: DailySessionPlan;
  rescuePlan: DailySessionPlan;
  deviceId: string;
  syncStatus: SyncState;
  pendingSyncCount: number;
  lastSyncedAt: string | null;
  /** Submissions still waiting for a correction that this device will request. */
  pendingFeedbackCount: number;
  feedbackQueueBusy: boolean;

  appendEvent: (ev: NewEventInput) => Promise<string>;
  enrollNodes: (nodeIds: NodeId[], skill?: SrsSkill, source?: CardEnrollmentSource) => Promise<void>;
  completeContentWithImplicitExposures: (options: {
    content: ContentItem;
    mode: 'input' | 'fluency' | 'shadowing';
    durationMs: number;
    lookedUpNodeIds: Set<NodeId>;
  }) => Promise<{ implicitCount: number }>;
  saveImportedContent: (item: ContentItem, media?: MediaInput) => Promise<void>;
  /** Saves an edit (e.g. sentence timings); the newest copy wins on other devices. */
  updateImportedContent: (item: ContentItem) => Promise<void>;
  submitWriting: (input: WritingSubmissionInput) => Promise<{ submissionId: string; feedback: WritingFeedback | null }>;
  processFeedbackQueue: () => Promise<number>;
  updatePreferences: (patch: Partial<LearnerPreferences>) => Promise<void>;
  triggerSync: () => Promise<void>;
}

const LearnerContext = createContext<LearnerContextValue | null>(null);
const NO_EVENT_ROWS: StoredEventRow[] = [];
const NO_IMPORTED_ROWS: StoredImportedContentRow[] = [];

function contentContext(content: ContentItem | undefined): string | undefined {
  if (!content) return undefined;
  const text = content.sentences.map((sentence) => sentence.text).join(' ');
  return text.length > MAX_CONTEXT_CHARS ? `${text.slice(0, MAX_CONTEXT_CHARS)}…` : text;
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

  const [deviceId, setDeviceId] = useState<string>('local');
  const [preferences, setPreferences] = useState<LearnerPreferences>(DEFAULT_LEARNER_PREFERENCES);
  const [preferencesLoaded, setPreferencesLoaded] = useState(false);
  const [syncStatus, setSyncStatus] = useState<SyncState>('idle');
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [feedbackQueueBusy, setFeedbackQueueBusy] = useState(false);
  const syncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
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

  // Initialize deviceId, stored preferences, and request persistent storage on iOS/desktop
  useEffect(() => {
    void getOrCreateDeviceId().then(setDeviceId);
    void getStoredPreferences().then((stored) => {
      setPreferences(stored);
      setPreferencesLoaded(true);
    });
    if (navigator.storage && typeof navigator.storage.persist === 'function') {
      void navigator.storage.persist();
    }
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
  const eventRows = loadedEventRows ?? NO_EVENT_ROWS;
  const importedRows = loadedImportedRows ?? NO_IMPORTED_ROWS;
  const historyLoaded = loadedEventRows !== undefined && loadedImportedRows !== undefined && preferencesLoaded;

  const pendingSyncCount = useMemo(
    () => eventRows.filter((r) => r.synced === 0).length + importedRows.filter((r) => r.synced === 0).length,
    [eventRows, importedRows]
  );

  const events = useMemo(() => eventRows.map(rowToEvent), [eventRows]);
  const importedContents = useMemo(
    () => importedRows.map((r) => r.content).sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? '')),
    [importedRows]
  );
  const allContents = useMemo(
    () => [...pack.seedContents, ...importedContents],
    [pack.seedContents, importedContents]
  );

  const projection = useMemo(
    () => projectLearnerState(events, preferences),
    [events, preferences]
  );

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

  const sessionPlan = useMemo(
    () =>
      planDailySession({
        projection,
        pack: sessionPack,
        importedContents,
        prefs: preferences,
        mode: 'standard',
      }),
    [projection, sessionPack, importedContents, preferences]
  );

  const rescuePlan = useMemo(
    () =>
      planDailySession({
        projection,
        pack: sessionPack,
        importedContents,
        prefs: preferences,
        mode: 'rescue_2min',
      }),
    [projection, sessionPack, importedContents, preferences]
  );

  const appendEvent = useCallback(
    async (ev: NewEventInput) => {
      const eventId = createEventId();
      await localDb.events.put({
        eventId,
        userId: 'personal-default',
        languageId: pack.id,
        deviceId,
        createdAt: new Date().toISOString(),
        kind: ev.kind,
        payload: ev.payload,
        synced: 0,
      });
      scheduleSyncRef.current();
      return eventId;
    },
    [deviceId, pack.id]
  );

  // ==========================================================================
  // Writing feedback queue: a submission is stored first, then corrected now or after reconnecting.
  // ==========================================================================
  const inFlight = useRef(new Set<string>());
  const queueRunning = useRef(false);
  // Bumped when a submission leaves `inFlight`, so the pending count is recomputed.
  const [inFlightVersion, setInFlightVersion] = useState(0);
  const latest = useRef({ projection, allContents, deviceId, preferences });
  latest.current = { projection, allContents, deviceId, preferences };

  const isQueuedHere = useCallback((submission: LearnerProjection['productionSubmissions'][number], now: number) =>
    submission.status === 'pending' &&
    !inFlight.current.has(submission.eventId) &&
    (submission.deviceId === latest.current.deviceId || now - Date.parse(submission.createdAt) > QUEUE_HANDOFF_MS),
  []);

  const pendingFeedbackCount = useMemo(() => {
    const now = Date.now();
    return projection.productionSubmissions.filter((submission) => isQueuedHere(submission, now)).length;
  }, [projection.productionSubmissions, deviceId, isQueuedHere, inFlightVersion]);

  const processFeedbackQueue = useCallback(async () => {
    if (queueRunning.current || (typeof navigator !== 'undefined' && !navigator.onLine)) return 0;
    queueRunning.current = true;
    setFeedbackQueueBusy(true);
    let corrected = 0;
    try {
      const now = Date.now();
      const queue = latest.current.projection.productionSubmissions.filter((submission) => isQueuedHere(submission, now)).reverse();
      for (const submission of queue.slice(0, 10)) {
        inFlight.current.add(submission.eventId);
        try {
          const content = submission.contentId
            ? latest.current.allContents.find((item) => item.id === submission.contentId)
            : undefined;
          const feedback = await requestWritingFeedback({
            languageId: pack.id,
            explanationLanguage: latest.current.preferences.explanationLanguage,
            prompt: submission.prompt,
            contextText: contentContext(content),
            learnerResponse: submission.responseText,
          });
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
    }
    return corrected;
  }, [appendEvent, isQueuedHere, pack.id]);

  const submitWriting = useCallback(
    async ({ prompt, responseText, contentId, durationMs }: WritingSubmissionInput) => {
      const submissionId = await appendEvent({
        kind: 'production_submission',
        payload: { contentId, prompt, responseText, durationMs: Math.max(0, Math.round(durationMs)) },
      });
      inFlight.current.add(submissionId);
      try {
        const content = contentId ? latest.current.allContents.find((item) => item.id === contentId) : undefined;
        const feedback = await requestWritingFeedback({
          languageId: pack.id,
          explanationLanguage: latest.current.preferences.explanationLanguage,
          prompt,
          contextText: contentContext(content),
          learnerResponse: responseText,
        });
        if (feedback) await appendEvent({ kind: 'production_feedback', payload: { submissionId, feedback } });
        return { submissionId, feedback };
      } finally {
        inFlight.current.delete(submissionId);
        setInFlightVersion((version) => version + 1);
      }
    },
    [appendEvent, pack.id]
  );

  const triggerSync = useCallback(async () => {
    setSyncStatus('syncing');
    const res = await syncWithServer(pack.id);
    setSyncStatus(res.status);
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

  // Submissions written offline on this device are corrected as soon as the history is loaded.
  useEffect(() => {
    if (deviceId !== 'local' && pendingFeedbackCount > 0) void processFeedbackQueue();
  }, [deviceId, pendingFeedbackCount, processFeedbackQueue]);

  const enrollNodes = useCallback(
    async (
      nodeIds: NodeId[],
      skill: SrsSkill = 'listening_meaning',
      source: CardEnrollmentSource = 'seed'
    ) => {
      const nowIso = new Date().toISOString();
      const rows = nodeIds.map((nodeId) => ({
        eventId: createEventId(),
        userId: 'personal-default',
        languageId: pack.id,
        deviceId,
        createdAt: nowIso,
        kind: 'card_enrolled' as const,
        payload: { nodeId, skill, source },
        synced: 0 as const,
      }));
      await localDb.events.bulkPut(rows);
      scheduleSyncRef.current();
    },
    [deviceId, pack.id]
  );

  const completeContentWithImplicitExposures = useCallback(
    async ({
      content,
      mode,
      durationMs,
      lookedUpNodeIds,
    }: {
      content: ContentItem;
      mode: 'input' | 'fluency' | 'shadowing';
      durationMs: number;
      lookedUpNodeIds: Set<NodeId>;
    }) => {
      const uniqueNodes = new Set<NodeId>();
      for (const s of content.sentences) {
        for (const tok of s.tokens) {
          if (tok.nodeId) uniqueNodes.add(tok.nodeId);
          for (const mweId of tok.mweIds ?? []) uniqueNodes.add(mweId);
        }
      }

      const nowIso = new Date().toISOString();
      const rows = [
        {
          eventId: createEventId(),
          userId: 'personal-default',
          languageId: pack.id,
          deviceId,
          createdAt: nowIso,
          kind: 'content_completed' as const,
          payload: { contentId: content.id, mode, durationMs },
          synced: 0 as const,
        },
        ...[...uniqueNodes].map((nodeId) => ({
          eventId: createEventId(),
          userId: 'personal-default',
          languageId: pack.id,
          deviceId,
          createdAt: nowIso,
          kind: 'implicit_exposure' as const,
          payload: {
            nodeId,
            contentId: content.id,
            mode: mode === 'input' ? ('read' as const) : ('listen' as const),
            lookedUp: lookedUpNodeIds.has(nodeId),
          },
          synced: 0 as const,
        })),
      ];

      await localDb.events.bulkPut(rows);
      scheduleSyncRef.current();
      return { implicitCount: uniqueNodes.size };
    },
    [deviceId, pack.id]
  );

  const saveImportedContent = useCallback(
    async (item: ContentItem, media?: MediaInput) => {
      if (media) {
        await localDb.media.put({
          id: media.id,
          mimeType: media.mimeType,
          blob: media.blob,
          size: media.blob.size,
          synced: 0,
          createdAt: new Date().toISOString(),
        });
      }
      await localDb.importedContents.put({
        id: item.id,
        languageId: item.languageId,
        title: item.title,
        content: item,
        synced: 0,
        createdAt: item.createdAt ?? new Date().toISOString(),
      });
      scheduleSyncRef.current();
    },
    []
  );

  const updateImportedContent = useCallback(
    (item: ContentItem) => saveImportedContent({ ...item, updatedAt: new Date().toISOString() }),
    [saveImportedContent]
  );

  // Texts imported before unknown words were tagged: tag them again once so coverage is real.
  useEffect(() => {
    for (const row of importedRows) {
      const item = row.content;
      if (item.updatedAt || item.sourceType !== 'imported_article') continue;
      const rebuilt = pack.tokenizeImportedText(item.title, item.sentences.map((sentence) => sentence.text).join('\n\n'), {
        id: item.id,
        subtitleEs: item.subtitleEs,
        sourceUrl: item.sourceUrl,
        now: item.createdAt ? new Date(item.createdAt) : new Date(),
      });
      void saveImportedContent({ ...rebuilt, createdAt: item.createdAt ?? rebuilt.createdAt, updatedAt: new Date().toISOString() });
    }
  }, [importedRows, pack, saveImportedContent]);

  const updatePreferences = useCallback(async (patch: Partial<LearnerPreferences>) => {
    setPreferences((prev) => {
      const next = { ...prev, ...patch };
      void saveStoredPreferences(next);
      return next;
    });
  }, []);

  const value: LearnerContextValue = {
    pack,
    nodeMap,
    allContents,
    importedContents,
    events,
    historyLoaded,
    preferences,
    projection,
    sessionPlan,
    rescuePlan,
    deviceId,
    syncStatus,
    pendingSyncCount,
    lastSyncedAt,
    pendingFeedbackCount,
    feedbackQueueBusy,
    appendEvent,
    enrollNodes,
    completeContentWithImplicitExposures,
    saveImportedContent,
    updateImportedContent,
    submitWriting,
    processFeedbackQueue,
    updatePreferences,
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
