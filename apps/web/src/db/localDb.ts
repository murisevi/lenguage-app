import Dexie, { type EntityTable } from 'dexie';
import {
  ContentItemSchema,
  DEFAULT_LEARNER_PREFERENCES,
  LearnerPreferencesSchema,
  LearningEventSchema,
  MediaIdSchema,
  type ContentItem,
  type LearnerPreferences,
  type LearningEvent,
  type TutorExplanation,
} from '@lenguage/core';
import { hasLearnerText, withoutLearnerText } from '../sync/privateText.ts';

export type SyncRecordStatus = 'pending' | 'synced' | 'error';

export interface StoredEventRow {
  eventId: string;
  userId: string;
  languageId: string;
  deviceId: string;
  createdAt: string;
  seqServer?: number;
  kind: LearningEvent['kind'];
  payload: LearningEvent['payload'];
  /** 0 = local pending push, 1 = acknowledged by server, -1 = quarantined (rejected), 2 = never leaves this device */
  synced: 0 | 1 | -1 | 2;
  /** Written in «Solo local»: the learner's text is never pushed, not even after changing the mode. */
  privateText?: boolean;
  quarantined?: boolean;
  syncError?: string;
}

export interface StoredImportedContentRow {
  id: string;
  languageId: string;
  title: string;
  content: ContentItem;
  /** 0 = pending upload, 1 = synced, -1 = rejected by server (4xx, no auto-retry) */
  synced: 0 | 1 | -1;
  syncStatus?: SyncRecordStatus;
  syncError?: string;
  createdAt: string;
  /** Restored from a backup and not uploaded yet: the upload also undoes an earlier deletion. */
  restored?: boolean;
}

/** Audio of imported content. Uploaded once (`synced`), downloaded and kept on other devices. */
export interface StoredMediaRow {
  id: string;
  mimeType: string;
  blob: Blob;
  size: number;
  /** 0 = pending upload, 1 = synced, -1 = rejected by server (4xx, no auto-retry) */
  synced: 0 | 1 | -1;
  syncStatus?: SyncRecordStatus;
  syncError?: string;
  createdAt: string;
}

/** Pending offline deletions of imported content to be synced with DELETE /api/contents/:id. */
export interface PendingContentDeleteRow {
  contentId: string;
  audioMediaId?: string;
  deletedAt: string;
  syncStatus?: SyncRecordStatus;
  syncError?: string;
}

/** Tutor answers from a language model, kept so the same question works offline. */
export interface StoredTutorAnswerRow {
  key: string;
  answer: TutorExplanation;
  createdAt: string;
}

/** Local-only voice take saved by explicit learner decision. Never synced or uploaded. */
export type PronunciationFocus = 'rhythm' | 'stod' | 'vowel' | 'soft_d';

export interface StoredTakeRow {
  id: string;
  contentId: string;
  sentenceId: string;
  focus: PronunciationFocus;
  mimeType: string;
  blob: Blob;
  createdAt: string;
}

export interface MetaRow {
  key: string;
  value: unknown;
}

export interface QuarantinedEventInfo {
  eventId: string;
  kind: string;
  createdAt: string;
  reason: string;
}

export interface FailedUploadInfo {
  kind: 'content' | 'media';
  id: string;
  title: string;
  reason: string;
}

export interface ImportBackupReport {
  importedEvents: number;
  skippedEvents: number;
  importedContents: number;
  skippedContents: number;
  preferencesApplied: boolean;
  warnings: string[];
  /** Backward-compatible aliases for existing UI callers. */
  eventsAdded: number;
  contentsAdded: number;
}

export interface LocalCollectionLike<T> {
  toArray(): PromiseLike<T[]>;
  count(): PromiseLike<number>;
  limit(n: number): { toArray(): PromiseLike<T[]> };
  filter(fn: (item: T) => boolean): {
    modify(changes: Partial<T>): PromiseLike<number>;
    toArray(): PromiseLike<T[]>;
  };
}

