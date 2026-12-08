import { Hono, type Context } from 'hono';
import { cors } from 'hono/cors';
import {
  ImportUrlRequestSchema,
  MAX_MEDIA_BYTES,
  MAX_PULL_EVENTS,
  MediaIdSchema,
  SaveImportedContentRequestSchema,
  SyncPushRequestSchema,
  TutorExplainRequestSchema,
  WritingFeedbackRequestSchema,
  type LanguagePack,
} from '@lenguage/core';
import { danishPack } from '@lenguage/lang-da';
import { explainInContext, generateWritingFeedback, type AiOptions } from './ai.ts';
import { fetchArticle, ImportUrlError, type FetchArticleOptions } from './importer.ts';
import type { SyncStore } from './store.ts';

export interface AppOptions {
  store: SyncStore;
  authToken?: string;
  packs?: Record<string, LanguagePack>;
  ai?: AiOptions;
  importer?: FetchArticleOptions;
}

export const DEFAULT_PACKS: Record<string, LanguagePack> = { [danishPack.id]: danishPack };

export function createApp({ store, authToken, packs = DEFAULT_PACKS, ai, importer }: AppOptions) {
  const app = new Hono();

  app.use(
    '/api/*',
    cors({
      origin: '*',
      allowHeaders: ['Content-Type', 'Authorization', 'X-User-Id'],
      allowMethods: ['GET', 'POST', 'PUT', 'OPTIONS'],
    })
  );

  // Optional personal bearer-token protection (disabled when API_AUTH_TOKEN is unset in local dev)
  app.use('/api/*', async (c, next) => {
    if (c.req.path === '/api/health') return next();
    if (authToken) {
      const header = c.req.header('Authorization');
      if (header !== `Bearer ${authToken}`) {
        return c.json({ error: 'Unauthorized' }, 401);
      }
    }
    return next();
  });

  const resolveUserId = (c: Context) => c.req.header('X-User-Id')?.trim() || 'personal-default';
  const readJson = (c: Context) => c.req.json().catch(() => null);

  app.get('/api/health', (c) =>
    c.json({
      ok: true,
      backend: store.backend,
      timestamp: new Date().toISOString(),
    })
  );

  app.post('/api/sync/push', async (c) => {
    const parsed = SyncPushRequestSchema.safeParse(await readJson(c));
    if (!parsed.success) {
      return c.json({ error: 'Invalid event payload', details: parsed.error.flatten() }, 400);
    }
    const result = await store.pushEvents(resolveUserId(c), parsed.data.events);
    return c.json(result);
  });

  app.get('/api/sync/pull', async (c) => {
    const afterSeq = Math.max(0, Number(c.req.query('afterSeq') ?? '0') || 0);
    const limit = Number(c.req.query('limit') ?? MAX_PULL_EVENTS) || MAX_PULL_EVENTS;
    const languageId = c.req.query('languageId') || undefined;
    return c.json(await store.pullEvents(resolveUserId(c), languageId, afterSeq, limit));
  });

  app.get('/api/content/imported', async (c) => {
    const languageId = c.req.query('languageId') ?? 'da-DK';
    const items = await store.listImportedContents(resolveUserId(c), languageId);
    return c.json({ items });
  });

  app.post('/api/content/imported', async (c) => {
    const parsed = SaveImportedContentRequestSchema.safeParse(await readJson(c));
    if (!parsed.success) {
      return c.json({ error: 'Invalid content item', details: parsed.error.flatten() }, 400);
    }
    await store.saveImportedContent(resolveUserId(c), parsed.data.content);
    return c.json({ ok: true, id: parsed.data.content.id });
  });

  app.post('/api/import/url', async (c) => {
    const parsed = ImportUrlRequestSchema.safeParse(await readJson(c));
    if (!parsed.success) return c.json({ error: 'La dirección no es válida.' }, 400);
    try {
      return c.json(await fetchArticle(parsed.data.url, importer));
    } catch (error) {
      if (error instanceof ImportUrlError) return c.json({ error: error.message }, error.status);
      throw error;
    }
  });

  app.put('/api/media/:id', async (c) => {
    const id = MediaIdSchema.safeParse(c.req.param('id'));
    const mimeType = c.req.header('Content-Type')?.split(';')[0]?.trim() ?? '';
    if (!id.success) return c.json({ error: 'Invalid media id' }, 400);
    if (!/^audio\/[\w.+-]+$/.test(mimeType)) return c.json({ error: 'Only audio files are accepted' }, 415);
    if (Number(c.req.header('Content-Length') ?? 0) > MAX_MEDIA_BYTES) return c.json({ error: 'Audio file too large' }, 413);
    const bytes = new Uint8Array(await c.req.arrayBuffer());
    if (!bytes.byteLength) return c.json({ error: 'Empty audio file' }, 400);
    if (bytes.byteLength > MAX_MEDIA_BYTES) return c.json({ error: 'Audio file too large' }, 413);
    await store.saveMedia(resolveUserId(c), id.data, { mimeType, bytes });
    return c.json({ ok: true, id: id.data, size: bytes.byteLength });
  });

  app.get('/api/media/:id', async (c) => {
    const id = MediaIdSchema.safeParse(c.req.param('id'));
    if (!id.success) return c.json({ error: 'Invalid media id' }, 400);
    const media = await store.getMedia(resolveUserId(c), id.data);
    if (!media) return c.json({ error: 'Not found' }, 404);
    return c.body(new Uint8Array(media.bytes), 200, {
      'Content-Type': media.mimeType,
      'Content-Length': String(media.bytes.byteLength),
      'Cache-Control': 'private, max-age=31536000, immutable',
    });
  });

  const handleWritingFeedback = async (c: Context) => {
    const parsed = WritingFeedbackRequestSchema.safeParse(await readJson(c));
    if (!parsed.success) {
      return c.json({ error: 'Invalid feedback request', details: parsed.error.flatten() }, 400);
    }
    return c.json(await generateWritingFeedback(parsed.data, packs[parsed.data.languageId], ai));
  };
  app.post('/api/feedback/writing', handleWritingFeedback);
  // Original route, still called by installed copies of the app until they update.
  app.post('/api/ai/feedback', handleWritingFeedback);

  app.post('/api/tutor/explain', async (c) => {
    const parsed = TutorExplainRequestSchema.safeParse(await readJson(c));
    if (!parsed.success) {
      return c.json({ error: 'Invalid tutor request', details: parsed.error.flatten() }, 400);
    }
    return c.json(await explainInContext(parsed.data, packs[parsed.data.languageId], ai));
  });

  return app;
}
