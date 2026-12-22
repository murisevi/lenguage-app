import { describe, expect, test } from 'bun:test';
import { createEventId, type ContentItem, type LearningEvent } from '@lenguage/core';
import {
  clearQuarantinedEvent,
  deleteTake,
  getStoredPreferences,
  importBackupJson,
  listFailedUploads,
  listQuarantinedEvents,
  listTakes,
  putValidatedEvent,
  queueContentDelete,
  retryFailedUploadInDb,
  saveTake,
  type LocalCollectionLike,
  type LocalDbLike,
  type LocalTableLike,
  type MetaRow,
  type PendingContentDeleteRow,
  type StoredEventRow,
  type StoredImportedContentRow,
  type StoredMediaRow,
} from '../src/db/localDb.ts';
import {
  ApiClientError,
  requestTranslation,
  requestWritingFeedback,
  syncWithServer,
} from '../src/sync/syncEngine.ts';
import { createMemoryDb, MemoryTable } from './helpers/memoryDb.ts';

function makeValidEvent(overrides: Partial<LearningEvent> = {}): LearningEvent {
  return {
    eventId: createEventId(),
    userId: 'personal-default',
    languageId: 'da-DK',
    deviceId: 'desktop-test01',
    createdAt: new Date().toISOString(),
    kind: 'card_enrolled',
    payload: {
      nodeId: 'da:hej',
      skill: 'listening_meaning',
      source: 'seed',
    },
    ...overrides,
  } as LearningEvent;
}

function makeValidContent(overrides: Partial<ContentItem> = {}): ContentItem {
  return {
    id: 'imported-test-1',
    languageId: 'da-DK',
    sourceType: 'imported_article',
    title: 'En dag i København',
    subtitleEs: 'Artículo importado',
    levelBand: 'A1',
    estimatedMinutes: 4,
    sentences: [
      {
        id: 's-1',
        idx: 0,
        text: 'Jeg bor i København.',
        translationEs: '',
        tokens: [{ surface: 'Jeg', nodeId: 'da:jeg' }],
      },
    ],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...overrides,
  };
}

describe('localDb validation and strict JSON import (QA-01 & QA-14)', () => {
  test('putValidatedEvent rejects malformed events before writing to IndexedDB', async () => {
    const db = createMemoryDb();
    const badAnnotation = {
      eventId: createEventId(),
      userId: 'personal-default',
      languageId: 'da-DK',
      deviceId: 'desktop-test01',
      createdAt: new Date().toISOString(),
      kind: 'node_annotated',
      payload: {
        nodeId: 'da:custom:test',
        display: 'test',
        glossEs: 'x'.repeat(350), // exceeds 300-char schema limit
      },
    } as unknown as LearningEvent;

    await expect(putValidatedEvent(badAnnotation, 0, db)).rejects.toThrow(/Evento inválido/);
    expect((await db.events.toArray()).length).toBe(0);

    const valid = makeValidEvent();
    await putValidatedEvent(valid, 0, db);
    expect((await db.events.toArray()).length).toBe(1);
  });

  test('importBackupJson skips malformed events/contents/preferences and returns a structured report', async () => {
    const db = createMemoryDb();
    const validEvent = makeValidEvent();
    const validContent = makeValidContent();

    const backup = {
      format: 'klang-backup-v1',
      events: [
        validEvent,
        { eventId: 'short', kind: 'card_enrolled', payload: {} }, // invalid eventId & missing fields
        {
          ...makeValidEvent(),
          kind: 'node_annotated',
          payload: { nodeId: 'da:x', display: 'x', glossEs: 'y'.repeat(301) },
        },
      ],
      importedContents: [
        validContent,
        { id: 'bad-content', title: 'Missing languageId', sentences: [] }, // missing languageId & required fields
      ],
      preferences: {
        dailyMinutes: 25,
        maxNewPerDay: 10,
      },
    };

    const report = await importBackupJson(JSON.stringify(backup), db);
    expect(report.importedEvents).toBe(1);
    expect(report.skippedEvents).toBe(2);
    expect(report.importedContents).toBe(1);
    expect(report.skippedContents).toBe(1);
    expect(report.preferencesApplied).toBe(true);
    expect(report.warnings.length).toBe(3);
    expect(report.eventsAdded).toBe(1);
    expect(report.contentsAdded).toBe(1);

    expect((await db.events.toArray()).length).toBe(1);
    expect((await db.importedContents.toArray()).length).toBe(1);
    const prefs = await getStoredPreferences(db);
    expect(prefs.dailyMinutes).toBe(25);
    expect(prefs.maxNewPerDay).toBe(10);

    // Invalid preferences should be skipped without throwing and report preferencesApplied=false.
    const badPrefsReport = await importBackupJson(
      JSON.stringify({ preferences: { dailyMinutes: 9999, desiredRetentionReceptive: 2.5 } }),
      db
    );
    expect(badPrefsReport.preferencesApplied).toBe(false);
    expect(badPrefsReport.warnings.length).toBe(1);
    expect((await getStoredPreferences(db)).dailyMinutes).toBe(25);
  });
});

