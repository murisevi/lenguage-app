import {
  DeletedContentSchema,
  LearningEventSchema,
  MAX_PUSH_EVENTS,
  TranslateResponseSchema,
  type ContentItem,
  type ImportUrlResponse,
  type LearningEvent,
  type SyncPullResponse,
  type SyncPushResponse,
  type TranslateRequest,
  type TranslateResponse,
  type TutorExplainRequest,
  type TutorExplanation,
  type WritingFeedback,
  type WritingFeedbackRequest,
} from '@lenguage/core';
import {
  applyRemoteContentDelete,
  asPrivateRow,
  clearPendingContentDelete,
  eventToRow,
  getLastSeqServer,
  listFailedUploads,
  listPendingContentDeletes,
  listQuarantinedEvents,
  localDb,
  markImportedContentError,
  markMediaError,
  markPendingDeleteError,
  quarantineEvents,
  rowToEvent,
  setLastSeqServer,
  type FailedUploadInfo,
  type LocalDbLike,
  type QuarantinedEventInfo,
} from '../db/localDb.ts';
import { readDisplayPrefs } from '../state/displayPrefs.ts';
import { hasLearnerText, withoutLearnerText } from './privateText.ts';

export type SyncState = 'idle' | 'syncing' | 'synced' | 'offline' | 'error' | 'unauthorized';

export interface SyncResult {
  status: SyncState;
  pushed: number;
  pulled: number;
  pendingCount: number;
  lastError: string | null;
  quarantinedCount: number;
  quarantinedEvents: QuarantinedEventInfo[];
  failedUploadsCount: number;
  failedUploads: FailedUploadInfo[];
}

export interface SyncOptions {
  fetch?: typeof fetch;
  db?: LocalDbLike;
  isOffline?: () => boolean;
  /** «Solo local» is on (default: the saved display preference). */
  localOnly?: () => boolean;
}

export interface RequestOptions {
  timeoutMs?: number;
  /** Invoked once if the request has not completed within `slowAfterMs` (default 8000 ms). */
  onSlow?: () => void;
  slowAfterMs?: number;
  fetch?: typeof fetch;
  isOffline?: () => boolean;
}

export class SyncHttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'SyncHttpError';
    this.status = status;
  }
}

export class ApiClientError extends Error {
  readonly status: number;
  readonly isClientError: boolean;
  readonly isUnauthorized: boolean;
  readonly isTimeout: boolean;
  readonly isOffline: boolean;

  constructor(
    message: string,
    options: {
      status?: number;
      isClientError?: boolean;
      isUnauthorized?: boolean;
      isTimeout?: boolean;
      isOffline?: boolean;
    } = {}
  ) {
    super(message);
    this.name = 'ApiClientError';
    this.status = options.status ?? 0;
    this.isClientError = Boolean(options.isClientError);
    this.isUnauthorized = Boolean(options.isUnauthorized);
    this.isTimeout = Boolean(options.isTimeout);
    this.isOffline = Boolean(options.isOffline);
  }
}

const API_BASE = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ?? '';
const DEFAULT_CLIENT_TIMEOUT_MS = 30_000;
const DEFAULT_SLOW_NOTICE_MS = 8_000;
const DEVICE_TOKEN_KEY = 'klang.deviceAuthToken.v1';

export function getDeviceAuthToken(): string | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    return window.localStorage.getItem(DEVICE_TOKEN_KEY) || null;
  } catch {
    return null;
  }
}

export function setDeviceAuthToken(token: string | null): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    if (token) window.localStorage.setItem(DEVICE_TOKEN_KEY, token);
    else window.localStorage.removeItem(DEVICE_TOKEN_KEY);
  } catch {
    // ignore
  }
}

