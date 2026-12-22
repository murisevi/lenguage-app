import { describe, expect, test } from 'bun:test';
import {
  createEventId,
  SyncPushResponseSchema,
  TranslateResponseSchema,
  TutorExplanationSchema,
  WritingFeedbackSchema,
  type ContentItem,
  type LearningEvent,
  type SyncPushResponse,
  type TranslateResponse,
  type TutorExplanation,
  type WritingFeedback,
} from '@lenguage/core';
import { danishPack } from '@lenguage/lang-da';
import { assertSafeServerConfig, createApp, resolveHostname, timingSafeTokenEqual, type AppOptions } from '../src/app.ts';
import { detectMetaCharset } from '../src/importer.ts';
import { SqliteSyncStore } from '../src/store.ts';

const jsonReq = (body: unknown, headers: Record<string, string> = {}, method = 'POST') => ({
  method,
  headers: { 'Content-Type': 'application/json', ...headers },
  body: JSON.stringify(body),
});

function makeApp(options: Partial<AppOptions> = {}) {
  return createApp({ store: new SqliteSyncStore(':memory:'), ...options });
}

function makeEnrolled(overrides: Partial<LearningEvent> = {}): LearningEvent {
  return {
    eventId: createEventId(),
    userId: 'personal-default',
    languageId: 'da-DK',
    deviceId: 'iphone-1',
    createdAt: '2026-12-08T10:00:00.000Z',
    kind: 'card_enrolled',
    payload: { nodeId: 'da:hej', skill: 'listening_meaning', source: 'seed' },
    ...overrides,
  } as LearningEvent;
}

