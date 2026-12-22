import { describe, expect, test } from 'bun:test';
import { createEventId, type ContentItem, type LearningEvent, type TutorExplanation, type WritingFeedback } from '@lenguage/core';
import { danishPack } from '@lenguage/lang-da';
import { createApp, type AppOptions } from '../src/app.ts';
import { extractArticle, isPrivateAddress } from '../src/importer.ts';
import { SqliteSyncStore } from '../src/store.ts';

const json = (body: unknown, headers: Record<string, string> = {}) => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json', ...headers },
  body: JSON.stringify(body),
});

function makeApp(options: Partial<AppOptions> = {}) {
  return createApp({ store: new SqliteSyncStore(':memory:'), ...options });
}

function enrolled(languageId = 'da-DK', at = '2026-12-07T10:00:00.000Z'): LearningEvent {
  return {
    eventId: createEventId(),
    userId: 'personal-default',
    languageId,
    deviceId: 'pc-1',
    createdAt: at,
    kind: 'card_enrolled',
    payload: { nodeId: 'da:hej', skill: 'listening_meaning', source: 'seed' },
  };
}

describe('sync pagination and new event kinds', () => {
  test('a truncated pull keeps the cursor on the last delivered event', async () => {
    const app = makeApp();
    const events = Array.from({ length: 5 }, () => enrolled());
    await app.request('/api/sync/push', json({ events: [...events.slice(0, 2), enrolled('de-DE'), ...events.slice(2)] }));

    const pages: number[][] = [];
    let cursor = 0;
    for (let guard = 0; guard < 5; guard++) {
      const res = await app.request(`/api/sync/pull?afterSeq=${cursor}&languageId=da-DK&limit=2`);
      const body = (await res.json()) as { events: LearningEvent[]; latestSeq: number; hasMore: boolean };
      pages.push(body.events.map((event) => event.seqServer!));
      cursor = body.latestSeq;
      if (!body.hasMore) break;
    }
    // seq 3 belongs to de-DK and is skipped without being lost for the Danish cursor.
    expect(pages).toEqual([[1, 2], [4, 5], [6]]);
    expect(cursor).toBe(6);
  });

  test('more than 500 events in one push is rejected, so clients must send batches', async () => {
    const app = makeApp();
    const res = await app.request('/api/sync/push', json({ events: Array.from({ length: 501 }, () => enrolled()) }));
    expect(res.status).toBe(400);
  });

  test('deferred feedback and learner glosses are accepted as events', async () => {
    const app = makeApp();
    const feedback: WritingFeedback = {
      correctedText: 'I dag cykler jeg.', explanation: 'V2', isCorrect: false,
      issues: [{ kind: 'word_order', original: 'I dag jeg cykler', correction: 'I dag cykler jeg', noteEs: 'V2' }],
      reinforceNodeIds: [], grammarNoteIds: ['da-gram-v2'], provider: 'local_heuristic',
    };
    const base = enrolled();
    const res = await app.request('/api/sync/push', json({
      events: [
        { ...base, kind: 'production_feedback', payload: { submissionId: createEventId(), feedback } },
        { ...base, eventId: createEventId(), kind: 'node_annotated', payload: { nodeId: 'da:raw:elsker', display: 'elsker', glossEs: 'ama' } },
      ],
    }));
    expect(await res.json()).toMatchObject({ accepted: 2, duplicates: 0 });
  });
});