function getHeaders(contentType: string | null = 'application/json'): Record<string, string> {
  const headers: Record<string, string> = { 'X-User-Id': 'personal-default' };
  if (contentType) headers['Content-Type'] = contentType;
  const token = getDeviceAuthToken() || (import.meta.env.VITE_API_AUTH_TOKEN as string | undefined);
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

const defaultIsOffline = () => typeof navigator !== 'undefined' && !navigator.onLine;

async function readServerError(res: Response, fallback: string): Promise<string> {
  try {
    const body = (await res.json()) as { error?: unknown; message?: unknown };
    if (typeof body.error === 'string' && body.error.trim()) return body.error.trim();
    if (typeof body.message === 'string' && body.message.trim()) return body.message.trim();
  } catch {
    // Ignore non-JSON error bodies.
  }
  return fallback;
}

function isTimeoutError(err: unknown): boolean {
  return (
    err instanceof DOMException &&
    (err.name === 'TimeoutError' || err.name === 'AbortError')
  );
}

function runWithSlowTimer<T>(
  fn: () => Promise<T>,
  onSlow?: () => void,
  slowAfterMs = DEFAULT_SLOW_NOTICE_MS
): Promise<T> {
  if (!onSlow) return fn();
  const timer = setTimeout(() => {
    onSlow();
  }, slowAfterMs);
  return fn().finally(() => clearTimeout(timer));
}

async function computePendingCount(db: LocalDbLike): Promise<number> {
  const [eventsCount, contentsCount, mediaCount, deletes] = await Promise.all([
    db.events.where('synced').equals(0).count(),
    db.importedContents.where('synced').equals(0).count(),
    db.media.where('synced').equals(0).count(),
    listPendingContentDeletes(db),
  ]);
  const pendingDeletesCount = deletes.filter((row) => row.syncStatus !== 'error').length;
  return eventsCount + contentsCount + mediaCount + pendingDeletesCount;
}

/** Sends every pending local event, quarantining any event rejected by the server so the queue never jams. */
async function pushEvents(
  db: LocalDbLike,
  fetchFn: typeof fetch,
  localOnly: () => boolean
): Promise<{ pushed: number; quarantineNote: string | null }> {
  let pushed = 0;
  let quarantineNote: string | null = null;

  for (;;) {
    const pending = await db.events.where('synced').equals(0).limit(MAX_PUSH_EVENTS).toArray();
    if (!pending.length) return { pushed, quarantineNote };

    // Texts still waiting when «Solo local» was turned on stay here too.
    if (localOnly()) {
      const exposed = pending.filter((row) => !row.privateText && hasLearnerText(rowToEvent(row)));
      if (exposed.length > 0) {
        await db.events.bulkPut(exposed.map(asPrivateRow));
        continue;
      }
    }
    const batch = pending;

    const res = await fetchFn(`${API_BASE}/api/sync/push`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify({
        events: batch.map((row) => (row.privateText ? withoutLearnerText(rowToEvent(row)) : rowToEvent(row))),
      }),
    });

    if (res.status === 401 || res.status === 403) {
      const msg = await readServerError(res, `Sin autorización del servidor (HTTP ${res.status}).`);
      throw new SyncHttpError(res.status, msg);
    }

    if (res.status === 400) {
      // Fallback for servers that reject the whole batch on 400: isolate locally invalid events and continue.
      const invalidLocal: { eventId: string; reason: string }[] = [];
      for (const row of batch) {
        const parsed = LearningEventSchema.safeParse(rowToEvent(row));
        if (!parsed.success) {
          const reason = parsed.error.issues
            .slice(0, 2)
            .map((issue) => (issue.path.length ? `${issue.path.join('.')}: ${issue.message}` : issue.message))
            .join('; ');
          invalidLocal.push({ eventId: row.eventId, reason });
        }
      }
      if (invalidLocal.length > 0) {
        await quarantineEvents(invalidLocal, db);
        quarantineNote = `${invalidLocal.length} evento(s) apartado(s) por datos inválidos.`;
        continue;
      }
      const msg = await readServerError(res, 'El servidor rechazó el envío de eventos (HTTP 400).');
      throw new SyncHttpError(res.status, msg);
    }

    if (!res.ok) {
      const msg = await readServerError(res, `Error del servidor al subir eventos (HTTP ${res.status}).`);
      throw new SyncHttpError(res.status, msg);
    }

    const data = (await res.json()) as SyncPushResponse;
    pushed += data.accepted;

    const rejected = data.rejected ?? [];
    const rejectedIds = new Set(rejected.map((item) => item.eventId));
    if (rejected.length > 0) {
      await quarantineEvents(rejected, db);
      quarantineNote = `${rejected.length} evento(s) apartado(s) en cuarentena: ${rejected[0]!.reason}`;
    }

    const acknowledged = batch.filter((row) => !rejectedIds.has(row.eventId));
    if (acknowledged.length > 0) {
      await db.events.bulkPut(
        acknowledged.map((row) => ({ ...row, synced: 1 as const, quarantined: false, syncError: undefined }))
      );
    }

    if (batch.length < MAX_PUSH_EVENTS && rejected.length === 0) {
      return { pushed, quarantineNote };
    }
  }
}