describe('QA-01 · Partial-batch event sync & AI output clamping', () => {
  test('accepts valid events and returns rejected items with reasons instead of failing the batch', async () => {
    const app = makeApp();
    const valid1 = makeEnrolled();
    const valid2 = makeEnrolled();
    const invalidGloss = {
      eventId: 'ev-bad-gloss-0001',
      userId: 'personal-default',
      languageId: 'da-DK',
      deviceId: 'iphone-1',
      createdAt: '2026-12-08T10:01:00.000Z',
      kind: 'node_annotated',
      payload: { nodeId: 'da:raw:x', display: 'x', glossEs: 'a'.repeat(350) },
    };
    const invalidNoId = { kind: 'card_enrolled', payload: {} };

    const res = await app.request(
      '/api/sync/push',
      jsonReq({ events: [valid1, invalidGloss, valid2, invalidNoId] })
    );
    expect(res.status).toBe(200);
    const body = SyncPushResponseSchema.parse(await res.json()) as SyncPushResponse;
    expect(body.accepted).toBe(2);
    expect(body.duplicates).toBe(0);
    expect(body.latestSeq).toBe(2);
    expect(body.rejected).toHaveLength(2);
    expect(body.rejected?.[0]?.eventId).toBe('ev-bad-gloss-0001');
    expect(body.rejected?.[0]?.reason).toContain('payload.glossEs');
    expect(body.rejected?.[1]?.eventId).toBe('unknown');

    // Valid events are persisted and pullable
    const pullRes = await app.request('/api/sync/pull?afterSeq=0&languageId=da-DK');
    const pulled = (await pullRes.json()) as { events: LearningEvent[]; latestSeq: number };
    expect(pulled.events.map((e) => e.eventId)).toEqual([valid1.eventId, valid2.eventId]);
  });

  test('returns 200 with accepted=0 and current latestSeq when all events in a batch are invalid', async () => {
    const app = makeApp();
    await app.request('/api/sync/push', jsonReq({ events: [makeEnrolled()] }));

    const res = await app.request(
      '/api/sync/push',
      jsonReq({
        events: [
          { eventId: 'ev-broken-1234', kind: 'unknown_kind' },
          null,
        ],
      })
    );
    expect(res.status).toBe(200);
    const body = SyncPushResponseSchema.parse(await res.json()) as SyncPushResponse;
    expect(body.accepted).toBe(0);
    expect(body.duplicates).toBe(0);
    expect(body.latestSeq).toBe(1);
    expect(body.rejected?.map((r) => r.eventId)).toEqual(['ev-broken-1234', 'unknown']);
  });

  test('returns 400 only for malformed top-level body', async () => {
    const app = makeApp();
    expect((await app.request('/api/sync/push', jsonReq({ notEvents: [] }))).status).toBe(400);
  });

  test('clamps verbose AI writing feedback and tutor outputs to schema limits so they never poison sync', async () => {
    const verboseFeedback = {
      correctedText: `Jeg bor i København. ${'x'.repeat(4500)}`,
      naturalAlternative: `Jeg bor lige i København. ${'y'.repeat(4500)}`,
      explanation: `Explicación muy larga: ${'z'.repeat(2500)}`,
      isCorrect: false,
      issues: Array.from({ length: 15 }, (_, idx) => ({
        kind: 'spelling',
        original: `orig-${idx}-${'o'.repeat(500)}`,
        correction: `corr-${idx}-${'c'.repeat(500)}`,
        noteEs: `nota-${idx}-${'n'.repeat(700)}`,
      })),
      grammarNoteIds: Array.from({ length: 15 }, () => 'da-gram-v2'),
    };
    const fetchFeedback = (async () =>
      new Response(
        JSON.stringify({
          stop_reason: 'end_turn',
          content: [{ type: 'text', text: JSON.stringify(verboseFeedback) }],
        })
      )) as unknown as typeof fetch;

    const app = makeApp({ ai: { env: { ANTHROPIC_API_KEY: 'test-key' }, fetchImpl: fetchFeedback } });
    const res = await app.request(
      '/api/feedback/writing',
      jsonReq({
        languageId: 'da-DK',
        prompt: 'Escribe sobre ti',
        learnerResponse: 'Jeg bor i Koebenhavn.',
      })
    );
    expect(res.status).toBe(200);
    const fb = WritingFeedbackSchema.parse(await res.json()) as WritingFeedback;
    expect(fb.provider).toBe('anthropic');
    expect(fb.correctedText.length).toBeLessThanOrEqual(4000);
    expect(fb.naturalAlternative?.length ?? 0).toBeLessThanOrEqual(4000);
    expect(fb.explanation.length).toBeLessThanOrEqual(2000);
    expect(fb.issues.length).toBe(12);
    for (const issue of fb.issues) {
      expect(issue.original.length).toBeLessThanOrEqual(400);
      expect(issue.correction.length).toBeLessThanOrEqual(400);
      expect(issue.noteEs.length).toBeLessThanOrEqual(600);
    }
    expect(fb.reinforceNodeIds.length).toBeLessThanOrEqual(12);
    expect(fb.grammarNoteIds.length).toBeLessThanOrEqual(12);

    // Pushing the clamped feedback back into /api/sync/push succeeds without rejection
    const pushRes = await app.request(
      '/api/sync/push',
      jsonReq({
        events: [
          {
            ...makeEnrolled(),
            kind: 'production_feedback',
            payload: { submissionId: createEventId(), feedback: fb },
          },
        ],
      })
    );
    const pushed = (await pushRes.json()) as SyncPushResponse;
    expect(pushed.accepted).toBe(1);
    expect(pushed.rejected).toEqual([]);

    // Verbose tutor response is also clamped to TutorExplanationSchema limits
    const verboseTutor = {
      structure: `Estructura ${'s'.repeat(300)}`,
      explanation: `Explicación ${'e'.repeat(3000)}`,
      grammarNoteIds: ['da-gram-v2'],
      examples: Array.from({ length: 6 }, (_, i) => ({
        target: `Eksempel ${i} ${'t'.repeat(600)}`,
        translationEs: `Ejemplo ${i} ${'r'.repeat(600)}`,
      })),
    };
    const fetchTutor = (async () =>
      new Response(
        JSON.stringify({
          stop_reason: 'end_turn',
          content: [{ type: 'text', text: JSON.stringify(verboseTutor) }],
        })
      )) as unknown as typeof fetch;
    const tutorApp = makeApp({ ai: { env: { ANTHROPIC_API_KEY: 'test-key' }, fetchImpl: fetchTutor } });
    const tutorRes = await tutorApp.request(
      '/api/tutor/explain',
      jsonReq({ languageId: 'da-DK', sentence: 'Her regner det ofte.', focus: 'det' })
    );
    expect(tutorRes.status).toBe(200);
    const exp = TutorExplanationSchema.parse(await tutorRes.json()) as TutorExplanation;
    expect(exp.provider).toBe('anthropic');
    expect(exp.structure?.length ?? 0).toBeLessThanOrEqual(200);
    expect(exp.explanation.length).toBeLessThanOrEqual(2500);
    expect(exp.examples.length).toBeLessThanOrEqual(4);
  });
});