describe('imported content and media', () => {
  const content = (updatedAt: string, title = 'Nyhed'): ContentItem => ({
    ...danishPack.tokenizeImportedText(title, 'Jeg bor i København.', { id: 'da-import-shared', now: new Date(updatedAt) }),
    updatedAt,
  });

  test('keeps the newest copy and never overwrites another user', async () => {
    const app = makeApp();
    await app.request('/api/content/imported', json({ content: content('2026-12-07T10:00:00.000Z', 'Ny') }));
    await app.request('/api/content/imported', json({ content: content('2026-12-07T09:00:00.000Z', 'Gammel') }));
    await app.request('/api/content/imported', json({ content: content('2026-12-07T11:00:00.000Z', 'Fremmed') }, { 'X-User-Id': 'someone-else' }));
    const { items } = (await (await app.request('/api/content/imported?languageId=da-DK')).json()) as { items: ContentItem[] };
    expect(items.map((item) => item.title)).toEqual(['Ny']);
    const invalid = await app.request('/api/content/imported', json({ content: { id: 'x', title: 'Sin campos' } }));
    expect(invalid.status).toBe(400);
  });

  test('stores audio per user and refuses other file types', async () => {
    const app = makeApp();
    const bytes = new Uint8Array([73, 68, 51, 4, 0, 0]);
    const put = await app.request('/api/media/episode_0001', { method: 'PUT', headers: { 'Content-Type': 'audio/mpeg' }, body: bytes });
    expect(put.status).toBe(200);
    const got = await app.request('/api/media/episode_0001');
    expect(got.headers.get('content-type')).toBe('audio/mpeg');
    expect(new Uint8Array(await got.arrayBuffer())).toEqual(bytes);
    expect((await app.request('/api/media/episode_0001', { headers: { 'X-User-Id': 'other' } })).status).toBe(404);
    expect((await app.request('/api/media/episode_0002', { method: 'PUT', headers: { 'Content-Type': 'text/html' }, body: bytes })).status).toBe(415);
    expect((await app.request('/api/media/..%2Fetc', { method: 'PUT', headers: { 'Content-Type': 'audio/mpeg' }, body: bytes })).status).toBe(400);
  });
});

describe('writing feedback', () => {
  const request = { languageId: 'da-DK', prompt: 'Escribe sobre tu día', learnerResponse: 'I dag jeg cykler i regnvejr.' };

  test('without providers the pack rules correct V2 and name the structure to reinforce', async () => {
    const app = makeApp({ ai: { env: {} } });
    const res = await app.request('/api/feedback/writing', json(request));
    const feedback = (await res.json()) as WritingFeedback;
    expect(feedback).toMatchObject({
      provider: 'local_heuristic',
      correctedText: 'I dag cykler jeg i regnvejr.',
      isCorrect: false,
      grammarNoteIds: ['da-gram-v2'],
    });
    expect(feedback.explanation).toContain('V2');
    // Word-order swap does not change the words themselves, so unchanged words are not suggested for reinforcement.
    expect(feedback.reinforceNodeIds).toEqual([]);
  });

  test('uses a configured provider with a JSON schema and validates its answer', async () => {
    const calls: { url: string; body: Record<string, unknown>; headers: Record<string, string> }[] = [];
    const fetchImpl = (async (url: string, init: RequestInit) => {
      calls.push({ url, body: JSON.parse(String(init.body)), headers: init.headers as Record<string, string> });
      const answer = {
        correctedText: 'Jeg vil gerne have en kaffe.',
        naturalAlternative: 'Jeg vil gerne have en kaffe, tak.',
        explanation: '«kaffe» es de género común.',
        isCorrect: false,
        issues: [{ kind: 'gender', original: 'et kaffe', correction: 'en kaffe', noteEs: 'Género común.' }],
        grammarNoteIds: ['da-gram-gender-def', 'invented-note'],
      };
      return new Response(JSON.stringify({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(answer) }] }));
    }) as unknown as typeof fetch;
    const app = makeApp({ ai: { env: { ANTHROPIC_API_KEY: 'test-key' }, fetchImpl } });
    const res = await app.request('/api/feedback/writing', json({ ...request, learnerResponse: 'Jeg vil gerne have et kaffe.' }));
    const feedback = (await res.json()) as WritingFeedback;

    expect(feedback.provider).toBe('anthropic');
    expect(feedback.grammarNoteIds).toEqual(['da-gram-gender-def']);
    expect(feedback.reinforceNodeIds).toEqual(['da:en']);
    const call = calls[0]!;
    expect(call.url).toBe('https://api.anthropic.com/v1/messages');
    expect(call.headers['anthropic-version']).toBe('2026-10-21');
    expect(call.body.model).toBe('claude-haiku-5-5');
    expect(call.body).not.toHaveProperty('temperature');
    expect((call.body.output_config as { format: { type: string } }).format.type).toBe('json_schema');
  });

  test('falls back to the pack rules when the provider answer is invalid', async () => {
    const fetchImpl = (async () => new Response(JSON.stringify({ content: [{ type: 'text', text: '{"nope":1}' }] }))) as unknown as typeof fetch;
    const app = makeApp({ ai: { env: { ANTHROPIC_API_KEY: 'test-key' }, fetchImpl } });
    const feedback = (await (await app.request('/api/ai/feedback', json(request))).json()) as WritingFeedback;
    expect(feedback.provider).toBe('local_heuristic');
    expect(feedback.correctedText).toBe('I dag cykler jeg i regnvejr.');
  });
});

