import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { Hono, type Context } from 'hono';
import { cors } from 'hono/cors';
import { z } from 'zod';
import {
  ImportUrlRequestSchema,
  LearningEventSchema,
  MAX_MEDIA_BYTES,
  MAX_PULL_EVENTS,
  MAX_PUSH_EVENTS,
  MediaIdSchema,
  SaveImportedContentRequestSchema,
  TranslateRequestSchema,
  TutorExplainRequestSchema,
  WritingFeedbackRequestSchema,
  type LanguagePack,
  type LearningEvent,
  type SyncPushRejectedEvent,
} from '@lenguage/core';
import { danishPack } from '@lenguage/lang-da';
import { explainInContext, generateWritingFeedback, translateSentences, type AiOptions } from './ai.ts';
import { fetchArticle, ImportUrlError, type FetchArticleOptions } from './importer.ts';
import type { SyncStore } from './store.ts';

export interface RateLimitOptions {
  /** Maximum requests allowed within `windowMs` per IP + user (default: env API_RATE_LIMIT_MAX or 30). */
  maxRequests?: number;
  /** Sliding window length in ms (default: env API_RATE_LIMIT_WINDOW_MS or 60_000). */
  windowMs?: number;
  /** Clock override for deterministic tests. */
  now?: () => number;
}

export interface AppOptions {
  store: SyncStore;
  authToken?: string;
  packs?: Record<string, LanguagePack>;
  ai?: AiOptions;
  importer?: FetchArticleOptions;
  rateLimit?: RateLimitOptions;
}

export const DEFAULT_PACKS: Record<string, LanguagePack> = { [danishPack.id]: danishPack };

const DEFAULT_RATE_LIMIT_MAX = 30;
const DEFAULT_RATE_LIMIT_WINDOW_MS = 60_000;

const RATE_LIMITED_PREFIXES = [
  '/api/feedback',
  '/api/ai/feedback',
  '/api/tutor',
  '/api/import',
  '/api/translate',
  '/api/devices/pair',
] as const;

const PAIR_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const PAIR_CODE_TTL_MS = 10 * 60_000;

function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function generatePairingCode(): string {
  const bytes = randomBytes(8);
  let out = '';
  for (let i = 0; i < 8; i += 1) {
    out += PAIR_CODE_ALPHABET[bytes[i]! % PAIR_CODE_ALPHABET.length];
  }
  return out;
}

const PairDeviceRequestSchema = z.object({
  code: z.string().trim().min(6).max(16),
  name: z.string().trim().min(1).max(80),
});

const RawSyncPushRequestSchema = z.object({
  events: z.array(z.unknown()).max(MAX_PUSH_EVENTS),
});

/**
 * Constant-time token comparison using SHA-256 digests so mismatched lengths never throw or leak length via timing.
 */
export function timingSafeTokenEqual(provided: string, expected: string): boolean {
  const a = createHash('sha256').update(provided, 'utf8').digest();
  const b = createHash('sha256').update(expected, 'utf8').digest();
  return timingSafeEqual(a, b);
}

export function hasConfiguredAiKey(env: Record<string, string | undefined>): boolean {
  return Boolean(env.ANTHROPIC_API_KEY?.trim() || env.GEMINI_API_KEY?.trim() || env.OPENAI_API_KEY?.trim());
}

/**
 * Startup guard: refuses to expose paid AI keys without Bearer authentication unless explicitly opted in
 * for trusted local-only development via `ALLOW_UNAUTHENTICATED_AI=1`.
 */
export function assertSafeServerConfig(env: Record<string, string | undefined> = process.env): void {
  if (hasConfiguredAiKey(env) && !env.API_AUTH_TOKEN?.trim() && env.ALLOW_UNAUTHENTICATED_AI !== '1') {
    throw new Error(
      'Refusing to start: an AI provider key is configured without API_AUTH_TOKEN. ' +
      'Set API_AUTH_TOKEN to protect AI endpoints, or set ALLOW_UNAUTHENTICATED_AI=1 for trusted local-only use.'
    );
  }
}

/**
 * Address the server listens on. Without `API_AUTH_TOKEN` anyone who reaches the port can read and write
 * the learner's data, so only this machine may connect unless `API_HOST` says otherwise.
 */
export function resolveHostname(env: Record<string, string | undefined> = process.env): string {
  return env.API_HOST?.trim() || (env.API_AUTH_TOKEN?.trim() ? '0.0.0.0' : '127.0.0.1');
}

function formatZodIssues(error: z.ZodError): string {
  const formatted = error.issues
    .map((issue) => (issue.path.length ? `${issue.path.join('.')}: ${issue.message}` : issue.message))
    .join('; ');
  return formatted.length > 500 ? `${formatted.slice(0, 499)}…` : formatted;
}

function extractRawEventId(raw: unknown): string {
  if (raw && typeof raw === 'object' && 'eventId' in raw) {
    const id = (raw as { eventId?: unknown }).eventId;
    if (typeof id === 'string' && id.length > 0) return id;
  }
  return 'unknown';
}