async function pushImportedContents(db: LocalDbLike, fetchFn: typeof fetch): Promise<void> {
  let audioToRestore = false;
  const rows = await db.importedContents.where('synced').equals(0).toArray();
  for (const row of rows) {
    const res = await fetchFn(`${API_BASE}/api/content/imported`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify({ content: row.content, ...(row.restored ? { restore: true } : {}) }),
    });
    if (res.ok) {
      // A later edit may have happened while uploading; only mark the copy that was sent.
      await db.importedContents
        .where('id')
        .equals(row.id)
        .filter((current) => current.content.updatedAt === row.content.updatedAt)
        .modify({ synced: 1, syncStatus: 'synced', syncError: undefined, restored: undefined });
      const { revived } = (await res.json().catch(() => ({}))) as { revived?: boolean };
      const mediaId = row.content.audioMediaId;
      if (revived && mediaId && (await db.media.get(mediaId))) {
        // The server dropped the audio together with the deleted text.
        await db.media.update(mediaId, { synced: 0, syncStatus: 'pending' });
        audioToRestore = true;
      }
      continue;
    }
    if (res.status === 401 || res.status === 403) {
      const msg = await readServerError(res, `Sin autorización del servidor (HTTP ${res.status}).`);
      throw new SyncHttpError(res.status, msg);
    }
    if (res.status >= 400 && res.status < 500) {
      const fallback =
        res.status === 413
          ? 'El texto importado supera el tamaño máximo permitido por el servidor.'
          : `El servidor rechazó este texto (HTTP ${res.status}).`;
      const msg = await readServerError(res, fallback);
      await markImportedContentError(row.id, msg, db);
      continue;
    }
    const msg = await readServerError(res, `Error del servidor al subir el texto (HTTP ${res.status}).`);
    throw new SyncHttpError(res.status, msg);
  }
  if (audioToRestore) await pushMedia(db, fetchFn);
}

async function pushMedia(db: LocalDbLike, fetchFn: typeof fetch): Promise<void> {
  const rows = await db.media.where('synced').equals(0).toArray();
  for (const row of rows) {
    const res = await fetchFn(`${API_BASE}/api/media/${encodeURIComponent(row.id)}`, {
      method: 'PUT',
      headers: getHeaders(row.mimeType),
      body: row.blob,
    });
    if (res.ok) {
      await db.media.update(row.id, { synced: 1, syncStatus: 'synced', syncError: undefined });
      continue;
    }
    if (res.status === 401 || res.status === 403) {
      const msg = await readServerError(res, `Sin autorización del servidor (HTTP ${res.status}).`);
      throw new SyncHttpError(res.status, msg);
    }
    if (res.status >= 400 && res.status < 500) {
      const fallback =
        res.status === 413
          ? 'El archivo de audio supera el límite permitido (40 MB).'
          : res.status === 415
            ? 'Formato de audio no aceptado por el servidor.'
            : `El servidor rechazó este audio (HTTP ${res.status}).`;
      const msg = await readServerError(res, fallback);
      await markMediaError(row.id, msg, db);
      continue;
    }
    const msg = await readServerError(res, `Error del servidor al subir audio (HTTP ${res.status}).`);
    throw new SyncHttpError(res.status, msg);
  }
}