describe('contextual tutor', () => {
  test('explains inversion locally when no provider is configured', async () => {
    const app = makeApp({ ai: { env: {} } });
    const res = await app.request('/api/tutor/explain', json({
      languageId: 'da-DK', sentence: 'Her regner det ofte.', translationEs: 'Aquí llueve a menudo.', focus: 'det',
    }));
    const answer = (await res.json()) as TutorExplanation;
    expect(answer.provider).toBe('local_heuristic');
    expect(answer.grammarNoteIds).toContain('da-gram-v2');
    expect(answer.explanation).toContain('V2');
  });
});

describe('URL importer', () => {
  const page = `<!doctype html><html><head><title>Fallback</title>
    <meta property="og:title" content="Ny metro &aring;bner"><meta property="og:site_name" content="DR"></head>
    <body><nav><p>Forside og menu med mange links her</p></nav><article><h1>Ny metro åbner</h1>
    <p>I dag åbner den nye metrolinje i København for passagererne.</p><script>track()</script>
    <p>Mange mennesker venter allerede ved stationen &laquo;Nørreport&raquo;.</p></article>
    <footer><p>Kontakt redaktionen på telefon og e-mail i dag</p></footer></body></html>`;

  test('extracts the title and the article paragraphs only', () => {
    expect(extractArticle(page)).toEqual({
      title: 'Ny metro åbner',
      siteName: 'DR',
      paragraphs: [
        'I dag åbner den nye metrolinje i København for passagererne.',
        'Mange mennesker venter allerede ved stationen «Nørreport».',
      ],
    });
  });

  test('recognises private and loopback addresses', () => {
    for (const address of ['127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.1.10', '169.254.169.254', '::1', 'fd00::1', '::ffff:10.0.0.1',
      // The same private targets spelled in other ways
      '::ffff:7f00:1', '::ffff:c0a8:101', '0:0:0:0:0:ffff:a00:1', '::7f00:1', '64:ff9b::7f00:1', '2002:c0a8:101::1', 'fe80::1%eth0', 'fec0::1', '::', 'ff02::1']) {
      expect(isPrivateAddress(address)).toBe(true);
    }
    for (const address of ['93.184.216.34', '2a00:1450:4001:80b::200e', '::ffff:93.184.216.34', '64:ff9b::5db8:d822']) expect(isPrivateAddress(address)).toBe(false);
  });

  test('fetches public pages and blocks private targets, also after a redirect', async () => {
    const hosts: Record<string, string> = { 'www.dr.dk': '93.184.216.34', 'evil.example': '93.184.216.35', 'intranet.example': '10.0.0.5' };
    const fetchImpl = (async (url: URL) => {
      if (url.hostname === 'evil.example') return new Response(null, { status: 302, headers: { location: 'http://intranet.example/admin' } });
      if (url.pathname === '/audio.mp3') return new Response('ID3', { headers: { 'content-type': 'audio/mpeg' } });
      return new Response(page, { headers: { 'content-type': 'text/html; charset=utf-8' } });
    }) as unknown as typeof fetch;
    const app = makeApp({ importer: { fetchImpl, lookup: async (hostname) => [hosts[hostname] ?? '203.0.113.9'] } });

    const ok = await app.request('/api/import/url', json({ url: 'https://www.dr.dk/ligetil/metro' }));
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ title: 'Ny metro åbner', paragraphs: 2 });

    for (const url of ['http://localhost:8787/api/health', 'http://192.168.1.1/', 'http://[::ffff:127.0.0.1]:8787/api/health', 'http://[::ffff:c0a8:101]/', 'https://evil.example/', 'file:///etc/passwd']) {
      expect((await app.request('/api/import/url', json({ url }))).status).toBe(400);
    }
    expect((await app.request('/api/import/url', json({ url: 'https://www.dr.dk/audio.mp3' }))).status).toBe(415);
  });
});