describe('QA-17 · Local heuristic fallback explanation alignment', () => {
  test('uses concise review.explanation instead of duplicating issue.noteEs verbatim', async () => {
    const app = makeApp({ ai: { env: {} } });
    const res = await app.request(
      '/api/feedback/writing',
      jsonReq({
        languageId: 'da-DK',
        prompt: 'Escribe sobre tu día',
        learnerResponse: 'I dag jeg cykler i regnvejr.',
      })
    );
    const fb = (await res.json()) as WritingFeedback;
    expect(fb.provider).toBe('local_heuristic');
    expect(fb.issues.length).toBe(1);
    expect(fb.explanation).toContain('V2');
    expect(fb.explanation).not.toBe(fb.issues[0]!.noteEs);
    expect(fb.explanation).not.toContain(fb.issues[0]!.noteEs);
  });

  test('gives an honest local-scope note when 0 issues are found', async () => {
    const app = makeApp({ ai: { env: {} } });
    const res = await app.request(
      '/api/feedback/writing',
      jsonReq({
        languageId: 'da-DK',
        prompt: 'Di dónde vives',
        learnerResponse: 'Jeg bor i København.',
      })
    );
    const fb = (await res.json()) as WritingFeedback;
    expect(fb.provider).toBe('local_heuristic');
    expect(fb.isCorrect).toBe(true);
    expect(fb.issues).toEqual([]);
    expect(fb.explanation).toContain('reglas revisadas');
  });
});

describe('QA-23 · AI per-provider timeout & total request budget', () => {
  test('falls back to second provider when first provider times out within total budget', async () => {
    const called: string[] = [];
    const fetchImpl = (async (url: string, init: RequestInit) => {
      called.push(url);
      if (url.includes('generativelanguage.googleapis.com')) {
        await new Promise<void>((_, reject) => {
          init.signal?.addEventListener('abort', () => reject(init.signal?.reason));
        });
      }
      const answer = {
        correctedText: 'Jeg bor i København.',
        naturalAlternative: '',
        explanation: 'Correcto.',
        isCorrect: true,
        issues: [],
        grammarNoteIds: [],
      };
      return new Response(
        JSON.stringify({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(answer) }] })
      );
    }) as unknown as typeof fetch;

    const app = makeApp({
      ai: {
        env: { GEMINI_API_KEY: 'g-key', ANTHROPIC_API_KEY: 'a-key' },
        fetchImpl,
        timeoutMs: 40,
        totalBudgetMs: 300,
      },
    });
    const res = await app.request(
      '/api/feedback/writing',
      jsonReq({ languageId: 'da-DK', prompt: 'Hola', learnerResponse: 'Jeg bor i København.' })
    );
    const fb = (await res.json()) as WritingFeedback;
    expect(fb.provider).toBe('anthropic');
    expect(called.length).toBe(2);
  });

  test('stops trying fallback providers once total budget is exhausted', async () => {
    const called: string[] = [];
    const fetchImpl = (async (url: string, init: RequestInit) => {
      called.push(url);
      await new Promise<void>((_, reject) => {
        init.signal?.addEventListener('abort', () => reject(init.signal?.reason));
      });
      return new Response('{}');
    }) as unknown as typeof fetch;

    const started = Date.now();
    const app = makeApp({
      ai: {
        env: { GEMINI_API_KEY: 'g-key', ANTHROPIC_API_KEY: 'a-key', OPENAI_API_KEY: 'o-key' },
        fetchImpl,
        timeoutMs: 80,
        totalBudgetMs: 50,
      },
    });
    const res = await app.request(
      '/api/feedback/writing',
      jsonReq({ languageId: 'da-DK', prompt: 'Hola', learnerResponse: 'Jeg bor i København.' })
    );
    const elapsed = Date.now() - started;
    const fb = (await res.json()) as WritingFeedback;
    expect(fb.provider).toBe('local_heuristic');
    expect(called.length).toBe(1);
    expect(elapsed).toBeLessThan(250);
  });
});