async function pushPendingDeletes(db: LocalDbLike, fetchFn: typeof fetch): Promise<void> {
  const rows = await listPendingContentDeletes(db);
  for (const row of rows) {
    if (row.syncStatus === 'error') continue;
    const res = await fetchFn(
      `${API_BASE}/api/contents/${encodeURIComponent(row.contentId)}?deletedAt=${encodeURIComponent(row.deletedAt)}`,
      { method: 'DELETE', headers: getHeaders(null) }
    );
    if (res.ok || res.status === 404) {
      await clearPendingContentDelete(row.contentId, db);
      continue;
    }
    if (res.status === 401 || res.status === 403) {
      const msg = await readServerError(res, `Sin autorización del servidor (HTTP ${res.status}).`);
      throw new SyncHttpError(res.status, msg);
    }
    if (res.status >= 400 && res.status < 500) {
      const msg = await readServerError(res, `No se pudo borrar el texto en el servidor (HTTP ${res.status}).`);
      await markPendingDeleteError(row.contentId, msg, db);
      continue;
    }
    const msg = await readServerError(res, `Error del servidor al borrar texto (HTTP ${res.status}).`);
    throw new SyncHttpError(res.status, msg);
  }
}

/** Pulls every event created on other devices, page by page. */
async function pullEvents(languageId: string, db: LocalDbLike, fetchFn: typeof fetch): Promise<number> {
  let pulled = 0;
  let afterSeq = await getLastSeqServer(languageId, db);
  for (let page = 0; page < 1000; page++) {
    const res = await fetchFn(
      `${API_BASE}/api/sync/pull?afterSeq=${afterSeq}&languageId=${encodeURIComponent(languageId)}`,
      { headers: getHeaders(null) }
    );
    if (!res.ok) {
      const msg = await readServerError(res, `Error del servidor al descargar eventos (HTTP ${res.status}).`);
      throw new SyncHttpError(res.status, msg);
    }
    const data = (await res.json()) as SyncPullResponse;
    const events = data.events as LearningEvent[];
    const stored = await db.events.bulkGet(events.map((event) => event.eventId));
    const fresh = events.filter((_, index) => !stored[index]);
    // Events this device pushed come back with their server sequence number.
    const acknowledged = events.filter(
      (event, index) => event.seqServer && stored[index] && !stored[index]!.seqServer
    );

    const writeBatch = async () => {
      if (fresh.length > 0) {
        await db.events.bulkPut(fresh.map((event) => eventToRow(event, 1)));
      }
      for (const event of acknowledged) {
        await db.events.update(event.eventId, { seqServer: event.seqServer, synced: 1 });
      }
    };

    if (typeof db.transaction === 'function') {
      await db.transaction('rw', db.events, writeBatch);
    } else {
      await writeBatch();
    }

    pulled += fresh.length;
    if (data.latestSeq > afterSeq) {
      afterSeq = data.latestSeq;
      await setLastSeqServer(languageId, afterSeq, db);
    }
    if (!data.hasMore) return pulled;
  }
  return pulled;
}

