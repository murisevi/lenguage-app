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
  planDailySession,
  projectLearnerState,
  type ContentItem,
  type DailySessionPlan,
  type KnowledgeNode,
  type LanguagePack,
  type LearnerPreferences,
  type LearnerProjection,
  type LearningEvent,
  type NodeId,
  type SrsSkill,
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
} from '../db/localDb.ts';
import { syncWithServer, type SyncState } from '../sync/syncEngine.ts';

export const LANGUAGE_PACKS: Record<string, LanguagePack> = {
  'da-DK': danishPack,
};

type NewEventInput =
  | { kind: 'card_enrolled'; payload: Extract<LearningEvent, { kind: 'card_enrolled' }>['payload'] }
  | { kind: 'recall_review'; payload: Extract<LearningEvent, { kind: 'recall_review' }>['payload'] }
  | {
      kind: 'implicit_exposure';
      payload: Extract<LearningEvent, { kind: 'implicit_exposure' }>['payload'];
    }
  | { kind: 'node_lookup'; payload: Extract<LearningEvent, { kind: 'node_lookup' }>['payload'] }
  | {
      kind: 'node_marked_known';
      payload: Extract<LearningEvent, { kind: 'node_marked_known' }>['payload'];
    }
  | {
      kind: 'perception_trial';
      payload: Extract<LearningEvent, { kind: 'perception_trial' }>['payload'];
    }
  | { kind: 'dictation_attempt'; payload: Extract<LearningEvent, { kind: 'dictation_attempt' }>['payload'] }
  | {
      kind: 'content_completed';
      payload: Extract<LearningEvent, { kind: 'content_completed' }>['payload'];
    }
  | {
      kind: 'production_submission';
      payload: Extract<LearningEvent, { kind: 'production_submission' }>['payload'];
    }
  | {
      kind: 'external_input';
      payload: Extract<LearningEvent, { kind: 'external_input' }>['payload'];
    };

interface LearnerContextValue {
  pack: LanguagePack;
  nodeMap: Map<NodeId, KnowledgeNode>;
  allContents: ContentItem[];
  importedContents: ContentItem[];
  events: LearningEvent[];
  preferences: LearnerPreferences;
  projection: LearnerProjection;
  sessionPlan: DailySessionPlan;
  rescuePlan: DailySessionPlan;
  deviceId: string;
  syncStatus: SyncState;
  pendingSyncCount: number;
  lastSyncedAt: string | null;

  appendEvent: (ev: NewEventInput) => Promise<void>;
  enrollNodes: (nodeIds: NodeId[], skill?: SrsSkill, source?: 'seed' | 'lookup' | 'import') => Promise<void>;
  completeContentWithImplicitExposures: (options: {
    content: ContentItem;
    mode: 'input' | 'fluency' | 'shadowing';
    durationMs: number;
    lookedUpNodeIds: Set<NodeId>;
  }) => Promise<{ implicitCount: number }>;
  importText: (title: string, rawText: string, subtitleEs?: string, sourceUrl?: string) => Promise<ContentItem>;
  updatePreferences: (patch: Partial<LearnerPreferences>) => Promise<void>;
  triggerSync: () => Promise<void>;
}

const LearnerContext = createContext<LearnerContextValue | null>(null);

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
  const [syncStatus, setSyncStatus] = useState<SyncState>('idle');
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const syncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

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
    void getStoredPreferences().then(setPreferences);
    if (navigator.storage && typeof navigator.storage.persist === 'function') {
      void navigator.storage.persist();
    }
  }, []);

  const eventRows = useLiveQuery(
    () => localDb.events.where('languageId').equals(pack.id).toArray(),
    [pack.id],
    []
  );

  const importedRows = useLiveQuery(
    () => localDb.importedContents.where('languageId').equals(pack.id).toArray(),
    [pack.id],
    []
  );

  const pendingSyncCount = useMemo(
    () => eventRows.filter((r) => r.synced === 0).length + importedRows.filter((r) => r.synced === 0).length,
    [eventRows, importedRows]
  );

  const events = useMemo(() => eventRows.map(rowToEvent), [eventRows]);
  const importedContents = useMemo(() => importedRows.map((r) => r.content), [importedRows]);
  const allContents = useMemo(
    () => [...pack.seedContents, ...importedContents],
    [pack.seedContents, importedContents]
  );

  const nodeMap = useMemo(() => {
    const map = new Map<NodeId, KnowledgeNode>();
    for (const node of pack.nodes) {
      map.set(node.id, node);
    }
    return map;
  }, [pack.nodes]);

  const projection = useMemo(
    () => projectLearnerState(events, preferences),
    [events, preferences]
  );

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

  const triggerSync = useCallback(async () => {
    setSyncStatus('syncing');
    const res = await syncWithServer(pack.id);
    setSyncStatus(res.status);
    if (res.status === 'synced') {
      setLastSyncedAt(new Date().toISOString());
    }
  }, [pack.id]);

  const scheduleSync = useCallback(() => {
    if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
    syncTimerRef.current = setTimeout(() => {
      void triggerSync();
    }, 1500);
  }, [triggerSync]);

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
      scheduleSync();
    },
    [deviceId, pack.id, scheduleSync]
  );

  const enrollNodes = useCallback(
    async (
      nodeIds: NodeId[],
      skill: SrsSkill = 'listening_meaning',
      source: 'seed' | 'lookup' | 'import' = 'seed'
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
      scheduleSync();
    },
    [deviceId, pack.id, scheduleSync]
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
      scheduleSync();
      return { implicitCount: uniqueNodes.size };
    },
    [deviceId, pack.id, scheduleSync]
  );

  const importText = useCallback(
    async (title: string, rawText: string, subtitleEs?: string, sourceUrl?: string) => {
      const item = pack.tokenizeImportedText(title, rawText, { subtitleEs, sourceUrl });
      await localDb.importedContents.put({
        id: item.id,
        languageId: pack.id,
        title: item.title,
        content: item,
        synced: 0,
        createdAt: item.createdAt ?? new Date().toISOString(),
      });
      scheduleSync();
      return item;
    },
    [pack, scheduleSync]
  );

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
    preferences,
    projection,
    sessionPlan,
    rescuePlan,
    deviceId,
    syncStatus,
    pendingSyncCount,
    lastSyncedAt,
    appendEvent,
    enrollNodes,
    completeContentWithImplicitExposures,
    importText,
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