describe('QA-24 · API hardening (timing-safe auth, rate limiting, startup guard)', () => {
  test('timing-safe Bearer auth rejects missing/wrong/different-length tokens and allows exact match', async () => {
    expect(timingSafeTokenEqual('short', 'much-longer-secret-token')).toBe(false);
    expect(timingSafeTokenEqual('secret-token-1', 'secret-token-2')).toBe(false);
    expect(timingSafeTokenEqual('secret-token-1', 'secret-token-1')).toBe(true);

    const app = makeApp({ authToken: 'super-secret-token' });
    // Health remains public
    expect((await app.request('/api/health')).status).toBe(200);
    // Missing / wrong / shorter tokens rejected
    expect((await app.request('/api/sync/pull?afterSeq=0')).status).toBe(401);
    expect((await app.request('/api/sync/pull?afterSeq=0', { headers: { Authorization: 'Bearer nope' } })).status).toBe(401);
    expect(
      (await app.request('/api/sync/pull?afterSeq=0', { headers: { Authorization: 'Bearer super-secret-tokeN' } })).status
    ).toBe(401);
    // Exact token accepted
    expect(
      (await app.request('/api/sync/pull?afterSeq=0', { headers: { Authorization: 'Bearer super-secret-token' } })).status
    ).toBe(200);
  });

  test('sliding-window rate limiter returns 429 with Retry-After and resets after window', async () => {
    let now = 1_000_000;
    const app = makeApp({
      ai: { env: {} },
      rateLimit: { maxRequests: 2, windowMs: 60_000, now: () => now },
    });

    const payload = { languageId: 'da-DK', prompt: 'Di hola', learnerResponse: 'Hej.' };
    const r1 = await app.request('/api/feedback/writing', jsonReq(payload, { 'X-Forwarded-For': '203.0.113.10' }));
    expect(r1.status).toBe(200);
    const r2 = await app.request('/api/ai/feedback', jsonReq(payload, { 'X-Forwarded-For': '203.0.113.10' }));
    expect(r2.status).toBe(200);

    // 3rd request within window is rate limited
    const r3 = await app.request('/api/translate', jsonReq({ languageId: 'da-DK', sentences: ['Hej.'] }, { 'X-Forwarded-For': '203.0.113.10' }));
    expect(r3.status).toBe(429);
    const retryAfter = Number(r3.headers.get('Retry-After'));
    expect(retryAfter).toBeGreaterThanOrEqual(1);
    expect(retryAfter).toBeLessThanOrEqual(60);
    const errBody = (await r3.json()) as { error: string };
    expect(typeof errBody.error).toBe('string');

    // Different IP is not affected
    const otherIp = await app.request('/api/feedback/writing', jsonReq(payload, { 'X-Forwarded-For': '203.0.113.11' }));
    expect(otherIp.status).toBe(200);

    // Non-rate-limited routes like /api/sync/pull remain allowed
    expect((await app.request('/api/sync/pull?afterSeq=0', { headers: { 'X-Forwarded-For': '203.0.113.10' } })).status).toBe(200);

    // Advance past the window -> allowed again
    now += 61_000;
    const afterWindow = await app.request('/api/feedback/writing', jsonReq(payload, { 'X-Forwarded-For': '203.0.113.10' }));
    expect(afterWindow.status).toBe(200);
  });

  test('startup security guard refuses unauthenticated AI keys unless opted in', () => {
    expect(() => assertSafeServerConfig({})).not.toThrow();
    expect(() => assertSafeServerConfig({ ANTHROPIC_API_KEY: 'sk-ant' })).toThrow();
    expect(() => assertSafeServerConfig({ GEMINI_API_KEY: 'gm-key' })).toThrow();
    expect(() => assertSafeServerConfig({ OPENAI_API_KEY: 'sk-openai' })).toThrow();
    expect(() => assertSafeServerConfig({ ANTHROPIC_API_KEY: 'sk-ant', API_AUTH_TOKEN: 'tok' })).not.toThrow();
    expect(() => assertSafeServerConfig({ ANTHROPIC_API_KEY: 'sk-ant', ALLOW_UNAUTHENTICATED_AI: '1' })).not.toThrow();
  });

  test('without a token the API only listens on this machine', () => {
    expect(resolveHostname({})).toBe('127.0.0.1');
    expect(resolveHostname({ API_AUTH_TOKEN: '  ' })).toBe('127.0.0.1');
    expect(resolveHostname({ API_AUTH_TOKEN: 'tok' })).toBe('0.0.0.0');
    expect(resolveHostname({ API_HOST: '100.64.0.7' })).toBe('100.64.0.7');
  });
});