async function pullImportedContents(
  languageId: string,
  db: LocalDbLike,
  fetchFn: typeof fetch
): Promise<void> {
  const res = await fetchFn(
    `${API_BASE}/api/content/imported?languageId=${encodeURIComponent(languageId)}`,
    { headers: getHeaders(null) }
  );
  if (res.status === 401 || res.status === 403) {
    const msg = await readServerError(res, `Sin autorización del servidor (HTTP ${res.status}).`);
    throw new SyncHttpError(res.status, msg);
  }
  if (!res.ok) {
    const msg = await readServerError(res, `Error del servidor al descargar textos (HTTP ${res.status}).`);
    throw new SyncHttpError(res.status, msg);
  }
  const { items, deleted } = (await res.json()) as { items: ContentItem[]; deleted?: unknown[] };
  for (const entry of deleted ?? []) {
    const parsed = DeletedContentSchema.safeParse(entry);
    if (parsed.success) await applyRemoteContentDelete(parsed.data, db);
  }
  const pendingDeleteIds = new Set((await listPendingContentDeletes(db)).map((row) => row.contentId));
  for (const item of items) {
    if (pendingDeleteIds.has(item.id)) continue;
    const local = await db.importedContents.get(item.id);
    const remoteIsNewer = !local || (item.updatedAt ?? '') > (local.content.updatedAt ?? '');
    if (remoteIsNewer) {
      await db.importedContents.put({
        id: item.id,
        languageId: item.languageId,
        title: item.title,
        content: item,
        synced: 1,
        syncStatus: 'synced',
        syncError: undefined,
        createdAt: item.createdAt ?? new Date().toISOString(),
      });
    }
  }
}

async function buildSyncResult(
  languageId: string,
  db: LocalDbLike,
  partial: { status: SyncState; pushed: number; pulled: number; lastError: string | null }
): Promise<SyncResult> {
  const [pendingCount, quarantinedEvents, failedUploads] = await Promise.all([
    computePendingCount(db),
    listQuarantinedEvents(languageId, db),
    listFailedUploads(languageId, db),
  ]);
  return {
    ...partial,
    pendingCount,
    quarantinedCount: quarantinedEvents.length,
    quarantinedEvents,
    failedUploadsCount: failedUploads.length,
    failedUploads,
  };
}

/**
 * Conflict-free append-only Event Log sync between local IndexedDB and the API server.
 * Distinguishes offline network errors from HTTP 401/403 (`unauthorized`) and HTTP 4xx/5xx (`error`).
 */
export async function syncWithServer(
  languageId: string,
  options: SyncOptions = {}
): Promise<SyncResult> {
  const db = options.db ?? localDb;
  const fetchFn = options.fetch ?? fetch;
  const checkOffline = options.isOffline ?? defaultIsOffline;

  if (checkOffline()) {
    return buildSyncResult(languageId, db, {
      status: 'offline',
      pushed: 0,
      pulled: 0,
      lastError: null,
    });
  }

  let pushed = 0;
  let pulled = 0;
  let quarantineNote: string | null = null;

  try {
    const localOnly = options.localOnly ?? (() => readDisplayPrefs().correctionMode === 'local_only');
    const pushOutcome = await pushEvents(db, fetchFn, localOnly);
    pushed = pushOutcome.pushed;
    quarantineNote = pushOutcome.quarantineNote;
    await pushPendingDeletes(db, fetchFn);
    await pushMedia(db, fetchFn);
    await pushImportedContents(db, fetchFn);
    pulled = await pullEvents(languageId, db, fetchFn);
    await pullImportedContents(languageId, db, fetchFn);

    return buildSyncResult(languageId, db, {
      status: 'synced',
      pushed,
      pulled,
      lastError: quarantineNote,
    });
  } catch (error) {
    if (error instanceof SyncHttpError) {
      const status: SyncState =
        error.status === 401 || error.status === 403 ? 'unauthorized' : 'error';
      return buildSyncResult(languageId, db, {
        status,
        pushed,
        pulled,
        lastError: error.message,
      });
    }
    return buildSyncResult(languageId, db, {
      status: 'offline',
      pushed,
      pulled,
      lastError: null,
    });
  }
}

/**
 * Immediate writing correction, or `null` when offline / server temporarily unavailable (submission stays queued).
 * Throws `ApiClientError` with `isClientError: true` on HTTP 4xx so callers do not misreport client errors as offline.
 */
