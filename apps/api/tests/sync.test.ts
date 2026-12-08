import { describe, expect, test } from 'bun:test';
import { createEventId, type LearningEvent } from '@lenguage/core';
import { createApp } from '../src/app.ts';
import { SqliteSyncStore } from '../src/store.ts';

describe('apps/api · Local-First Event Sync & Feedback', () => {
  test('idempotent push and multi-device pull work cleanly without duplicates', async () => {
    const store = new SqliteSyncStore(':memory:');
    const app = createApp({ store });

    const ev1: LearningEvent = {
      eventId: createEventId(),
      userId: 'personal-default',
      languageId: 'da-DK',
      deviceId: 'iphone-1',
      createdAt: '2026-12-02T10:00:00.000Z',
      kind: 'card_enrolled',
      payload: { nodeId: 'da:rugbroed', skill: 'listening_meaning', source: 'seed' },
    };

    const ev2: LearningEvent = {
      eventId: createEventId(),
      userId: 'personal-default',
      languageId: 'da-DK',
      deviceId: 'iphone-1',
      createdAt: '2026-12-02T10:02:00.000Z',
      kind: 'recall_review',
      payload: {
        nodeId: 'da:rugbroed',
        skill: 'listening_meaning',
        passed: true,
        latencyMs: 1350,
        replays: 0,
      },
    };

    // Push from iPhone
    const res1 = await app.request('/api/sync/push', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ events: [ev1, ev2] }),
    });
    expect(res1.status).toBe(200);
    const body1 = (await res1.json()) as { accepted: number; duplicates: number; latestSeq: number };
    expect(body1.accepted).toBe(2);
    expect(body1.duplicates).toBe(0);
    expect(body1.latestSeq).toBe(2);

    // Re-pushing the same events (e.g. after flaky mobile network) is 100% idempotent
    const resDup = await app.request('/api/sync/push', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ events: [ev1, ev2] }),
    });
    const bodyDup = (await resDup.json()) as { accepted: number; duplicates: number; latestSeq: number };
    expect(bodyDup.accepted).toBe(0);
    expect(bodyDup.duplicates).toBe(2);

    // Desktop pulls from cursor 0
    const resPull = await app.request('/api/sync/pull?afterSeq=0&languageId=da-DK');
    expect(resPull.status).toBe(200);
    const pulled = (await resPull.json()) as { events: LearningEvent[]; latestSeq: number };
    expect(pulled.events.length).toBe(2);
    expect(pulled.latestSeq).toBe(2);
    expect(pulled.events[0]!.seqServer).toBe(1);
    expect(pulled.events[1]!.seqServer).toBe(2);

    // Subsequent pull from cursor 2 returns empty delta
    const resPull2 = await app.request('/api/sync/pull?afterSeq=2&languageId=da-DK');
    const pulled2 = (await resPull2.json()) as { events: LearningEvent[]; latestSeq: number };
    expect(pulled2.events.length).toBe(0);
  });

  test('writing feedback catches Danish V2 mistake in heuristic fallback', async () => {
    const store = new SqliteSyncStore(':memory:');
    const app = createApp({ store, ai: { env: {} } });

    const res = await app.request('/api/ai/feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        languageId: 'da-DK',
        explanationLanguage: 'es',
        prompt: 'Escribe una frase empezando por I dag',
        learnerResponse: 'I dag jeg cykler i regnvejr.',
      }),
    });

    expect(res.status).toBe(200);
    const fb = (await res.json()) as { explanation: string; provider: string };
    expect(fb.explanation).toContain('V2');
  });
});