describe('QA-38 & QA-51 · Delete, rename & ordering of imported content and audio cleanup', () => {
  const makeContent = (id: string, title: string, updatedAt: string, audioMediaId?: string): ContentItem => ({
    ...danishPack.tokenizeImportedText(title, 'Jeg bor i København.', { id, now: new Date(updatedAt) }),
    updatedAt,
    ...(audioMediaId ? { audioMediaId, audioMimeType: 'audio/mpeg' } : {}),
  });

  test('renames imported content via PUT /api/contents when updatedAt is newer or equal', async () => {
    const app = makeApp();
    const initial = makeContent('da-import-rename-1', 'Original titel', '2026-12-08T10:00:00.000Z');
    await app.request('/api/contents', jsonReq({ content: initial }, {}, 'PUT'));

    // Equal updatedAt updates title
    const renamedSameTs = { ...initial, title: 'Omdøbt titel' };
    const putSame = await app.request('/api/contents', jsonReq({ content: renamedSameTs }, {}, 'PUT'));
    expect(putSame.status).toBe(200);

    // Stale older updatedAt does NOT overwrite
    const stale = { ...initial, title: 'Forældet titel', updatedAt: '2026-12-08T09:00:00.000Z' };
    await app.request('/api/contents', jsonReq({ content: stale }, {}, 'PUT'));

    const { items } = (await (await app.request('/api/content/imported?languageId=da-DK')).json()) as { items: ContentItem[] };
    expect(items.map((i) => i.title)).toEqual(['Omdøbt titel']);
  });

  test('DELETE /api/contents/:contentId removes content + unreferenced media and enforces user isolation', async () => {
    const app = makeApp();
    const audioBytes = new Uint8Array([73, 68, 51, 3, 0, 0]);
    const mediaId = 'podcast_ep_001';

    // Upload audio for owner and another user with the same mediaId
    expect((await app.request(`/api/media/${mediaId}`, { method: 'PUT', headers: { 'Content-Type': 'audio/mpeg' }, body: audioBytes })).status).toBe(200);
    expect(
      (await app.request(`/api/media/${mediaId}`, { method: 'PUT', headers: { 'Content-Type': 'audio/mpeg', 'X-User-Id': 'other' }, body: audioBytes })).status
    ).toBe(200);

    // Two contents share the same mediaId for owner
    const c1 = makeContent('da-import-pod-1', 'Episode 1', '2026-12-08T10:00:00.000Z', mediaId);
    const c2 = makeContent('da-import-pod-2', 'Episode 1 (kopi)', '2026-12-08T11:00:00.000Z', mediaId);
    await app.request('/api/content/imported', jsonReq({ content: c1 }));
    await app.request('/api/content/imported', jsonReq({ content: c2 }));

    // QA-51: listed newest updatedAt first
    const listed = (await (await app.request('/api/content/imported?languageId=da-DK')).json()) as { items: ContentItem[] };
    expect(listed.items.map((i) => i.id)).toEqual(['da-import-pod-2', 'da-import-pod-1']);

    // Other user cannot delete owner's content
    const foreignDel = await app.request('/api/contents/da-import-pod-1', { method: 'DELETE', headers: { 'X-User-Id': 'other' } });
    expect(foreignDel.status).toBe(200);
    expect(await foreignDel.json()).toEqual({ deleted: false });
    expect((await app.request(`/api/media/${mediaId}`)).status).toBe(200);

    // Deleting first content keeps shared audio because c2 still references it
    const del1 = await app.request('/api/contents/da-import-pod-1', { method: 'DELETE' });
    expect(del1.status).toBe(200);
    expect(await del1.json()).toEqual({ deleted: true });
    expect((await app.request(`/api/media/${mediaId}`)).status).toBe(200);

    // Deleting second content removes now-unreferenced audio for owner, while other user's media remains
    const del2 = await app.request('/api/contents/da-import-pod-2', { method: 'DELETE' });
    expect(del2.status).toBe(200);
    expect(await del2.json()).toEqual({ deleted: true });
    expect((await app.request(`/api/media/${mediaId}`)).status).toBe(404);
    expect((await app.request(`/api/media/${mediaId}`, { headers: { 'X-User-Id': 'other' } })).status).toBe(200);

    // Deleting non-existent content returns 200 { deleted: false }
    const delMissing = await app.request('/api/contents/does-not-exist', { method: 'DELETE' });
    expect(delMissing.status).toBe(200);
    expect(await delMissing.json()).toEqual({ deleted: false });
  });
});

