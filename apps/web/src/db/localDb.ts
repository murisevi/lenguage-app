import Dexie, { type EntityTable } from 'dexie';
import {
  DEFAULT_LEARNER_PREFERENCES,
  type ContentItem,
  type LearnerPreferences,
  type LearningEvent,
} from '@lenguage/core';

export interface StoredEventRow {
  eventId: string;
  userId: string;
  languageId: string;
  deviceId: string;
  createdAt: string;
  seqServer?: number;
  kind: LearningEvent['kind'];
  payload: LearningEvent['payload'];
  /** 0 = local pending push, 1 = acknowledged by server */
  synced: 0 | 1;
}

export interface StoredImportedContentRow {
  id: string;
  languageId: string;
  title: string;
  content: ContentItem;
  synced: 0 | 1;
  createdAt: string;
}

export interface MetaRow {
  key: string;
  value: unknown;
}

class KlangLocalDb extends Dexie {
  events!: EntityTable<StoredEventRow, 'eventId'>;
  importedContents!: EntityTable<StoredImportedContentRow, 'id'>;
  meta!: EntityTable<MetaRow, 'key'>;

  constructor() {
    super('klang_local_first_v1');
    this.version(1).stores({
      events: 'eventId, [languageId+createdAt], synced, seqServer',
      importedContents: 'id, languageId, synced, createdAt',
      meta: 'key',
    });
  }
}

export const localDb = new KlangLocalDb();

export async function getOrCreateDeviceId(): Promise<string> {
  const existing = await localDb.meta.get('deviceId');
  if (existing && typeof existing.value === 'string') {
    return existing.value;
  }
  const isTouch = typeof navigator !== 'undefined' && navigator.maxTouchPoints > 1;
  const prefix = isTouch ? 'mobile' : 'desktop';
  const rand = Math.random().toString(36).slice(2, 10);
  const deviceId = `${prefix}-${rand}`;
  await localDb.meta.put({ key: 'deviceId', value: deviceId });
  return deviceId;
}

export async function getLastSeqServer(): Promise<number> {
  const row = await localDb.meta.get('lastSeqServer');
  return typeof row?.value === 'number' ? row.value : 0;
}

export async function setLastSeqServer(seq: number): Promise<void> {
  await localDb.meta.put({ key: 'lastSeqServer', value: seq });
}

export async function getStoredPreferences(): Promise<LearnerPreferences> {
  const row = await localDb.meta.get('preferences');
  if (row && typeof row.value === 'object' && row.value !== null) {
    return { ...DEFAULT_LEARNER_PREFERENCES, ...(row.value as Partial<LearnerPreferences>) };
  }
  return DEFAULT_LEARNER_PREFERENCES;
}

export async function saveStoredPreferences(prefs: LearnerPreferences): Promise<void> {
  await localDb.meta.put({ key: 'preferences', value: prefs });
}

export function rowToEvent(row: StoredEventRow): LearningEvent {
  return {
    eventId: row.eventId,
    userId: row.userId,
    languageId: row.languageId,
    deviceId: row.deviceId,
    createdAt: row.createdAt,
    seqServer: row.seqServer,
    kind: row.kind,
    payload: row.payload,
  } as LearningEvent;
}

export async function exportFullBackup(): Promise<string> {
  const events = (await localDb.events.toArray()).map(rowToEvent);
  const imported = (await localDb.importedContents.toArray()).map((r) => r.content);
  const preferences = await getStoredPreferences();
  return JSON.stringify(
    {
      format: 'klang-backup-v1',
      exportedAt: new Date().toISOString(),
      preferences,
      events,
      importedContents: imported,
    },
    null,
    2
  );
}

export async function importFullBackup(jsonText: string): Promise<{ eventsAdded: number; contentsAdded: number }> {
  const parsed = JSON.parse(jsonText) as {
    events?: LearningEvent[];
    importedContents?: ContentItem[];
    preferences?: Partial<LearnerPreferences>;
  };

  let eventsAdded = 0;
  let contentsAdded = 0;

  if (Array.isArray(parsed.events)) {
    for (const ev of parsed.events) {
      if (!ev.eventId || !ev.kind) continue;
      const exists = await localDb.events.get(ev.eventId);
      if (!exists) {
        await localDb.events.put({
          eventId: ev.eventId,
          userId: ev.userId,
          languageId: ev.languageId,
          deviceId: ev.deviceId,
          createdAt: ev.createdAt,
          seqServer: ev.seqServer,
          kind: ev.kind,
          payload: ev.payload,
          synced: 0,
        });
        eventsAdded += 1;
      }
    }
  }

  if (Array.isArray(parsed.importedContents)) {
    for (const item of parsed.importedContents) {
      if (!item.id || !item.title) continue;
      const exists = await localDb.importedContents.get(item.id);
      if (!exists) {
        await localDb.importedContents.put({
          id: item.id,
          languageId: item.languageId,
          title: item.title,
          content: item,
          synced: 0,
          createdAt: item.createdAt ?? new Date().toISOString(),
        });
        contentsAdded += 1;
      }
    }
  }

  if (parsed.preferences) {
    const current = await getStoredPreferences();
    await saveStoredPreferences({ ...current, ...parsed.preferences });
  }

  return { eventsAdded, contentsAdded };
}
