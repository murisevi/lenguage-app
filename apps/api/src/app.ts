import { Hono } from 'hono';
import { cors } from 'hono/cors';
import {
  SyncPushRequestSchema,
  WritingFeedbackRequestSchema,
  type ContentItem,
} from '@lenguage/core';
import { generateWritingFeedback } from './ai.ts';
import type { SyncStore } from './store.ts';

export interface AppOptions {
  store: SyncStore;
  authToken?: string;
}

export function createApp({ store, authToken }: AppOptions) {
  const app = new Hono();

  app.use(
    '/api/*',
    cors({
      origin: '*',
      allowHeaders: ['Content-Type', 'Authorization', 'X-User-Id'],
      allowMethods: ['GET', 'POST', 'OPTIONS'],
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

  const resolveUserId = (headerVal?: string) => headerVal?.trim() || 'personal-default';

  app.get('/api/health', (c) =>
    c.json({
      ok: true,
      backend: store.backend,
      timestamp: new Date().toISOString(),
    })
  );

  app.post('/api/sync/push', async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = SyncPushRequestSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: 'Invalid event payload', details: parsed.error.flatten() }, 400);
    }

    const userId = resolveUserId(c.req.header('X-User-Id'));
    const result = await store.pushEvents(userId, parsed.data.events);
    return c.json(result);
  });

  app.get('/api/sync/pull', async (c) => {
    const userId = resolveUserId(c.req.header('X-User-Id'));
    const afterSeq = Math.max(0, Number(c.req.query('afterSeq') ?? '0') || 0);
    const languageId = c.req.query('languageId') || undefined;

    const result = await store.pullEvents(userId, languageId, afterSeq);
    return c.json(result);
  });

  app.get('/api/content/imported', async (c) => {
    const userId = resolveUserId(c.req.header('X-User-Id'));
    const languageId = c.req.query('languageId') ?? 'da-DK';
    const items = await store.listImportedContents(userId, languageId);
    return c.json({ items });
  });

  app.post('/api/content/imported', async (c) => {
    const userId = resolveUserId(c.req.header('X-User-Id'));
    const body = (await c.req.json().catch(() => null)) as { content?: ContentItem } | null;
    if (!body?.content?.id || !body.content.languageId || !body.content.title) {
      return c.json({ error: 'Invalid content item' }, 400);
    }
    await store.saveImportedContent(userId, body.content);
    return c.json({ ok: true, id: body.content.id });
  });

  app.post('/api/ai/feedback', async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = WritingFeedbackRequestSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: 'Invalid feedback request', details: parsed.error.flatten() }, 400);
    }
    const feedback = await generateWritingFeedback(parsed.data);
    return c.json(feedback);
  });

  return app;
}