describe('QA-39 · HTML <meta charset> detection in URL importer', () => {
  function encodeLatin1(str: string): Uint8Array<ArrayBuffer> {
    const out = new Uint8Array(new ArrayBuffer(str.length));
    for (let i = 0; i < str.length; i++) {
      out[i] = str.charCodeAt(i) & 0xff;
    }
    return out;
  }

  test('detects <meta charset="iso-8859-1"> and decodes Danish æ, ø, å when HTTP header omits charset', async () => {
    const html =
      '<!doctype html><html><head><meta charset="iso-8859-1"><title>Rødgrød med fløde</title></head>' +
      '<body><article><p>Vi spiser æbler og rødgrød med fløde på en båd i Århus og København.</p></article></body></html>';
    const latin1Bytes = encodeLatin1(html);
    expect(detectMetaCharset(latin1Bytes)).toBe('iso-8859-1');

    const fetchImpl = (async () =>
      new Response(latin1Bytes, { headers: { 'content-type': 'text/html' } })) as unknown as typeof fetch;
    const app = makeApp({
      importer: { fetchImpl, lookup: async () => ['93.184.216.34'] },
    });

    const res = await app.request('/api/import/url', jsonReq({ url: 'https://example.dk/legacy' }));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { title: string; text: string };
    expect(body.title).toBe('Rødgrød med fløde');
    expect(body.text).toContain('æbler');
    expect(body.text).toContain('rødgrød');
    expect(body.text).toContain('fløde');
    expect(body.text).toContain('båd');
    expect(body.text).toContain('Århus');
    expect(body.text).toContain('København');
  });

  test('detects legacy <meta http-equiv="Content-Type" content="text/html; charset=windows-1252">', async () => {
    const html =
      '<!doctype html><html><head><meta http-equiv="Content-Type" content="text/html; charset=windows-1252"><title>Åben ø</title></head>' +
      '<body><article><p>Ærlig talt bor vi på en lille grøn ø tæt på Ålborg.</p></article></body></html>';
    const bytes = encodeLatin1(html);
    expect(detectMetaCharset(bytes)).toBe('windows-1252');

    const fetchImpl = (async () =>
      new Response(bytes, { headers: { 'content-type': 'text/html' } })) as unknown as typeof fetch;
    const app = makeApp({
      importer: { fetchImpl, lookup: async () => ['93.184.216.34'] },
    });

    const res = await app.request('/api/import/url', jsonReq({ url: 'https://example.dk/win1252' }));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { title: string; text: string };
    expect(body.title).toBe('Åben ø');
    expect(body.text).toContain('Ærlig');
    expect(body.text).toContain('grøn ø');
    expect(body.text).toContain('Ålborg');
  });
});