export interface LocalTableLike<T, K> {
  get(key: K): PromiseLike<T | undefined>;
  put(item: T): PromiseLike<unknown>;
  bulkGet(keys: readonly K[]): PromiseLike<(T | undefined)[]>;
  bulkPut(items: readonly T[]): PromiseLike<unknown>;
  update(key: K, changes: Partial<T>): PromiseLike<unknown>;
  delete(key: K): PromiseLike<unknown>;
  toArray(): PromiseLike<T[]>;
  where(index: string): {
    equals(value: string | number): LocalCollectionLike<T>;
  };
}

export interface LocalDbLike {
  events: LocalTableLike<StoredEventRow, string>;
  importedContents: LocalTableLike<StoredImportedContentRow, string>;
  media: LocalTableLike<StoredMediaRow, string>;
  pendingDeletes: LocalTableLike<PendingContentDeleteRow, string>;
  takes?: LocalTableLike<StoredTakeRow, string>;
  meta: LocalTableLike<MetaRow, string>;
  transaction?<R>(mode: 'rw' | 'r', ...args: unknown[]): PromiseLike<R>;
}

class KlangLocalDb extends Dexie {
  events!: EntityTable<StoredEventRow, 'eventId'>;
  importedContents!: EntityTable<StoredImportedContentRow, 'id'>;
  media!: EntityTable<StoredMediaRow, 'id'>;
  pendingDeletes!: EntityTable<PendingContentDeleteRow, 'contentId'>;
  tutorAnswers!: EntityTable<StoredTutorAnswerRow, 'key'>;
  takes!: EntityTable<StoredTakeRow, 'id'>;
  meta!: EntityTable<MetaRow, 'key'>;

  constructor() {
    super('klang_local_first_v1');
    this.version(1).stores({
      events: 'eventId, [languageId+createdAt], synced, seqServer',
      importedContents: 'id, languageId, synced, createdAt',
      meta: 'key',
    });
    // Version 2 adds media and tutor answer cache; existing tables keep their indexes.
    this.version(2).stores({
      media: 'id, synced',
      tutorAnswers: 'key',
    });
    // Version 3 adds offline deletion queue for imported content.
    this.version(3).stores({
      pendingDeletes: 'contentId, deletedAt',
    });
    // Version 4 adds device-only pronunciation takes (never synced).
    this.version(4).stores({
      takes: 'id, sentenceId, contentId, createdAt',
    });
  }
}

export const localDb = new KlangLocalDb();

const MAX_IMPORT_WARNINGS = 25;

function formatZodIssues(issues: readonly { path: (string | number)[]; message: string }[]): string {
  return issues
    .slice(0, 3)
    .map((issue) => (issue.path.length ? `${issue.path.join('.')}: ${issue.message}` : issue.message))
    .join('; ');
}

/** Validates a learning event against the shared Zod schema before writing to IndexedDB. */
export function validateLearningEvent(event: unknown): LearningEvent {
  const parsed = LearningEventSchema.safeParse(event);
  if (!parsed.success) {
    const kind = typeof event === 'object' && event !== null && 'kind' in event ? String((event as { kind: unknown }).kind) : 'unknown';
    throw new Error(`Evento inválido (${kind}): ${formatZodIssues(parsed.error.issues)}`);
  }
  return parsed.data;
}

/** Validates an imported content item against the shared Zod schema before writing to IndexedDB. */
export function validateContentItem(item: unknown): ContentItem {
  const parsed = ContentItemSchema.safeParse(item);
  if (!parsed.success) {
    throw new Error(`Contenido importado inválido: ${formatZodIssues(parsed.error.issues)}`);
  }
  return parsed.data;
}

export async function getOrCreateDeviceId(db: LocalDbLike = localDb): Promise<string> {
  const existing = await db.meta.get('deviceId');
  if (existing && typeof existing.value === 'string' && existing.value.length >= 2) {
    return existing.value;
  }
  const isTouch = typeof navigator !== 'undefined' && navigator.maxTouchPoints > 1;
  const prefix = isTouch ? 'mobile' : 'desktop';
  const rand = Math.random().toString(36).slice(2, 10);
  const deviceId = `${prefix}-${rand}`;
  await db.meta.put({ key: 'deviceId', value: deviceId });
  return deviceId;
}

/**
 * Pull cursor per language. Older installs kept one shared cursor; it is still valid for the
 * language that was being studied, so it seeds the per-language key on first use.
 */
