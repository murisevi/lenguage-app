import Dexie, { type EntityTable } from 'dexie';
import {
  DEFAULT_LEARNER_PREFERENCES,
  type ContentItem,
  type LearnerPreferences,
  type LearningEvent,
  type TutorExplanation,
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

/** Audio of imported content. Uploaded once (`synced`), downloaded and kept on other devices. */
export interface StoredMediaRow {
  id: string;
  mimeType: string;
  blob: Blob;
  size: number;
  synced: 0 | 1;
  createdAt: string;
}

/** Tutor answers from a language model, kept so the same question works offline. */
export interface StoredTutorAnswerRow {
  key: string;
  answer: TutorExplanation;
  createdAt: string;
}

export interface MetaRow {
  key: string;
  value: unknown;
}

class KlangLocalDb extends Dexie {
  events!: EntityTable<StoredEventRow, 'eventId'>;
  importedContents!: EntityTable<StoredImportedContentRow, 'id'>;
  media!: EntityTable<StoredMediaRow, 'id'>;
  tutorAnswers!: EntityTable<StoredTutorAnswerRow, 'key'>;
  meta!: EntityTable<MetaRow, 'key'>;

  constructor() {
    super('klang_local_first_v1');
    this.version(1).stores({
      events: 'eventId, [languageId+createdAt], synced, seqServer',
      importedContents: 'id, languageId, synced, createdAt',
      meta: 'key',
    });
    // Version 2 adds two tables; the existing ones keep their indexes.
    this.version(2).stores({
      media: 'id, synced',
      tutorAnswers: 'key',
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

/**
 * Pull cursor per language. Older installs kept one shared cursor; it is still valid for the
 * language that was being studied, so it seeds the per-language key on first use.
 */
export async function getLastSeqServer(languageId: string): Promise<number> {
  const row = (await localDb.meta.get(`lastSeqServer:${languageId}`)) ?? (await localDb.meta.get('lastSeqServer'));
  return typeof row?.value === 'number' ? row.value : 0;
}

export async function setLastSeqServer(languageId: string, seq: number): Promise<void> {
  await localDb.meta.put({ key: `lastSeqServer:${languageId}`, value: seq });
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

export function eventToRow(event: LearningEvent, synced: 0 | 1): StoredEventRow {
  return {
    eventId: event.eventId,
    userId: event.userId,
    languageId: event.languageId,
    deviceId: event.deviceId,
    createdAt: event.createdAt,
    seqServer: event.seqServer,
    kind: event.kind,
    payload: event.payload,
    synced,
  };
}

/** Events that are not stored yet, looked up in one query. */
export async function filterNewEvents(events: readonly LearningEvent[]): Promise<LearningEvent[]> {
  const existing = await localDb.events.bulkGet(events.map((event) => event.eventId));
  return events.filter((_, index) => !existing[index]);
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
      // Audio of imported content is not included: it stays on the server and on each device.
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
    const valid = parsed.events.filter((ev) => ev?.eventId && ev.kind);
    const fresh = await filterNewEvents(valid);
    await localDb.events.bulkPut(fresh.map((ev) => eventToRow(ev, 0)));
    eventsAdded = fresh.length;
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