describe('QA-44 · POST /api/translate', () => {
  test('returns 503 when no AI provider is configured', async () => {
    const app = makeApp({ ai: { env: {} } });
    const res = await app.request(
      '/api/translate',
      jsonReq({ languageId: 'da-DK', targetLanguage: 'es', sentences: ['Jeg bor i København.'] })
    );
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: 'No hay un proveedor de IA configurado para traducir.' });
  });

  test('translates sentences with configured provider and clamps overly long translations', async () => {
    const fetchImpl = (async () =>
      new Response(
        JSON.stringify({
          stop_reason: 'end_turn',
          content: [
            {
              type: 'text',
              text: JSON.stringify({
                translations: ['Vivo en Copenhague.', `Traducción larga: ${'a'.repeat(2000)}`],
              }),
            },
          ],
        })
      )) as unknown as typeof fetch;

    const app = makeApp({ ai: { env: { ANTHROPIC_API_KEY: 'test-key' }, fetchImpl } });
    const res = await app.request(
      '/api/translate',
      jsonReq({
        languageId: 'da-DK',
        targetLanguage: 'es',
        sentences: ['Jeg bor i København.', 'Det regner i dag.'],
      })
    );
    expect(res.status).toBe(200);
    const body = TranslateResponseSchema.parse(await res.json()) as TranslateResponse;
    expect(body.provider).toBe('anthropic');
    expect(body.translations).toHaveLength(2);
    expect(body.translations[0]).toBe('Vivo en Copenhague.');
    expect(body.translations[1]!.length).toBeLessThanOrEqual(1500);
  });

  test('returns 503 when provider returns mismatched sentence count, and 400 on invalid payload', async () => {
    const fetchImpl = (async () =>
      new Response(
        JSON.stringify({
          stop_reason: 'end_turn',
          content: [{ type: 'text', text: JSON.stringify({ translations: ['Solo una'] }) }],
        })
      )) as unknown as typeof fetch;

    const app = makeApp({ ai: { env: { ANTHROPIC_API_KEY: 'test-key' }, fetchImpl } });
    const res = await app.request(
      '/api/translate',
      jsonReq({ languageId: 'da-DK', sentences: ['En.', 'To.'] })
    );
    expect(res.status).toBe(503);

    const invalid = await app.request('/api/translate', jsonReq({ languageId: 'da-DK', sentences: [] }));
    expect(invalid.status).toBe(400);
  });
});