export async function requestWritingFeedback(
  req: WritingFeedbackRequest,
  options: RequestOptions = {}
): Promise<WritingFeedback | null> {
  const fetchFn = options.fetch ?? fetch;
  const checkOffline = options.isOffline ?? defaultIsOffline;
  const timeoutMs = options.timeoutMs ?? DEFAULT_CLIENT_TIMEOUT_MS;

  if (checkOffline()) return null;

  return runWithSlowTimer(async () => {
    let res: Response;
    try {
      res = await fetchFn(`${API_BASE}/api/feedback/writing`, {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify(req),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      // Network error or timeout: keep queued for retry.
      return null;
    }

    if (res.status === 401 || res.status === 403) {
      const msg = await readServerError(res, 'No tienes autorización para pedir correcciones al servidor.');
      throw new ApiClientError(msg, {
        status: res.status,
        isClientError: true,
        isUnauthorized: true,
      });
    }

    if (res.status >= 400 && res.status < 500) {
      const msg = await readServerError(
        res,
        'La respuesta no se pudo revisar porque supera los límites permitidos (máximo 2000 caracteres).'
      );
      throw new ApiClientError(msg, {
        status: res.status,
        isClientError: true,
      });
    }

    if (!res.ok) {
      // 5xx transient server failure: keep queued.
      return null;
    }

    return (await res.json()) as WritingFeedback;
  }, options.onSlow, options.slowAfterMs);
}

export async function requestTutorExplanation(
  req: TutorExplainRequest,
  options: RequestOptions = {}
): Promise<TutorExplanation | null> {
  const fetchFn = options.fetch ?? fetch;
  const checkOffline = options.isOffline ?? defaultIsOffline;
  const timeoutMs = options.timeoutMs ?? DEFAULT_CLIENT_TIMEOUT_MS;

  if (checkOffline()) return null;

  return runWithSlowTimer(async () => {
    try {
      const res = await fetchFn(`${API_BASE}/api/tutor/explain`, {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify(req),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) return null;
      return (await res.json()) as TutorExplanation;
    } catch {
      return null;
    }
  }, options.onSlow, options.slowAfterMs);
}

/**
 * Translates one or more sentences via POST /api/translate (QA-44).
 * Throws `ApiClientError` distinguishing offline, timeout, unauthorized, and 4xx/5xx failures.
 */
export async function requestTranslation(
  req: TranslateRequest,
  options: RequestOptions = {}
): Promise<TranslateResponse> {
  const fetchFn = options.fetch ?? fetch;
  const checkOffline = options.isOffline ?? defaultIsOffline;
  const timeoutMs = options.timeoutMs ?? DEFAULT_CLIENT_TIMEOUT_MS;

  if (checkOffline()) {
    throw new ApiClientError('Sin conexión: traducir frases necesita conexión con el servidor.', {
      isOffline: true,
    });
  }

  return runWithSlowTimer(async () => {
    let res: Response;
    try {
      res = await fetchFn(`${API_BASE}/api/translate`, {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify(req),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      if (isTimeoutError(error)) {
        throw new ApiClientError('La traducción tardó demasiado. Inténtalo de nuevo.', {
          isTimeout: true,
        });
      }
      throw new ApiClientError('No se pudo conectar con el servidor de traducción.', {
        isOffline: true,
      });
    }

    if (res.status === 401 || res.status === 403) {
      const msg = await readServerError(res, 'No tienes autorización para usar la traducción.');
      throw new ApiClientError(msg, {
        status: res.status,
        isClientError: true,
        isUnauthorized: true,
      });
    }

    if (res.status >= 400 && res.status < 500) {
      const msg = await readServerError(res, `El servidor rechazó la solicitud de traducción (HTTP ${res.status}).`);
      throw new ApiClientError(msg, {
        status: res.status,
        isClientError: true,
      });
    }

    if (!res.ok) {
      const msg = await readServerError(res, `Error del servidor al traducir (HTTP ${res.status}).`);
      throw new ApiClientError(msg, { status: res.status });
    }

    const parsed = TranslateResponseSchema.safeParse(await res.json());
    if (!parsed.success) {
      throw new ApiClientError('La respuesta de traducción del servidor no tiene el formato esperado.', {
        status: res.status,
      });
    }
    return parsed.data;
  }, options.onSlow, options.slowAfterMs);
}

export async function importArticleFromUrl(url: string): Promise<ImportUrlResponse | { error: string }> {
  if (defaultIsOffline()) return { error: 'Sin conexión: la importación por URL necesita red.' };
  try {
    const res = await fetch(`${API_BASE}/api/import/url`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify({ url }),
      signal: AbortSignal.timeout(20_000),
    });
    const body = (await res.json().catch(() => ({}))) as ImportUrlResponse | { error?: string };
    if (!res.ok || !('text' in body)) {
      return { error: ('error' in body && body.error) || 'No se pudo importar esa página.' };
    }
    return body;
  } catch {
    return { error: 'No se pudo conectar con el servidor de Klang.' };
  }
}

/** Audio stored on another device: downloaded once and then kept locally for offline use. */
export async function downloadMedia(id: string): Promise<Blob | null> {
  if (defaultIsOffline()) return null;
  try {
    const res = await fetch(`${API_BASE}/api/media/${encodeURIComponent(id)}`, { headers: getHeaders(null) });
    if (!res.ok) return null;
    const blob = await res.blob();
    await localDb.media.put({
      id,
      mimeType: blob.type || res.headers.get('content-type') || 'audio/mpeg',
      blob,
      size: blob.size,
      synced: 1,
      syncStatus: 'synced',
      createdAt: new Date().toISOString(),
    });
    return blob;
  } catch {
    return null;
  }
}

export interface PairedDeviceSummary {
  id: string;
  name: string;
  createdAt: string;
  revokedAt?: string;
}

export async function createPairingCode(): Promise<{ code: string; expiresAt: string } | { error: string }> {
  try {
    const res = await fetch(`${API_BASE}/api/devices/pair-code`, { method: 'POST', headers: getHeaders() });
    const body = (await res.json().catch(() => ({}))) as { code?: string; expiresAt?: string; error?: string };
    if (!res.ok || !body.code || !body.expiresAt) {
      return { error: body.error || 'No se pudo generar el código de emparejamiento.' };
    }
    return { code: body.code, expiresAt: body.expiresAt };
  } catch {
    return { error: 'Sin conexión con el servidor de Klang.' };
  }
}

export async function pairDeviceWithCode(
  code: string,
  name: string
): Promise<{ id: string; name: string; token: string } | { error: string }> {
  try {
    const res = await fetch(`${API_BASE}/api/devices/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, name }),
    });
    const body = (await res.json().catch(() => ({}))) as { id?: string; name?: string; token?: string; error?: string };
    if (!res.ok || !body.id || !body.token) {
      return { error: body.error || 'No se pudo vincular el dispositivo.' };
    }
    setDeviceAuthToken(body.token);
    return { id: body.id, name: body.name ?? name, token: body.token };
  } catch {
    return { error: 'Sin conexión con el servidor de Klang.' };
  }
}

export async function listPairedDevices(): Promise<PairedDeviceSummary[]> {
  try {
    const res = await fetch(`${API_BASE}/api/devices`, { headers: getHeaders(null) });
    if (!res.ok) return [];
    const body = (await res.json().catch(() => ({}))) as { devices?: PairedDeviceSummary[] };
    return Array.isArray(body.devices) ? body.devices : [];
  } catch {
    return [];
  }
}

export async function revokePairedDevice(id: string): Promise<boolean> {
  try {
    const res = await fetch(`${API_BASE}/api/devices/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: getHeaders(null),
    });
    return res.ok;
  } catch {
    return false;
  }
}