describe('syncEngine quarantine, status classification, uploads, and deletes (QA-01, QA-15, QA-38)', () => {
  test('partial push rejection quarantines bad events while uploading the remaining valid events', async () => {
    const db = createMemoryDb();
    const valid1 = makeValidEvent();
    const valid2 = makeValidEvent();
    const poisonedId = 'evt_poisoned_0001';

    // Simulate a legacy/corrupted event already sitting in IndexedDB
    await db.events.bulkPut([
      { ...valid1, synced: 0 },
      {
        eventId: poisonedId,
        userId: 'personal-default',
        languageId: 'da-DK',
        deviceId: 'desktop-test01',
        createdAt: new Date().toISOString(),
        kind: 'node_annotated',
        payload: { nodeId: 'da:x', display: 'x', glossEs: 'z'.repeat(400) },
        synced: 0,
      } as StoredEventRow,
      { ...valid2, synced: 0 },
    ]);

    const pushedEventIdBatches: string[][] = [];
    const mockFetch: typeof fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/api/sync/push')) {
        const body = JSON.parse(String(init?.body)) as { events: { eventId: string }[] };
        pushedEventIdBatches.push(body.events.map((e) => e.eventId));
        const rejected = body.events
          .filter((e) => e.eventId === poisonedId)
          .map((e) => ({ eventId: e.eventId, reason: 'payload.glossEs: String must contain at most 300 character(s)' }));
        return Response.json({
          accepted: body.events.length - rejected.length,
          duplicates: 0,
          latestSeq: 2,
          rejected,
        });
      }
      if (url.includes('/api/sync/pull')) {
        return Response.json({ events: [], latestSeq: 2, hasMore: false });
      }
      if (url.includes('/api/content/imported')) {
        return Response.json({ items: [] });
      }
      return new Response('Not found', { status: 404 });
    }) as typeof fetch;

    const first = await syncWithServer('da-DK', { db, fetch: mockFetch, isOffline: () => false });
    expect(first.status).toBe('synced');
    expect(first.pushed).toBe(2);
    expect(first.pendingCount).toBe(0);
    expect(first.quarantinedCount).toBe(1);
    expect(first.quarantinedEvents).toHaveLength(1);
    expect(first.quarantinedEvents[0]!.eventId).toBe(poisonedId);
    expect(first.quarantinedEvents[0]!.reason).toContain('300');

    // Valid events are marked synced=1; poisoned event is quarantined (synced=-1).
    expect((await db.events.get(valid1.eventId))?.synced).toBe(1);
    expect((await db.events.get(valid2.eventId))?.synced).toBe(1);
    expect((await db.events.get(poisonedId))?.synced).toBe(-1);
    expect((await db.events.get(poisonedId))?.quarantined).toBe(true);

    // Subsequent sync must NOT resend the quarantined event.
    pushedEventIdBatches.length = 0;
    const second = await syncWithServer('da-DK', { db, fetch: mockFetch, isOffline: () => false });
    expect(second.status).toBe('synced');
    expect(pushedEventIdBatches).toEqual([]);
    expect(second.quarantinedCount).toBe(1);

    // Dismissing the quarantined event removes it cleanly.
    await clearQuarantinedEvent(poisonedId, db);
    expect(await listQuarantinedEvents('da-DK', db)).toEqual([]);
  });

  test('distinguishes unauthorized (401/403), server error (5xx), and offline (network failure)', async () => {
    const db = createMemoryDb();
    await putValidatedEvent(makeValidEvent(), 0, db);

    const fetch401: typeof fetch = (async () =>
      Response.json({ error: 'Unauthorized' }, { status: 401 })) as typeof fetch;
    const res401 = await syncWithServer('da-DK', { db, fetch: fetch401, isOffline: () => false });
    expect(res401.status).toBe('unauthorized');
    expect(res401.lastError).toBe('Unauthorized');

    const fetch500: typeof fetch = (async () =>
      Response.json({ error: 'Database unavailable' }, { status: 500 })) as typeof fetch;
    const res500 = await syncWithServer('da-DK', { db, fetch: fetch500, isOffline: () => false });
    expect(res500.status).toBe('error');
    expect(res500.lastError).toBe('Database unavailable');

    const fetchNetworkFail: typeof fetch = (async () => {
      throw new TypeError('Failed to fetch');
    }) as typeof fetch;
    const resOffline = await syncWithServer('da-DK', { db, fetch: fetchNetworkFail, isOffline: () => false });
    expect(resOffline.status).toBe('offline');
  });

  test('4xx on imported content or media marks error, stops auto-retry, and allows manual retry (QA-15)', async () => {
    const db = createMemoryDb();
    const content = makeValidContent({ id: 'huge-doc', audioMediaId: 'media_too_big_1' });
    await db.importedContents.put({
      id: content.id,
      languageId: 'da-DK',
      title: content.title,
      content,
      synced: 0,
      syncStatus: 'pending',
      createdAt: content.createdAt!,
    });
    await db.media.put({
      id: 'media_too_big_1',
      mimeType: 'audio/mpeg',
      blob: new Blob(['fake-audio'], { type: 'audio/mpeg' }),
      size: 10,
      synced: 0,
      syncStatus: 'pending',
      createdAt: content.createdAt!,
    });

    let mediaUploadCalls = 0;
    let contentUploadCalls = 0;
    const mockFetch: typeof fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/api/media/') && init?.method === 'PUT') {
        mediaUploadCalls += 1;
        return Response.json({ error: 'Audio file too large' }, { status: 413 });
      }
      if (url.includes('/api/content/imported') && init?.method === 'POST') {
        contentUploadCalls += 1;
        return Response.json({ error: 'Invalid content item' }, { status: 400 });
      }
      if (url.includes('/api/sync/pull')) return Response.json({ events: [], latestSeq: 0, hasMore: false });
      if (url.includes('/api/content/imported')) return Response.json({ items: [] });
      return new Response('OK', { status: 200 });
    }) as typeof fetch;

    const first = await syncWithServer('da-DK', { db, fetch: mockFetch, isOffline: () => false });
    expect(first.status).toBe('synced');
    expect(first.pendingCount).toBe(0);
    expect(first.failedUploadsCount).toBe(2);
    expect(mediaUploadCalls).toBe(1);
    expect(contentUploadCalls).toBe(1);

    // Second sync must NOT retry 4xx-failed uploads automatically.
    await syncWithServer('da-DK', { db, fetch: mockFetch, isOffline: () => false });
    expect(mediaUploadCalls).toBe(1);
    expect(contentUploadCalls).toBe(1);

    // Manual retry resets synced=0 so next sync tries again.
    await retryFailedUploadInDb('media', 'media_too_big_1', db);
    expect((await listFailedUploads('da-DK', db)).length).toBe(1);
    await syncWithServer('da-DK', { db, fetch: mockFetch, isOffline: () => false });
    expect(mediaUploadCalls).toBe(2);
  });

  test('queued content deletion sends DELETE /api/contents/:contentId and prevents pull resurrection (QA-38)', async () => {
    const db = createMemoryDb();
    const content = makeValidContent({ id: 'delete-me-1', audioMediaId: 'audio_del_1' });
    await db.importedContents.put({
      id: content.id,
      languageId: 'da-DK',
      title: content.title,
      content,
      synced: 1,
      syncStatus: 'synced',
      createdAt: content.createdAt!,
    });
    await db.media.put({
      id: 'audio_del_1',
      mimeType: 'audio/mpeg',
      blob: new Blob(['x']),
      size: 1,
      synced: 1,
      syncStatus: 'synced',
      createdAt: content.createdAt!,
    });

    await queueContentDelete(content.id, undefined, db);
    expect(await db.importedContents.get(content.id)).toBeUndefined();
    expect(await db.media.get('audio_del_1')).toBeUndefined();

    const deletedUrls: string[] = [];
    const mockFetch: typeof fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (init?.method === 'DELETE' && url.includes('/api/contents/')) {
        deletedUrls.push(url.split('?')[0]!);
        return Response.json({ deleted: true });
      }
      if (url.includes('/api/sync/pull')) return Response.json({ events: [], latestSeq: 0, hasMore: false });
      if (url.includes('/api/content/imported')) return Response.json({ items: [] });
      return new Response('OK');
    }) as typeof fetch;

    const res = await syncWithServer('da-DK', { db, fetch: mockFetch, isOffline: () => false });
    expect(res.status).toBe('synced');
    expect(deletedUrls).toEqual(['/api/contents/delete-me-1']);
    expect((await db.pendingDeletes.toArray()).length).toBe(0);
  });
});