export async function getLastSeqServer(languageId: string, db: LocalDbLike = localDb): Promise<number> {
  const row = (await db.meta.get(`lastSeqServer:${languageId}`)) ?? (await db.meta.get('lastSeqServer'));
  return typeof row?.value === 'number' ? row.value : 0;
}

export async function setLastSeqServer(languageId: string, seq: number, db: LocalDbLike = localDb): Promise<void> {
  await db.meta.put({ key: `lastSeqServer:${languageId}`, value: seq });
}

export async function getStoredPreferences(db: LocalDbLike = localDb): Promise<LearnerPreferences> {
  const row = await db.meta.get('preferences');
  if (row && typeof row.value === 'object' && row.value !== null) {
    const parsed = LearnerPreferencesSchema.partial().safeParse(row.value);
    if (parsed.success) {
      return { ...DEFAULT_LEARNER_PREFERENCES, ...parsed.data };
    }
    return { ...DEFAULT_LEARNER_PREFERENCES, ...(row.value as Partial<LearnerPreferences>) };
  }
  return DEFAULT_LEARNER_PREFERENCES;
}

export async function saveStoredPreferences(prefs: LearnerPreferences, db: LocalDbLike = localDb): Promise<void> {
  await db.meta.put({ key: 'preferences', value: prefs });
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

export function eventToRow(event: LearningEvent, synced: StoredEventRow['synced']): StoredEventRow {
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

/** Marks a pending row so the sync leaves the learner's text out (or skips the whole event). */
export function asPrivateRow(row: StoredEventRow): StoredEventRow {
  return { ...row, privateText: true, synced: withoutLearnerText(rowToEvent(row)) ? row.synced : 2 };
}

/** Corrections and rewrites of a private text are private too, whatever the current mode is. */
async function belongsToPrivateText(event: LearningEvent, db: LocalDbLike): Promise<boolean> {
  if (event.kind !== 'production_feedback' && event.kind !== 'production_rewrite') return false;
  return Boolean((await db.events.get(event.payload.submissionId))?.privateText);
}

/**
 * Validates and stores a single learning event so malformed payloads never poison IndexedDB.
 * With `localOnly`, the sentences it carries stay on this device.
 */
export async function putValidatedEvent(
  event: LearningEvent,
  synced: 0 | 1 = 0,
  db: LocalDbLike = localDb,
  { localOnly = false }: { localOnly?: boolean } = {}
): Promise<StoredEventRow> {
  const valid = validateLearningEvent(event);
  const plain = eventToRow(valid, synced);
  const isPrivate = hasLearnerText(valid) && (localOnly || (await belongsToPrivateText(valid, db)));
  const row = isPrivate ? asPrivateRow(plain) : plain;
  await db.events.put(row);
  return row;
}

/** Validates every event before writing any of them to IndexedDB. */
export async function putValidatedEvents(
  events: readonly LearningEvent[],
  synced: 0 | 1 = 0,
  db: LocalDbLike = localDb
): Promise<StoredEventRow[]> {
  if (!events.length) return [];
  const rows = events.map((event) => eventToRow(validateLearningEvent(event), synced));
  await db.events.bulkPut(rows);
  return rows;
}

/** Marks rejected events as quarantined so they are excluded from future sync pushes and surfaced in Progress. */
export async function quarantineEvents(
  rejected: readonly { eventId: string; reason: string }[],
  db: LocalDbLike = localDb
): Promise<void> {
  for (const item of rejected) {
    await db.events.update(item.eventId, {
      synced: -1,
      quarantined: true,
      syncError: item.reason || 'Evento rechazado por el servidor',
    });
  }
}

export async function listQuarantinedEvents(
  languageId?: string,
  db: LocalDbLike = localDb
): Promise<QuarantinedEventInfo[]> {
  const rows = await db.events.where('synced').equals(-1).toArray();
  return rows
    .filter((row) => !languageId || row.languageId === languageId)
    .map((row) => ({
      eventId: row.eventId,
      kind: row.kind,
      createdAt: row.createdAt,
      reason: row.syncError ?? 'Evento rechazado por el servidor',
    }));
}

export async function clearQuarantinedEvent(eventId: string, db: LocalDbLike = localDb): Promise<void> {
  const row = await db.events.get(eventId);
  if (row && (row.quarantined || row.synced === -1)) {
    await db.events.delete(eventId);
  }
}

export async function markImportedContentError(
  id: string,
  reason: string,
  db: LocalDbLike = localDb
): Promise<void> {
  await db.importedContents.update(id, {
    synced: -1,
    syncStatus: 'error',
    syncError: reason,
  });
}

export async function markMediaError(
  id: string,
  reason: string,
  db: LocalDbLike = localDb
): Promise<void> {
  await db.media.update(id, {
    synced: -1,
    syncStatus: 'error',
    syncError: reason,
  });
}

export async function listFailedUploads(
  languageId?: string,
  db: LocalDbLike = localDb
): Promise<FailedUploadInfo[]> {
  const failed: FailedUploadInfo[] = [];
  const allContents = await db.importedContents.toArray();
  const titleByMediaId = new Map<string, string>();
  for (const row of allContents) {
    if (row.content.audioMediaId) {
      titleByMediaId.set(row.content.audioMediaId, row.title);
    }
    if ((row.synced === -1 || row.syncStatus === 'error') && (!languageId || row.languageId === languageId)) {
      failed.push({
        kind: 'content',
        id: row.id,
        title: row.title,
        reason: row.syncError ?? 'No se pudo subir el texto al servidor.',
      });
    }
  }
  const failedMedia = await db.media.where('synced').equals(-1).toArray();
  for (const row of failedMedia) {
    failed.push({
      kind: 'media',
      id: row.id,
      title: titleByMediaId.get(row.id) ?? `Audio (${row.id})`,
      reason: row.syncError ?? 'No se pudo subir el audio al servidor.',
    });
  }
  return failed;
}

export async function retryFailedUploadInDb(
  kind: 'content' | 'media',
  id: string,
  db: LocalDbLike = localDb
): Promise<void> {
  if (kind === 'content') {
    await db.importedContents.update(id, {
      synced: 0,
      syncStatus: 'pending',
      syncError: undefined,
    });
  } else {
    await db.media.update(id, {
      synced: 0,
      syncStatus: 'pending',
      syncError: undefined,
    });
  }
}

export async function queueContentDelete(
  contentId: string,
  audioMediaId?: string,
  db: LocalDbLike = localDb
): Promise<void> {
  const existing = await db.importedContents.get(contentId);
  const mediaId = audioMediaId ?? existing?.content.audioMediaId;
  await db.importedContents.delete(contentId);
  if (mediaId) {
    await db.media.delete(mediaId);
  }
  // Never earlier than the version being deleted, even if another device's clock runs ahead.
  const nowIso = new Date().toISOString();
  const seenIso = existing?.content.updatedAt ?? '';
  await db.pendingDeletes.put({
    contentId,
    audioMediaId: mediaId,
    deletedAt: seenIso > nowIso ? seenIso : nowIso,
    syncStatus: 'pending',
  });
}

/**
 * Removes the local copy of a text deleted on another device. A copy edited after that deletion stays:
 * the latest action of the learner wins.
 */
export async function applyRemoteContentDelete(
  deleted: { contentId: string; deletedAt: string },
  db: LocalDbLike = localDb
): Promise<boolean> {
  const row = await db.importedContents.get(deleted.contentId);
  if (!row || row.restored || (row.content.updatedAt ?? '') > deleted.deletedAt) return false;
  await db.importedContents.delete(row.id);
  const mediaId = row.content.audioMediaId;
  if (mediaId && !(await db.importedContents.toArray()).some((other) => other.content.audioMediaId === mediaId)) {
    await db.media.delete(mediaId);
  }
  return true;
}

export async function listPendingContentDeletes(
  db: LocalDbLike = localDb
): Promise<PendingContentDeleteRow[]> {
  return db.pendingDeletes.toArray();
}

export async function clearPendingContentDelete(
  contentId: string,
  db: LocalDbLike = localDb
): Promise<void> {
  await db.pendingDeletes.delete(contentId);
}

export async function markPendingDeleteError(
  contentId: string,
  reason: string,
  db: LocalDbLike = localDb
): Promise<void> {
  await db.pendingDeletes.update(contentId, {
    syncStatus: 'error',
    syncError: reason,
  });
}

/** Events that are not stored yet, looked up in one query. */
export async function filterNewEvents(
  events: readonly LearningEvent[],
  db: LocalDbLike = localDb
): Promise<LearningEvent[]> {
  const existing = await db.events.bulkGet(events.map((event) => event.eventId));
  return events.filter((_, index) => !existing[index]);
}

export async function exportFullBackup(db: LocalDbLike = localDb): Promise<string> {
  const rows = (await db.events.toArray()).filter((row) => !row.quarantined && row.synced !== -1);
  const events = rows.map(rowToEvent);
  const imported = (await db.importedContents.toArray()).map((r) => r.content);
  const preferences = await getStoredPreferences(db);
  return JSON.stringify(
    {
      format: 'klang-backup-v1',
      exportedAt: new Date().toISOString(),
      preferences,
      events,
      // Written in «Solo local»: the device that restores the copy must not upload these texts either.
      privateEventIds: rows.filter((row) => row.privateText).map((row) => row.eventId),
      // Audio of imported content is not included: it stays on the server and on each device.
      importedContents: imported,
    },
    null,
    2
  );
}

/**
 * Strictly validates every event, imported content item, and preferences patch with Zod.
 * Skips malformed records without throwing or poisoning IndexedDB, returning a structured report.
 */
export async function importBackupJson(
  jsonText: string,
  db: LocalDbLike = localDb
): Promise<ImportBackupReport> {
  const raw: unknown = JSON.parse(jsonText);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('El archivo de copia debe contener un objeto JSON.');
  }

  const parsed = raw as Record<string, unknown>;
  let importedEvents = 0;
  let skippedEvents = 0;
  let importedContents = 0;
  let skippedContents = 0;
  let preferencesApplied = false;
  const warnings: string[] = [];

  const pushWarning = (msg: string) => {
    if (warnings.length < MAX_IMPORT_WARNINGS) {
      warnings.push(msg);
    }
  };

  if (parsed.events !== undefined) {
    if (!Array.isArray(parsed.events)) {
      pushWarning('El campo «events» no es una lista y se ha omitido.');
    } else {
      const validEvents: LearningEvent[] = [];
      const seenIds = new Set<string>();
      for (let i = 0; i < parsed.events.length; i++) {
        const candidate = parsed.events[i];
        const result = LearningEventSchema.safeParse(candidate);
        if (!result.success) {
          skippedEvents += 1;
          pushWarning(`Evento #${i + 1} omitido: ${formatZodIssues(result.error.issues)}`);
          continue;
        }
        if (seenIds.has(result.data.eventId)) continue;
        seenIds.add(result.data.eventId);
        validEvents.push(result.data);
      }

      if (validEvents.length > 0) {
        const fresh = await filterNewEvents(validEvents, db);
        if (fresh.length > 0) {
          const privateIds = new Set(Array.isArray(parsed.privateEventIds) ? parsed.privateEventIds : []);
          await db.events.bulkPut(
            fresh.map((ev) => {
              const row = eventToRow(ev, 0);
              return privateIds.has(ev.eventId) ? asPrivateRow(row) : row;
            })
          );
          importedEvents = fresh.length;
        }
      }
    }
  }

  if (parsed.importedContents !== undefined) {
    if (!Array.isArray(parsed.importedContents)) {
      pushWarning('El campo «importedContents» no es una lista y se ha omitido.');
    } else {
      for (let i = 0; i < parsed.importedContents.length; i++) {
        const candidate = parsed.importedContents[i];
        const result = ContentItemSchema.safeParse(candidate);
        if (!result.success) {
          skippedContents += 1;
          pushWarning(`Texto #${i + 1} omitido: ${formatZodIssues(result.error.issues)}`);
          continue;
        }
        const item = result.data;
        const exists = await db.importedContents.get(item.id);
        if (!exists) {
          await db.importedContents.put({
            id: item.id,
            languageId: item.languageId,
            title: item.title,
            content: item,
            synced: 0,
            syncStatus: 'pending',
            createdAt: item.createdAt ?? new Date().toISOString(),
            restored: true,
          });
          // A deletion still waiting to be sent would remove the text that was just restored.
          await db.pendingDeletes.delete(item.id);
          importedContents += 1;
        }
      }
    }
  }

  if (parsed.preferences !== undefined) {
    if (!parsed.preferences || typeof parsed.preferences !== 'object' || Array.isArray(parsed.preferences)) {
      pushWarning('El campo «preferences» no es un objeto válido y se ha omitido.');
    } else {
      const result = LearnerPreferencesSchema.partial().safeParse(parsed.preferences);
      if (!result.success) {
        pushWarning(`Preferencias omitidas por valores inválidos: ${formatZodIssues(result.error.issues)}`);
      } else if (Object.keys(result.data).length > 0) {
        const current = await getStoredPreferences(db);
        await saveStoredPreferences({ ...current, ...result.data }, db);
        preferencesApplied = true;
      }
    }
  }

  const totalSkipped = skippedEvents + skippedContents;
  if (totalSkipped > warnings.length && warnings.length === MAX_IMPORT_WARNINGS) {
    warnings.push(`… y ${totalSkipped - MAX_IMPORT_WARNINGS} avisos más.`);
  }

  return {
    importedEvents,
    skippedEvents,
    importedContents,
    skippedContents,
    preferencesApplied,
    warnings,
    eventsAdded: importedEvents,
    contentsAdded: importedContents,
  };
}

/** Backward-compatible alias for `importBackupJson`. */
export const importFullBackup = importBackupJson;

// ============================================================================
// Portable backup: progress, imported texts and their audio in one file
// ============================================================================

export const PORTABLE_BACKUP_FORMAT = 'klang-backup-v2';

export interface PortableMediaEntry {
  mediaId: string;
  mimeType: string;
  bytes: number;
  sha256: string;
  base64: string;
}

export interface BackupSummary {
  format: string;
  events: number;
  contents: number;
  media: number;
  /** Size of the audio files in bytes. */
  mediaBytes: number;
  /** Imported contents whose audio is not in the file. */
  contentsWithoutAudio: number;
}

export interface PortableImportReport extends ImportBackupReport {
  importedMedia: number;
}

async function sha256Hex(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToBytes(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/**
 * Everything needed to restore the learner on an empty device without the server: events,
 * preferences, imported texts with their timings and annotations, and the audio of imported content
 * with its size and SHA-256 checksum.
 */
export async function exportPortableBackup(db: LocalDbLike = localDb): Promise<string> {
  const base = JSON.parse(await exportFullBackup(db)) as Record<string, unknown>;
  const media: PortableMediaEntry[] = [];
  for (const row of await db.media.toArray()) {
    const bytes = new Uint8Array(await row.blob.arrayBuffer());
    media.push({
      mediaId: row.id,
      mimeType: row.mimeType,
      bytes: bytes.length,
      sha256: await sha256Hex(bytes),
      base64: bytesToBase64(bytes),
    });
  }
  return JSON.stringify({ ...base, format: PORTABLE_BACKUP_FORMAT, media });
}

/** What a backup file contains, shown before restoring it. */
export function describeBackup(jsonText: string): BackupSummary {
  const parsed = JSON.parse(jsonText) as Record<string, unknown>;
  const events = Array.isArray(parsed.events) ? parsed.events.length : 0;
  const contents = Array.isArray(parsed.importedContents) ? (parsed.importedContents as ContentItem[]) : [];
  const media = Array.isArray(parsed.media) ? (parsed.media as PortableMediaEntry[]) : [];
  const mediaIds = new Set(media.map((entry) => entry.mediaId));
  return {
    format: typeof parsed.format === 'string' ? parsed.format : 'desconocido',
    events,
    contents: contents.length,
    media: media.length,
    mediaBytes: media.reduce((sum, entry) => sum + (Number(entry.bytes) || 0), 0),
    contentsWithoutAudio: contents.filter((item) => item?.audioMediaId && !mediaIds.has(item.audioMediaId)).length,
  };
}

/**
 * Restores a v1 or v2 backup. In v2, every audio file is checked (size and SHA-256) before anything
 * is written: a damaged file is rejected as a whole so the device never keeps half a restore.
 */
export async function importPortableBackup(
  jsonText: string,
  db: LocalDbLike = localDb
): Promise<PortableImportReport> {
  const raw: unknown = JSON.parse(jsonText);
  const media = raw && typeof raw === 'object' && Array.isArray((raw as Record<string, unknown>).media)
    ? ((raw as Record<string, unknown>).media as unknown[])
    : [];

  const verified: { entry: PortableMediaEntry; bytes: Uint8Array<ArrayBuffer> }[] = [];
  for (let i = 0; i < media.length; i++) {
    const entry = media[i] as Partial<PortableMediaEntry> | null;
    const label = `Audio #${i + 1}`;
    if (
      !entry ||
      typeof entry.mediaId !== 'string' ||
      !MediaIdSchema.safeParse(entry.mediaId).success ||
      typeof entry.base64 !== 'string' ||
      typeof entry.sha256 !== 'string' ||
      typeof entry.mimeType !== 'string'
    ) {
      throw new Error(`${label} de la copia está incompleto. No se ha restaurado nada.`);
    }
    let bytes: Uint8Array<ArrayBuffer>;
    try {
      bytes = base64ToBytes(entry.base64);
    } catch {
      throw new Error(`${label} (${entry.mediaId}) está dañado. No se ha restaurado nada.`);
    }
    if (bytes.length !== entry.bytes || (await sha256Hex(bytes)) !== entry.sha256) {
      throw new Error(`${label} (${entry.mediaId}) no coincide con su suma de comprobación. No se ha restaurado nada.`);
    }
    verified.push({ entry: entry as PortableMediaEntry, bytes });
  }

  const report = await importBackupJson(jsonText, db);
  let importedMedia = 0;
  for (const { entry, bytes } of verified) {
    if (await db.media.get(entry.mediaId)) continue;
    await db.media.put({
      id: entry.mediaId,
      mimeType: entry.mimeType,
      blob: new Blob([bytes], { type: entry.mimeType }),
      size: bytes.length,
      synced: 0,
      syncStatus: 'pending',
      createdAt: new Date().toISOString(),
    });
    importedMedia += 1;
  }
  return { ...report, importedMedia };
}

/** Remembers when the last backup was downloaded, for the device status panel. */
export async function markBackupExported(at: Date = new Date(), db: LocalDbLike = localDb): Promise<void> {
  await db.meta.put({ key: 'lastBackupAt', value: at.toISOString() });
}

export async function getLastBackupAt(db: LocalDbLike = localDb): Promise<string | null> {
  const row = await db.meta.get('lastBackupAt');
  return typeof row?.value === 'string' ? row.value : null;
}

/** Audio of imported content kept on this device. */
export async function getMediaInventory(db: LocalDbLike = localDb): Promise<{ count: number; bytes: number }> {
  const rows = await db.media.toArray();
  return { count: rows.length, bytes: rows.reduce((sum, row) => sum + (row.size || 0), 0) };
}

/**
 * Saves a pronunciation take locally on this device only (never synced or exported to the server).
 */
export async function saveTake(
  input: { contentId: string; sentenceId: string; blob: Blob; focus: PronunciationFocus },
  db: LocalDbLike = localDb
): Promise<string> {
  if (!db.takes) throw new Error('La tabla local de tomas no está disponible.');
  const id = `take-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  await db.takes.put({
    id,
    contentId: input.contentId,
    sentenceId: input.sentenceId,
    focus: input.focus,
    mimeType: input.blob.type || 'audio/webm',
    blob: input.blob,
    createdAt: new Date().toISOString(),
  });
  return id;
}

/** Lists saved local takes for a sentence, oldest first so first vs latest can be compared. */
export async function listTakes(
  sentenceId: string,
  db: LocalDbLike = localDb
): Promise<StoredTakeRow[]> {
  if (!db.takes) return [];
  const rows = await db.takes.where('sentenceId').equals(sentenceId).toArray();
  return rows.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function deleteTake(id: string, db: LocalDbLike = localDb): Promise<void> {
  if (!db.takes) return;
  await db.takes.delete(id);
}
