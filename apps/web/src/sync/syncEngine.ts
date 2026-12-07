import type {
  ContentItem,
  LearningEvent,
  SyncPullResponse,
  SyncPushResponse,
  WritingFeedbackRequest,
  WritingFeedbackResponse,
} from '@lenguage/core';
import {
  getLastSeqServer,
  localDb,
  rowToEvent,
  setLastSeqServer,
} from '../db/localDb.ts';

export type SyncState = 'idle' | 'syncing' | 'synced' | 'offline';

const API_BASE = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ?? '';

function getHeaders(): HeadersInit {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-User-Id': 'personal-default',
  };
  const token = import.meta.env.VITE_API_AUTH_TOKEN as string | undefined;
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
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
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    const pendingCount = await localDb.events.where('synced').equals(0).count();
    return { status: 'offline', pushed: 0, pulled: 0, pendingCount };
  }

  try {
    // 1. Push unsynced local events (idempotent by eventId)
    const unsyncedRows = await localDb.events.where('synced').equals(0).toArray();
    let pushed = 0;

    if (unsyncedRows.length > 0) {
      const events = unsyncedRows.map(rowToEvent);
      const pushRes = await fetch(`${API_BASE}/api/sync/push`, {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({ events }),
      });

      if (!pushRes.ok) throw new Error(`Push failed: ${pushRes.status}`);
      const pushData = (await pushRes.json()) as SyncPushResponse;
      pushed = pushData.accepted;

      await localDb.events.bulkPut(
        unsyncedRows.map((row) => ({ ...row, synced: 1 as const }))
      );
    }

    // 2. Push unsynced imported contents
    const unsyncedImports = await localDb.importedContents.where('synced').equals(0).toArray();
    for (const row of unsyncedImports) {
      const res = await fetch(`${API_BASE}/api/content/imported`, {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({ content: row.content }),
      });
      if (res.ok) {
        await localDb.importedContents.update(row.id, { synced: 1 });
      }
    }

    // 3. Pull remote events created on other devices (iPhone <-> PC)
    const afterSeq = await getLastSeqServer();
    const pullRes = await fetch(
      `${API_BASE}/api/sync/pull?afterSeq=${afterSeq}&languageId=${encodeURIComponent(languageId)}`,
      { headers: getHeaders() }
    );
    if (!pullRes.ok) throw new Error(`Pull failed: ${pullRes.status}`);
    const pullData = (await pullRes.json()) as SyncPullResponse;

    let pulled = 0;
    if (pullData.events.length > 0) {
      for (const ev of pullData.events as LearningEvent[]) {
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
            synced: 1,
          });
          pulled += 1;
        } else if (ev.seqServer && !exists.seqServer) {
          await localDb.events.update(ev.eventId, { seqServer: ev.seqServer, synced: 1 });
        }
      }
    }
    if (pullData.latestSeq > afterSeq) {
      await setLastSeqServer(pullData.latestSeq);
    }

    // 4. Pull remote imported texts
    const impRes = await fetch(
      `${API_BASE}/api/content/imported?languageId=${encodeURIComponent(languageId)}`,
      { headers: getHeaders() }
    );
    if (impRes.ok) {
      const { items } = (await impRes.json()) as { items: ContentItem[] };
      for (const item of items) {
        const exists = await localDb.importedContents.get(item.id);
        if (!exists) {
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

    const pendingCount = await localDb.events.where('synced').equals(0).count();
    return { status: 'synced', pushed, pulled, pendingCount };
  } catch {
    const pendingCount = await localDb.events.where('synced').equals(0).count();
    return { status: 'offline', pushed: 0, pulled: 0, pendingCount };
  }
}

export async function requestWritingFeedback(
  req: WritingFeedbackRequest
): Promise<WritingFeedbackResponse> {
  try {
    const res = await fetch(`${API_BASE}/api/ai/feedback`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify(req),
    });
    if (!res.ok) throw new Error('Feedback API error');
    return (await res.json()) as WritingFeedbackResponse;
  } catch {
    return {
      correctedText: req.learnerResponse,
      explanation:
        'Estás sin conexión con el servidor ahora mismo. Tu respuesta se ha guardado localmente y quedará sincronizada al reconectar.',
      provider: 'local_heuristic',
    };
  }
}