function isRateLimitedPath(path: string): boolean {
  return RATE_LIMITED_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
}

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

export function createApp({ store, authToken, packs = DEFAULT_PACKS, ai, importer, rateLimit }: AppOptions) {
  const app = new Hono();

  const maxRequests =
    rateLimit?.maxRequests ?? parsePositiveInt(process.env.API_RATE_LIMIT_MAX, DEFAULT_RATE_LIMIT_MAX);
  const windowMs =
    rateLimit?.windowMs ?? parsePositiveInt(process.env.API_RATE_LIMIT_WINDOW_MS, DEFAULT_RATE_LIMIT_WINDOW_MS);
  const clock = rateLimit?.now ?? Date.now;
  const rateBuckets = new Map<string, number[]>();

  app.use(
    '/api/*',
    cors({
      origin: '*',
      allowHeaders: ['Content-Type', 'Authorization', 'X-User-Id'],
      allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    })
  );

  // Optional personal bearer-token protection (disabled when API_AUTH_TOKEN is unset in local dev).
  // Accepts either the master token or any active (non-revoked) paired device token.
  app.use('/api/*', async (c, next) => {
    if (
      c.req.path === '/api/health' ||
      c.req.method === 'OPTIONS' ||
      (c.req.path === '/api/devices/pair' && c.req.method === 'POST')
    ) {
      return next();
    }
    if (authToken) {
      const header = c.req.header('Authorization') ?? '';
      const isMaster = timingSafeTokenEqual(header, `Bearer ${authToken}`);
      if (!isMaster) {
        const bearerMatch = header.match(/^Bearer\s+(.+)$/i);
        const rawToken = bearerMatch?.[1]?.trim();
        const paired = rawToken ? await store.findActiveDeviceByTokenHash(sha256Hex(rawToken)) : null;
        if (!paired) {
          return c.json({ error: 'Unauthorized' }, 401);
        }
      }
    }
    return next();
  });

  const resolveUserId = (c: Context) => c.req.header('X-User-Id')?.trim() || 'personal-default';
  const resolveClientIp = (c: Context) =>
    c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ||
    c.req.header('x-real-ip')?.trim() ||
    'local';
  const readJson = (c: Context) => c.req.json().catch(() => null);

  // Per-IP/user sliding-window rate limiter on AI, tutor, translation and URL import routes.
  app.use('/api/*', async (c, next) => {
    if (c.req.method === 'OPTIONS' || !isRateLimitedPath(c.req.path)) return next();
    if (!Number.isFinite(maxRequests) || maxRequests <= 0) return next();

    const now = clock();
    const cutoff = now - windowMs;
    const key = `${resolveClientIp(c)}::${resolveUserId(c)}`;
    const recent = (rateBuckets.get(key) ?? []).filter((ts) => ts > cutoff);

    if (recent.length >= maxRequests) {
      rateBuckets.set(key, recent);
      const retryAfterSec = Math.max(1, Math.ceil((recent[0]! + windowMs - now) / 1000));
      c.header('Retry-After', String(retryAfterSec));
      return c.json({ error: 'Demasiadas solicitudes. Espera un momento antes de volver a intentarlo.' }, 429);
    }

    recent.push(now);
    rateBuckets.set(key, recent);

    if (rateBuckets.size > 1000) {
      for (const [bucketKey, timestamps] of rateBuckets) {
        const last = timestamps[timestamps.length - 1];
        if (last === undefined || last <= cutoff) rateBuckets.delete(bucketKey);
      }
    }

    return next();
  });

  app.get('/api/health', (c) =>
    c.json({
      ok: true,
      backend: store.backend,
      timestamp: new Date().toISOString(),
    })
  );

  app.post('/api/sync/push', async (c) => {
    const envelope = RawSyncPushRequestSchema.safeParse(await readJson(c));
    if (!envelope.success) {
      return c.json({ error: 'Invalid event payload', details: envelope.error.flatten() }, 400);
    }

    const validEvents: LearningEvent[] = [];
    const rejected: SyncPushRejectedEvent[] = [];

    for (const raw of envelope.data.events) {
      const parsed = LearningEventSchema.safeParse(raw);
      if (parsed.success) {
        validEvents.push(parsed.data);
      } else {
        rejected.push({
          eventId: extractRawEventId(raw),
          reason: formatZodIssues(parsed.error),
        });
      }
    }

    const result = await store.pushEvents(resolveUserId(c), validEvents);
    return c.json({
      accepted: result.accepted,
      duplicates: result.duplicates,
      latestSeq: result.latestSeq,
      rejected,
    });
  });

  app.get('/api/sync/pull', async (c) => {
    const afterSeq = Math.max(0, Number(c.req.query('afterSeq') ?? '0') || 0);
    const limit = Number(c.req.query('limit') ?? MAX_PULL_EVENTS) || MAX_PULL_EVENTS;
    const languageId = c.req.query('languageId') || undefined;
    return c.json(await store.pullEvents(resolveUserId(c), languageId, afterSeq, limit));
  });

  const handleListImportedContents = async (c: Context) => {
    const languageId = c.req.query('languageId') ?? 'da-DK';
    const userId = resolveUserId(c);
    const [items, deleted] = await Promise.all([
      store.listImportedContents(userId, languageId),
      store.listDeletedContents(userId),
    ]);
    return c.json({ items, deleted });
  };
  app.get('/api/content/imported', handleListImportedContents);
  app.get('/api/contents', handleListImportedContents);

  const handleSaveImportedContent = async (c: Context) => {
    const parsed = SaveImportedContentRequestSchema.safeParse(await readJson(c));
    if (!parsed.success) {
      return c.json({ error: 'Invalid content item', details: parsed.error.flatten() }, 400);
    }
    const { revived } = await store.saveImportedContent(resolveUserId(c), parsed.data.content, {
      restore: parsed.data.restore,
    });
    return c.json({ ok: true, id: parsed.data.content.id, revived });
  };
  app.post('/api/content/imported', handleSaveImportedContent);
  app.put('/api/content/imported', handleSaveImportedContent);
  app.put('/api/contents', handleSaveImportedContent);

  const handleDeleteImportedContent = async (c: Context) => {
    const contentId = c.req.param('contentId')?.trim() ?? '';
    if (!contentId || contentId.length > 120) {
      return c.json({ error: 'Invalid content id' }, 400);
    }
    const userId = resolveUserId(c);
    // A deletion made offline carries its own time; older clients send none.
    const requested = Date.parse(c.req.query('deletedAt') ?? '');
    const deletedAt = new Date(Number.isNaN(requested) ? clock() : requested).toISOString();
    const result = await store.deleteImportedContent(userId, contentId, deletedAt);
    if (result.deleted && result.audioMediaId) {
      await store.deleteMediaIfUnreferenced(userId, result.audioMediaId);
    }
    return c.json({ deleted: result.deleted });
  };
  app.delete('/api/contents/:contentId', handleDeleteImportedContent);
  app.delete('/api/content/imported/:contentId', handleDeleteImportedContent);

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

  app.post('/api/translate', async (c) => {
    const parsed = TranslateRequestSchema.safeParse(await readJson(c));
    if (!parsed.success) {
      return c.json({ error: 'Invalid translate request', details: parsed.error.flatten() }, 400);
    }
    const translated = await translateSentences(parsed.data, packs[parsed.data.languageId], ai);
    if (!translated) {
      return c.json({ error: 'No hay un proveedor de IA configurado para traducir.' }, 503);
    }
    return c.json(translated);
  });

  // Revocable device pairing (16.3)
  app.post('/api/devices/pair-code', async (c) => {
    // Only the master token may mint new pairing codes when auth is enabled.
    if (authToken) {
      const header = c.req.header('Authorization') ?? '';
      if (!timingSafeTokenEqual(header, `Bearer ${authToken}`)) {
        return c.json({ error: 'Solo el token maestro puede generar códigos de emparejamiento.' }, 403);
      }
    }
    const nowMs = clock();
    const code = generatePairingCode();
    const createdAt = new Date(nowMs).toISOString();
    const expiresAt = new Date(nowMs + PAIR_CODE_TTL_MS).toISOString();
    await store.createPairingCode(resolveUserId(c), sha256Hex(code), expiresAt, createdAt);
    return c.json({ code, expiresAt }, 201);
  });

  app.post('/api/devices/pair', async (c) => {
    const parsed = PairDeviceRequestSchema.safeParse(await readJson(c));
    if (!parsed.success) {
      return c.json({ error: 'Código o nombre de dispositivo no válido.' }, 400);
    }
    const normalizedCode = parsed.data.code.replace(/[\s-]+/g, '').toUpperCase();
    const nowIso = new Date(clock()).toISOString();
    const claimed = await store.consumePairingCode(sha256Hex(normalizedCode), nowIso);
    if (!claimed) {
      return c.json({ error: 'El código no existe, ya se usó o ha caducado.' }, 401);
    }
    const id = `dev_${randomBytes(8).toString('hex')}`;
    const token = `klg_${randomBytes(24).toString('hex')}`;
    const device = await store.createPairedDevice(claimed.userId, id, parsed.data.name, sha256Hex(token), nowIso);
    return c.json({ ...device, token }, 201);
  });

  app.get('/api/devices', async (c) => {
    const devices = await store.listPairedDevices(resolveUserId(c));
    return c.json({ devices });
  });

  app.delete('/api/devices/:id', async (c) => {
    const id = c.req.param('id');
    const revoked = await store.revokePairedDevice(resolveUserId(c), id, new Date(clock()).toISOString());
    if (!revoked) return c.json({ error: 'Dispositivo no encontrado o ya revocado.' }, 404);
    return c.json({ ok: true, id });
  });

  return app;
}
