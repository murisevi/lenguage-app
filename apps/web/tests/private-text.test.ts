import { describe, expect, test } from 'bun:test';
import { createEventId, projectLearnerState, type LearningEvent } from '@lenguage/core';
import { createApp } from '../../api/src/app.ts';
import { SqliteSyncStore } from '../../api/src/store.ts';
import { exportFullBackup, importBackupJson, putValidatedEvent, rowToEvent, type LocalDbLike } from '../src/db/localDb.ts';
import { syncWithServer } from '../src/sync/syncEngine.ts';
import { createMemoryDb } from './helpers/memoryDb.ts';

const SECRET = 'Jeg er træt af mit arbejde';

function createServer() {
  const app = createApp({ store: new SqliteSyncStore(':memory:') });
  const sent: string[] = [];
  const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (typeof init?.body === 'string') sent.push(init.body);
    return app.request(String(input), init);
  }) as typeof fetch;
  return {
    sent,
    sync: (db: LocalDbLike, localOnly: boolean) =>
      syncWithServer('da-DK', { db, fetch: fetchFn, isOffline: () => false, localOnly: () => localOnly }),
  };
}

const event = (kind: LearningEvent['kind'], payload: unknown) =>
  ({
    eventId: createEventId(),
    userId: 'personal-default',
    languageId: 'da-DK',
    deviceId: 'mobile-1',
    createdAt: new Date().toISOString(),
    kind,
    payload,
  }) as LearningEvent;

const submission = () => event('production_submission', { prompt: 'Escribe', responseText: SECRET, durationMs: 60_000 });
const correction = (submissionId: string) =>
  event('production_feedback', {
    submissionId,
    feedback: {
      correctedText: SECRET, explanation: 'Bien.', isCorrect: true, issues: [], reinforceNodeIds: [], grammarNoteIds: [],
      provider: 'local_heuristic',
    },
  });
const rewrite = (submissionId: string) =>
  event('production_rewrite', { submissionId, text: SECRET, matchesCorrection: true, hintsUsed: 0 });
const draft = () => event('unit_progress_saved', { unitId: 'u1', stepId: 'production', practiceIdx: 0, draft: SECRET, activeMs: 5 });
const everyTextKind = () => {
  const text = submission();
  return [
    text, correction(text.eventId), rewrite(text.eventId), draft(),
    event('field_log', { situationId: 'bakery', heard: SECRET, missing: SECRET, outcome: 'partial' }),
    event('exam_task_attempt', { taskId: 't1', responseText: SECRET, rubric: { a: 1 } }),
    event('content_issue_reported', { contentId: 'c1', kind: 'other', note: SECRET }),
  ];
};

const project = async (db: LocalDbLike) => projectLearnerState((await db.events.toArray()).map(rowToEvent));

describe('«Solo local» keeps the learner’s sentences on the device', () => {
  test('no event kind takes them to the server, and the progress without text still syncs', async () => {
    const { sync, sent } = createServer();
    const phone = createMemoryDb();
    for (const item of everyTextKind()) await putValidatedEvent(item, 0, phone, { localOnly: true });
    expect((await sync(phone, true)).status).toBe('synced');
    expect((await sync(phone, false)).pendingCount).toBe(0); // changing the mode later does not release them
    expect(sent.join()).not.toContain(SECRET);

    const here = await project(phone);
    expect(here.productionSubmissions[0]).toMatchObject({ responseText: SECRET, status: 'ready' });
    expect(here.unitProgress.get('u1')?.draft).toBe(SECRET);

    const laptop = createMemoryDb();
    await sync(laptop, false);
    const there = await project(laptop);
    expect(there.productionSubmissions).toEqual([]);
    expect(there.unitProgress.get('u1')).toMatchObject({ stepId: 'production', draft: undefined });
    expect(there.fieldLogs).toHaveLength(1);
  });

  test('covers texts still waiting to sync when the mode is turned on', async () => {
    const { sync, sent } = createServer();
    const phone = createMemoryDb();
    for (const item of everyTextKind()) await putValidatedEvent(item, 0, phone);
    await sync(phone, true);
    expect(sent.join()).not.toContain(SECRET);
  });

  test('later corrections and rewrites of a private text stay private in automatic mode', async () => {
    const { sync, sent } = createServer();
    const phone = createMemoryDb();
    const text = submission();
    await putValidatedEvent(text, 0, phone, { localOnly: true });
    await putValidatedEvent(correction(text.eventId), 0, phone);
    await putValidatedEvent(rewrite(text.eventId), 0, phone);
    await sync(phone, false);
    expect(sent.join()).not.toContain(SECRET);
  });

  test('a backup keeps them, still private on the device that restores it', async () => {
    const { sync, sent } = createServer();
    const phone = createMemoryDb();
    await putValidatedEvent(submission(), 0, phone, { localOnly: true });
    const restored = createMemoryDb();
    await importBackupJson(await exportFullBackup(phone), restored);
    await sync(restored, false);
    expect((await project(restored)).productionSubmissions[0]?.responseText).toBe(SECRET);
    expect(sent.join()).not.toContain(SECRET);
  });

  test('in automatic mode texts reach the other devices as before', async () => {
    const { sync } = createServer();
    const phone = createMemoryDb();
    const laptop = createMemoryDb();
    await putValidatedEvent(submission(), 0, phone);
    await sync(phone, false);
    await sync(laptop, false);
    expect((await project(laptop)).productionSubmissions[0]?.responseText).toBe(SECRET);
  });
});
