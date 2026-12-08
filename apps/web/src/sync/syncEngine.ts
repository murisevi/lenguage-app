import {
  MAX_PUSH_EVENTS,
  type ContentItem,
  type ImportUrlResponse,
  type LearningEvent,
  type SyncPullResponse,
  type SyncPushResponse,
  type TutorExplainRequest,
  type TutorExplanation,
  type WritingFeedback,
  type WritingFeedbackRequest,
} from '@lenguage/core';
import {
  eventToRow,
  getLastSeqServer,
  localDb,
  rowToEvent,
  setLastSeqServer,
} from '../db/localDb.ts';

export type SyncState = 'idle' | 'syncing' | 'synced' | 'offline';

const API_BASE = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ?? '';

function getHeaders(contentType: string | null = 'application/json'): Record<string, string> {
  const headers: Record<string, string> = { 'X-User-Id': 'personal-default' };
  if (contentType) headers['Content-Type'] = contentType;
  const token = import.meta.env.VITE_API_AUTH_TOKEN as string | undefined;
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

const isOffline = () => typeof navigator !== 'undefined' && !navigator.onLine;

async function pendingCount(): Promise<number> {
  return localDb.events.where('synced').equals(0).count();
}

/** Sends every pending local event, in batches the server accepts. */
async function pushEvents(): Promise<number> {
  let pushed = 0;
  for (;;) {
    const batch = await localDb.events.where('synced').equals(0).limit(MAX_PUSH_EVENTS).toArray();
    if (!batch.length) return pushed;
    const res = await fetch(`${API_BASE}/api/sync/push`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify({ events: batch.map(rowToEvent) }),
    });
    if (!res.ok) throw new Error(`Push failed: ${res.status}`);
    const data = (await res.json()) as SyncPushResponse;
    pushed += data.accepted;
    await localDb.events.bulkPut(batch.map((row) => ({ ...row, synced: 1 as const })));
    if (batch.length < MAX_PUSH_EVENTS) return pushed;
  }
}

async function pushImportedContents(): Promise<void> {
  const rows = await localDb.importedContents.where('synced').equals(0).toArray();
  for (const row of rows) {
    const res = await fetch(`${API_BASE}/api/content/imported`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify({ content: row.content }),
    });
    // A later edit may have happened while uploading; only mark the copy that was sent.
    if (res.ok) {
      await localDb.importedContents
        .where('id').equals(row.id)
        .filter((current) => current.content.updatedAt === row.content.updatedAt)
        .modify({ synced: 1 });
    }
  }
}

async function pushMedia(): Promise<void> {
  const rows = await localDb.media.where('synced').equals(0).toArray();
  for (const row of rows) {
    const res = await fetch(`${API_BASE}/api/media/${encodeURIComponent(row.id)}`, {
      method: 'PUT',
      headers: getHeaders(row.mimeType),
      body: row.blob,
    });
    if (res.ok) await localDb.media.update(row.id, { synced: 1 });
  }
}

/** Pulls every event created on other devices, page by page. */
async function pullEvents(languageId: string): Promise<number> {
  let pulled = 0;
  let afterSeq = await getLastSeqServer(languageId);
  for (let page = 0; page < 1000; page++) {
    const res = await fetch(
      `${API_BASE}/api/sync/pull?afterSeq=${afterSeq}&languageId=${encodeURIComponent(languageId)}`,
      { headers: getHeaders(null) }
    );
    if (!res.ok) throw new Error(`Pull failed: ${res.status}`);
    const data = (await res.json()) as SyncPullResponse;
    const events = data.events as LearningEvent[];
    const stored = await localDb.events.bulkGet(events.map((event) => event.eventId));
    const fresh = events.filter((_, index) => !stored[index]);
    // Events this device pushed come back with their server sequence number.
    const acknowledged = events.filter((event, index) => event.seqServer && stored[index] && !stored[index]!.seqServer);
    await localDb.transaction('rw', localDb.events, async () => {
      await localDb.events.bulkPut(fresh.map((event) => eventToRow(event, 1)));
      for (const event of acknowledged) {
        await localDb.events.update(event.eventId, { seqServer: event.seqServer, synced: 1 });
      }
    });
    pulled += fresh.length;
    if (data.latestSeq > afterSeq) {
      afterSeq = data.latestSeq;
      await setLastSeqServer(languageId, afterSeq);
    }
    if (!data.hasMore) return pulled;
  }
  return pulled;
}

async function pullImportedContents(languageId: string): Promise<void> {
  const res = await fetch(`${API_BASE}/api/content/imported?languageId=${encodeURIComponent(languageId)}`, {
    headers: getHeaders(null),
  });
  if (!res.ok) return;
  const { items } = (await res.json()) as { items: ContentItem[] };
  for (const item of items) {
    const local = await localDb.importedContents.get(item.id);
    const remoteIsNewer = !local || (item.updatedAt ?? '') > (local.content.updatedAt ?? '');
    if (remoteIsNewer) {
      await localDb.importedContents.put({
        id: item.id,
        languageId: item.languageId,
        title: item.title,
        content: item,
        synced: 1,
        createdAt: item.createdAt ?? new Date().toISOString(),
      });
    }
  }
}

/**
 * Conflict-free append-only Event Log sync between local IndexedDB and the API server.
 */
export async function syncWithServer(languageId: string): Promise<{
  status: SyncState;
  pushed: number;
  pulled: number;
  pendingCount: number;
}> {
  if (isOffline()) {
    return { status: 'offline', pushed: 0, pulled: 0, pendingCount: await pendingCount() };
  }
  try {
    const pushed = await pushEvents();
    await pushMedia();
    await pushImportedContents();
    const pulled = await pullEvents(languageId);
    await pullImportedContents(languageId);
    return { status: 'synced', pushed, pulled, pendingCount: await pendingCount() };
  } catch {
    return { status: 'offline', pushed: 0, pulled: 0, pendingCount: await pendingCount() };
  }
}

async function postJson<T>(path: string, body: unknown, timeoutMs = 30_000): Promise<T | null> {
  if (isOffline()) return null;
  try {
    const res = await fetch(`${API_BASE}${path}`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

/** Immediate correction, or `null` when the server cannot be reached (the submission stays queued). */
export function requestWritingFeedback(req: WritingFeedbackRequest): Promise<WritingFeedback | null> {
  return postJson<WritingFeedback>('/api/feedback/writing', req);
}

export function requestTutorExplanation(req: TutorExplainRequest): Promise<TutorExplanation | null> {
  return postJson<TutorExplanation>('/api/tutor/explain', req);
}

export async function importArticleFromUrl(url: string): Promise<ImportUrlResponse | { error: string }> {
  if (isOffline()) return { error: 'Sin conexión: la importación por URL necesita red.' };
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
  if (isOffline()) return null;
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
      createdAt: new Date().toISOString(),
    });
    return blob;
  } catch {
    return null;
  }
}