describe('AI request error handling, slow notice, and translation (QA-16, QA-23, QA-44)', () => {
  test('requestWritingFeedback throws ApiClientError with isClientError=true on 400 and returns null on network error', async () => {
    const req = {
      languageId: 'da-DK',
      explanationLanguage: 'es' as const,
      prompt: 'Skriv om dig selv',
      learnerResponse: 'a'.repeat(2100),
    };

    const fetch400: typeof fetch = (async () =>
      Response.json({ error: 'Invalid feedback request' }, { status: 400 })) as typeof fetch;

    let caught: unknown;
    try {
      await requestWritingFeedback(req, { fetch: fetch400, isOffline: () => false });
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(ApiClientError);
    expect((caught as ApiClientError).isClientError).toBe(true);
    expect((caught as ApiClientError).status).toBe(400);
    expect((caught as ApiClientError).message).toBe('Invalid feedback request');

    const fetchOffline: typeof fetch = (async () => {
      throw new TypeError('Failed to fetch');
    }) as typeof fetch;
    const offlineRes = await requestWritingFeedback(req, { fetch: fetchOffline, isOffline: () => false });
    expect(offlineRes).toBeNull();
  });

  test('requestWritingFeedback fires onSlow callback when response exceeds threshold (QA-23)', async () => {
    let slowFired = false;
    const slowFetch: typeof fetch = (async () => {
      await Bun.sleep(45);
      return Response.json({
        correctedText: 'Hej!',
        explanation: 'Correcto.',
        isCorrect: true,
        issues: [],
        reinforceNodeIds: [],
        grammarNoteIds: [],
        provider: 'local_heuristic',
      });
    }) as typeof fetch;

    const res = await requestWritingFeedback(
      { languageId: 'da-DK', prompt: 'Sig hej', learnerResponse: 'Hej!' },
      {
        fetch: slowFetch,
        isOffline: () => false,
        slowAfterMs: 15,
        onSlow: () => {
          slowFired = true;
        },
      }
    );
    expect(slowFired).toBe(true);
    expect(res?.isCorrect).toBe(true);
  });

  test('requestTranslation posts to /api/translate and validates response (QA-44)', async () => {
    let calledUrl = '';
    const mockFetch: typeof fetch = (async (input: RequestInfo | URL) => {
      calledUrl = String(input);
      return Response.json({
        translations: ['Vivo en Copenhague.'],
        provider: 'anthropic',
      });
    }) as typeof fetch;

    const res = await requestTranslation(
      { languageId: 'da-DK', targetLanguage: 'es', sentences: ['Jeg bor i København.'] },
      { fetch: mockFetch, isOffline: () => false }
    );
    expect(calledUrl).toBe('/api/translate');
    expect(res.translations).toEqual(['Vivo en Copenhague.']);
    expect(res.provider).toBe('anthropic');
  });
});

describe('local-only pronunciation takes (10.1)', () => {
  test('saves, lists oldest-first, deletes takes locally, and never touches sync tables', async () => {
    const db = createMemoryDb();
    const id1 = await saveTake(
      { contentId: 'c1', sentenceId: 's1', blob: new Blob(['first'], { type: 'audio/webm' }), focus: 'stod' },
      db
    );
    await Bun.sleep(5);
    const id2 = await saveTake(
      { contentId: 'c1', sentenceId: 's1', blob: new Blob(['second'], { type: 'audio/webm' }), focus: 'soft_d' },
      db
    );
    await saveTake(
      { contentId: 'c1', sentenceId: 's2', blob: new Blob(['other'], { type: 'audio/webm' }), focus: 'rhythm' },
      db
    );

    const s1Takes = await listTakes('s1', db);
    expect(s1Takes.map((t) => t.id)).toEqual([id1, id2]);
    expect(s1Takes.map((t) => t.focus)).toEqual(['stod', 'soft_d']);
    // Takes never enter synced tables (events/media).
    expect((await db.events.toArray()).length).toBe(0);
    expect((await db.media.toArray()).length).toBe(0);

    await deleteTake(id1, db);
    expect((await listTakes('s1', db)).map((t) => t.id)).toEqual([id2]);
  });
});
