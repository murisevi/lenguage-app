import { Database } from 'bun:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { MAX_PULL_EVENTS, type ContentItem, type DeletedContent, type LearningEvent } from '@lenguage/core';
import {
  and,
  asc,
  createPostgresDb,
  deletedContents,
  desc,
  eq,
  gt,
  importedContents,
  isNull,
  learningEvents,
  max,
  mediaFiles,
  pairedDevices,
  pairingCodes,
  sql,
  type PostgresDb,
} from '@lenguage/db';

export interface PullResult {
  events: LearningEvent[];
  /** Cursor for the next request (see `SyncPullResponseSchema`). */
  latestSeq: number;
  hasMore: boolean;
}

export interface StoredMedia {
  mimeType: string;
  bytes: Uint8Array;
}

export interface PairedDeviceInfo {
  id: string;
  name: string;
  createdAt: string;
  revokedAt?: string;
}

export interface SyncStore {
  readonly backend: 'sqlite' | 'postgres';
  pushEvents(
    userId: string,
    events: LearningEvent[]
  ): Promise<{ accepted: number; duplicates: number; latestSeq: number }>;
  pullEvents(userId: string, languageId: string | undefined, afterSeq: number, limit?: number): Promise<PullResult>;
  listImportedContents(userId: string, languageId: string): Promise<ContentItem[]>;
  /**
   * Keeps the copy with the newest `updatedAt`; another user's item with the same id is never replaced.
   * A copy older than the deletion of that text is ignored, unless `restore` is set (backup restored by hand).
   * `revived` tells that a deleted text is back, so its audio must be uploaded again.
   */
  saveImportedContent(
    userId: string,
    content: ContentItem,
    options?: { restore?: boolean }
  ): Promise<{ revived: boolean }>;
  /**
   * Deletes the text and remembers it, so other devices delete their copy on the next sync. A text edited
   * after `deletedAt` stays: the latest action of the learner wins.
   */
  deleteImportedContent(
    userId: string,
    contentId: string,
    deletedAt: string
  ): Promise<{ deleted: boolean; audioMediaId?: string }>;
  listDeletedContents(userId: string): Promise<DeletedContent[]>;
  saveMedia(userId: string, id: string, media: StoredMedia): Promise<void>;
  getMedia(userId: string, id: string): Promise<StoredMedia | undefined>;
  /** Deletes a stored media file for `userId` only if no remaining imported content of that user references it. */
  deleteMediaIfUnreferenced(userId: string, id: string): Promise<boolean>;
  createPairingCode(userId: string, codeHash: string, expiresAt: string, createdAt: string): Promise<void>;
  consumePairingCode(codeHash: string, nowIso: string): Promise<{ userId: string } | null>;
  createPairedDevice(
    userId: string,
    id: string,
    name: string,
    tokenHash: string,
    createdAt: string
  ): Promise<PairedDeviceInfo>;
  findActiveDeviceByTokenHash(tokenHash: string): Promise<{ id: string; userId: string } | null>;
  listPairedDevices(userId: string): Promise<PairedDeviceInfo[]>;
  revokePairedDevice(userId: string, id: string, revokedAt: string): Promise<boolean>;
}

function pageResult(events: LearningEvent[], limit: number, afterSeq: number, newestInScope: number): PullResult {
  const hasMore = events.length > limit;
  const page = hasMore ? events.slice(0, limit) : events;
  // A truncated page must not move the cursor past events the client has not received yet.
  const latestSeq = hasMore ? page[page.length - 1]!.seqServer! : Math.max(afterSeq, newestInScope);
  return { events: page, latestSeq, hasMore };
}

const clampLimit = (limit: number) => Math.max(1, Math.min(MAX_PULL_EVENTS, Math.floor(limit)));

/**
 * Zero-config persistent SQLite store (via bun:sqlite) for instant local dev & unit tests.
 */
export class SqliteSyncStore implements SyncStore {
  readonly backend = 'sqlite' as const;
  private db: Database;

  constructor(filePath: string) {
    if (filePath !== ':memory:') {
      mkdirSync(dirname(filePath), { recursive: true });
    }
    this.db = new Database(filePath, { create: true });
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS learning_events (
        seq_server INTEGER PRIMARY KEY AUTOINCREMENT,
        event_id TEXT NOT NULL UNIQUE,
        user_id TEXT NOT NULL,
        language_id TEXT NOT NULL,
        device_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_events_sync
        ON learning_events (user_id, language_id, seq_server);

      CREATE TABLE IF NOT EXISTS imported_contents (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        language_id TEXT NOT NULL,
        title TEXT NOT NULL,
        content_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS deleted_contents (
        user_id TEXT NOT NULL,
        content_id TEXT NOT NULL,
        deleted_at TEXT NOT NULL,
        PRIMARY KEY (user_id, content_id)
      );

      CREATE TABLE IF NOT EXISTS media_files (
        user_id TEXT NOT NULL,
        id TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        size INTEGER NOT NULL,
        bytes BLOB NOT NULL,
        created_at TEXT NOT NULL,
        PRIMARY KEY (user_id, id)
      );

      CREATE TABLE IF NOT EXISTS pairing_codes (
        code_hash TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        consumed_at TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS paired_devices (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        name TEXT NOT NULL,
        token_hash TEXT NOT NULL UNIQUE,
        created_at TEXT NOT NULL,
        revoked_at TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_paired_devices_user ON paired_devices (user_id);
    `);
  }

  async pushEvents(userId: string, events: LearningEvent[]) {
    const insert = this.db.prepare(`
      INSERT OR IGNORE INTO learning_events
        (event_id, user_id, language_id, device_id, kind, payload_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);

    let accepted = 0;
    let duplicates = 0;

    const tx = this.db.transaction((rows: LearningEvent[]) => {
      for (const ev of rows) {
        const res = insert.run(
          ev.eventId,
          userId,
          ev.languageId,
          ev.deviceId,
          ev.kind,
          JSON.stringify(ev.payload),
          ev.createdAt
        );
        if (res.changes > 0) accepted += 1;
        else duplicates += 1;
      }
    });

    tx(events);

    const row = this.db
      .prepare('SELECT COALESCE(MAX(seq_server), 0) AS latest FROM learning_events WHERE user_id = ?')
      .get(userId) as { latest: number };

    return { accepted, duplicates, latestSeq: row.latest };
  }

  async pullEvents(userId: string, languageId: string | undefined, afterSeq: number, limit = MAX_PULL_EVENTS) {
    type RawRow = {
      seq_server: number;
      event_id: string;
      user_id: string;
      language_id: string;
      device_id: string;
      kind: LearningEvent['kind'];
      payload_json: string;
      created_at: string;
    };
    const pageSize = clampLimit(limit);
    const scope = languageId ? 'user_id = ? AND language_id = ?' : 'user_id = ?';
    const scopeArgs = languageId ? [userId, languageId] : [userId];

    const rows = this.db
      .prepare(`SELECT * FROM learning_events WHERE ${scope} AND seq_server > ? ORDER BY seq_server ASC LIMIT ?`)
      .all(...scopeArgs, afterSeq, pageSize + 1) as RawRow[];

    const events: LearningEvent[] = rows.map(
      (r) =>
        ({
          eventId: r.event_id,
          userId: r.user_id,
          languageId: r.language_id,
          deviceId: r.device_id,
          kind: r.kind,
          payload: JSON.parse(r.payload_json),
          createdAt: r.created_at,
          seqServer: r.seq_server,
        }) as LearningEvent
    );

    const newest = this.db
      .prepare(`SELECT COALESCE(MAX(seq_server), 0) AS latest FROM learning_events WHERE ${scope}`)
      .get(...scopeArgs) as { latest: number };

    return pageResult(events, pageSize, afterSeq, newest.latest);
  }

  async listImportedContents(userId: string, languageId: string): Promise<ContentItem[]> {
    const rows = this.db
      .prepare(
        `SELECT content_json FROM imported_contents
         WHERE user_id = ? AND language_id = ?
         ORDER BY COALESCE(json_extract(content_json, '$.updatedAt'), created_at) DESC, created_at DESC`
      )
      .all(userId, languageId) as { content_json: string }[];

    return rows.map((r) => JSON.parse(r.content_json) as ContentItem);
  }

  async saveImportedContent(userId: string, content: ContentItem, options: { restore?: boolean } = {}) {
    const tx = this.db.transaction(() => {
      const tombstone = this.db
        .prepare('SELECT deleted_at FROM deleted_contents WHERE user_id = ? AND content_id = ?')
        .get(userId, content.id) as { deleted_at: string } | null;
      if (tombstone) {
        if (!options.restore && (content.updatedAt ?? '') <= tombstone.deleted_at) return { revived: false };
        this.db.prepare('DELETE FROM deleted_contents WHERE user_id = ? AND content_id = ?').run(userId, content.id);
      }
      this.db
        .prepare(
          `INSERT INTO imported_contents (id, user_id, language_id, title, content_json, created_at)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET title = excluded.title, content_json = excluded.content_json
           WHERE imported_contents.user_id = excluded.user_id
             AND COALESCE(json_extract(excluded.content_json, '$.updatedAt'), '')
                 >= COALESCE(json_extract(imported_contents.content_json, '$.updatedAt'), '')`
        )
        .run(
          content.id,
          userId,
          content.languageId,
          content.title,
          JSON.stringify(content),
          content.createdAt ?? new Date().toISOString()
        );
      return { revived: Boolean(tombstone) };
    });
    return tx();
  }

  async deleteImportedContent(
    userId: string,
    contentId: string,
    deletedAt: string
  ): Promise<{ deleted: boolean; audioMediaId?: string }> {
    const tx = this.db.transaction(() => {
      const existing = this.db
        .prepare('SELECT content_json FROM imported_contents WHERE id = ? AND user_id = ?')
        .get(contentId, userId) as { content_json: string } | null;
      let audioMediaId: string | undefined;
      let updatedAt: unknown;
      try {
        const parsed = JSON.parse(existing?.content_json ?? '{}') as { audioMediaId?: unknown; updatedAt?: unknown };
        updatedAt = parsed.updatedAt;
        if (typeof parsed.audioMediaId === 'string' && parsed.audioMediaId.length > 0) {
          audioMediaId = parsed.audioMediaId;
        }
      } catch {
        // Ignore malformed JSON while still deleting the row.
      }
      if (typeof updatedAt === 'string' && updatedAt > deletedAt) return { deleted: false };
      this.db
        .prepare(
          `INSERT INTO deleted_contents (user_id, content_id, deleted_at) VALUES (?, ?, ?)
           ON CONFLICT(user_id, content_id) DO UPDATE SET deleted_at = MAX(deleted_at, excluded.deleted_at)`
        )
        .run(userId, contentId, deletedAt);
      if (!existing) return { deleted: false };
      this.db.prepare('DELETE FROM imported_contents WHERE id = ? AND user_id = ?').run(contentId, userId);
      return { deleted: true, audioMediaId };
    });
    return tx();
  }

  async listDeletedContents(userId: string): Promise<DeletedContent[]> {
    return this.db
      .prepare('SELECT content_id AS contentId, deleted_at AS deletedAt FROM deleted_contents WHERE user_id = ?')
      .all(userId) as DeletedContent[];
  }

  async saveMedia(userId: string, id: string, media: StoredMedia): Promise<void> {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO media_files (user_id, id, mime_type, size, bytes, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(userId, id, media.mimeType, media.bytes.byteLength, media.bytes, new Date().toISOString());
  }

  async getMedia(userId: string, id: string): Promise<StoredMedia | undefined> {
    const row = this.db
      .prepare('SELECT mime_type, bytes FROM media_files WHERE user_id = ? AND id = ?')
      .get(userId, id) as { mime_type: string; bytes: Uint8Array } | null;
    return row ? { mimeType: row.mime_type, bytes: new Uint8Array(row.bytes) } : undefined;
  }

  async deleteMediaIfUnreferenced(userId: string, id: string): Promise<boolean> {
    const tx = this.db.transaction(() => {
      const ref = this.db
        .prepare(
          `SELECT 1 FROM imported_contents
           WHERE user_id = ? AND json_extract(content_json, '$.audioMediaId') = ?
           LIMIT 1`
        )
        .get(userId, id);
      if (ref) return false;
      const res = this.db
        .prepare('DELETE FROM media_files WHERE user_id = ? AND id = ?')
        .run(userId, id);
      return res.changes > 0;
    });
    return tx();
  }

  async createPairingCode(userId: string, codeHash: string, expiresAt: string, createdAt: string): Promise<void> {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO pairing_codes (code_hash, user_id, expires_at, consumed_at, created_at)
         VALUES (?, ?, ?, NULL, ?)`
      )
      .run(codeHash, userId, expiresAt, createdAt);
  }

  async consumePairingCode(codeHash: string, nowIso: string): Promise<{ userId: string } | null> {
    const tx = this.db.transaction(() => {
      const row = this.db
        .prepare(
          `SELECT user_id, expires_at, consumed_at FROM pairing_codes WHERE code_hash = ?`
        )
        .get(codeHash) as { user_id: string; expires_at: string; consumed_at: string | null } | null;
      if (!row || row.consumed_at !== null || row.expires_at <= nowIso) return null;
      const res = this.db
        .prepare(`UPDATE pairing_codes SET consumed_at = ? WHERE code_hash = ? AND consumed_at IS NULL`)
        .run(nowIso, codeHash);
      return res.changes > 0 ? { userId: row.user_id } : null;
    });
    return tx();
  }

  async createPairedDevice(
    userId: string,
    id: string,
    name: string,
    tokenHash: string,
    createdAt: string
  ): Promise<PairedDeviceInfo> {
    this.db
      .prepare(
        `INSERT INTO paired_devices (id, user_id, name, token_hash, created_at, revoked_at)
         VALUES (?, ?, ?, ?, ?, NULL)`
      )
      .run(id, userId, name, tokenHash, createdAt);
    return { id, name, createdAt };
  }

  async findActiveDeviceByTokenHash(tokenHash: string): Promise<{ id: string; userId: string } | null> {
    const row = this.db
      .prepare(`SELECT id, user_id FROM paired_devices WHERE token_hash = ? AND revoked_at IS NULL`)
      .get(tokenHash) as { id: string; user_id: string } | null;
    return row ? { id: row.id, userId: row.user_id } : null;
  }

  async listPairedDevices(userId: string): Promise<PairedDeviceInfo[]> {
    const rows = this.db
      .prepare(`SELECT id, name, created_at, revoked_at FROM paired_devices WHERE user_id = ? ORDER BY created_at DESC`)
      .all(userId) as { id: string; name: string; created_at: string; revoked_at: string | null }[];
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      createdAt: r.created_at,
      ...(r.revoked_at ? { revokedAt: r.revoked_at } : {}),
    }));
  }

  async revokePairedDevice(userId: string, id: string, revokedAt: string): Promise<boolean> {
    const res = this.db
      .prepare(`UPDATE paired_devices SET revoked_at = ? WHERE user_id = ? AND id = ? AND revoked_at IS NULL`)
      .run(revokedAt, userId, id);
    return res.changes > 0;
  }
}

/**
 * Production PostgreSQL store (Supabase / Neon / Docker Postgres) via Drizzle ORM.
 */
export class PostgresSyncStore implements SyncStore {
  readonly backend = 'postgres' as const;
  private db: PostgresDb;

  constructor(databaseUrl: string) {
    this.db = createPostgresDb(databaseUrl);
  }

  async pushEvents(userId: string, events: LearningEvent[]) {
    let accepted = 0;
    let duplicates = 0;

    if (events.length > 0) {
      const inserted = await this.db
        .insert(learningEvents)
        .values(
          events.map((ev) => ({
            eventId: ev.eventId,
            userId,
            languageId: ev.languageId,
            deviceId: ev.deviceId,
            kind: ev.kind,
            payloadJson: ev.payload,
            createdAt: new Date(ev.createdAt),
          }))
        )
        .onConflictDoNothing({ target: learningEvents.eventId })
        .returning({ eventId: learningEvents.eventId });

      accepted = inserted.length;
      duplicates = events.length - accepted;
    }

    const [latest] = await this.db
      .select({ latestSeq: max(learningEvents.seqServer) })
      .from(learningEvents)
      .where(eq(learningEvents.userId, userId));

    return { accepted, duplicates, latestSeq: latest?.latestSeq ?? 0 };
  }

  async pullEvents(userId: string, languageId: string | undefined, afterSeq: number, limit = MAX_PULL_EVENTS) {
    const pageSize = clampLimit(limit);
    const scope = languageId
      ? and(eq(learningEvents.userId, userId), eq(learningEvents.languageId, languageId))
      : eq(learningEvents.userId, userId);

    const rows = await this.db
      .select()
      .from(learningEvents)
      .where(and(scope, gt(learningEvents.seqServer, afterSeq)))
      .orderBy(asc(learningEvents.seqServer))
      .limit(pageSize + 1);

    const events: LearningEvent[] = rows.map(
      (r) =>
        ({
          eventId: r.eventId,
          userId: r.userId,
          languageId: r.languageId,
          deviceId: r.deviceId,
          kind: r.kind,
          payload: r.payloadJson,
          createdAt: r.createdAt.toISOString(),
          seqServer: r.seqServer,
        }) as LearningEvent
    );

    const [newest] = await this.db
      .select({ latestSeq: max(learningEvents.seqServer) })
      .from(learningEvents)
      .where(scope);

    return pageResult(events, pageSize, afterSeq, newest?.latestSeq ?? 0);
  }

  async listImportedContents(userId: string, languageId: string): Promise<ContentItem[]> {
    const rows = await this.db
      .select({ contentJson: importedContents.contentJson })
      .from(importedContents)
      .where(
        and(eq(importedContents.userId, userId), eq(importedContents.languageId, languageId))
      )
      .orderBy(
        desc(
          sql`coalesce(${importedContents.contentJson}->>'updatedAt', to_char(${importedContents.createdAt} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))`
        ),
        desc(importedContents.createdAt)
      );
    return rows.map((r) => r.contentJson as ContentItem);
  }

  async saveImportedContent(userId: string, content: ContentItem, options: { restore?: boolean } = {}) {
    return this.db.transaction(async (tx) => {
      const isTombstone = and(eq(deletedContents.userId, userId), eq(deletedContents.contentId, content.id));
      const [tombstone] = await tx.select().from(deletedContents).where(isTombstone);
      if (tombstone) {
        if (!options.restore && (content.updatedAt ?? '') <= tombstone.deletedAt) return { revived: false };
        await tx.delete(deletedContents).where(isTombstone);
      }
      await tx
        .insert(importedContents)
        .values({
          id: content.id,
          userId,
          languageId: content.languageId,
          title: content.title,
          contentJson: content,
          createdAt: content.createdAt ? new Date(content.createdAt) : new Date(),
        })
        .onConflictDoUpdate({
          target: importedContents.id,
          set: { title: content.title, contentJson: content },
          setWhere: sql`${importedContents.userId} = ${userId}
            and coalesce(${content.updatedAt ?? ''}, '') >= coalesce(${importedContents.contentJson}->>'updatedAt', '')`,
        });
      return { revived: Boolean(tombstone) };
    });
  }

  async deleteImportedContent(
    userId: string,
    contentId: string,
    deletedAt: string
  ): Promise<{ deleted: boolean; audioMediaId?: string }> {
    return this.db.transaction(async (tx) => {
      const isTarget = and(eq(importedContents.id, contentId), eq(importedContents.userId, userId));
      const [existing] = await tx
        .select({ contentJson: importedContents.contentJson })
        .from(importedContents)
        .where(isTarget)
        .for('update');
      const parsed = existing?.contentJson as { audioMediaId?: unknown; updatedAt?: unknown } | undefined;
      if (typeof parsed?.updatedAt === 'string' && parsed.updatedAt > deletedAt) return { deleted: false };
      await tx.delete(importedContents).where(isTarget);
      await tx
        .insert(deletedContents)
        .values({ userId, contentId, deletedAt })
        .onConflictDoUpdate({
          target: [deletedContents.userId, deletedContents.contentId],
          set: { deletedAt },
          setWhere: sql`${deletedContents.deletedAt} < ${deletedAt}`,
        });
      if (!existing) return { deleted: false };
      const audioMediaId =
        typeof parsed?.audioMediaId === 'string' && parsed.audioMediaId.length > 0 ? parsed.audioMediaId : undefined;
      return { deleted: true, audioMediaId };
    });
  }

  async listDeletedContents(userId: string): Promise<DeletedContent[]> {
    return this.db
      .select({ contentId: deletedContents.contentId, deletedAt: deletedContents.deletedAt })
      .from(deletedContents)
      .where(eq(deletedContents.userId, userId));
  }

  async saveMedia(userId: string, id: string, media: StoredMedia): Promise<void> {
    await this.db
      .insert(mediaFiles)
      .values({ userId, id, mimeType: media.mimeType, size: media.bytes.byteLength, bytes: media.bytes })
      .onConflictDoUpdate({
        target: [mediaFiles.userId, mediaFiles.id],
        set: { mimeType: media.mimeType, size: media.bytes.byteLength, bytes: media.bytes },
      });
  }

  async getMedia(userId: string, id: string): Promise<StoredMedia | undefined> {
    const [row] = await this.db
      .select({ mimeType: mediaFiles.mimeType, bytes: mediaFiles.bytes })
      .from(mediaFiles)
      .where(and(eq(mediaFiles.userId, userId), eq(mediaFiles.id, id)));
    return row ? { mimeType: row.mimeType, bytes: row.bytes } : undefined;
  }

  async deleteMediaIfUnreferenced(userId: string, id: string): Promise<boolean> {
    const [ref] = await this.db
      .select({ id: importedContents.id })
      .from(importedContents)
      .where(and(eq(importedContents.userId, userId), sql`${importedContents.contentJson}->>'audioMediaId' = ${id}`))
      .limit(1);
    if (ref) return false;
    const deleted = await this.db
      .delete(mediaFiles)
      .where(and(eq(mediaFiles.userId, userId), eq(mediaFiles.id, id)))
      .returning({ id: mediaFiles.id });
    return deleted.length > 0;
  }

  async createPairingCode(userId: string, codeHash: string, expiresAt: string, createdAt: string): Promise<void> {
    await this.db
      .insert(pairingCodes)
      .values({
        codeHash,
        userId,
        expiresAt: new Date(expiresAt),
        consumedAt: null,
        createdAt: new Date(createdAt),
      })
      .onConflictDoUpdate({
        target: pairingCodes.codeHash,
        set: { userId, expiresAt: new Date(expiresAt), consumedAt: null, createdAt: new Date(createdAt) },
      });
  }

  async consumePairingCode(codeHash: string, nowIso: string): Promise<{ userId: string } | null> {
    const nowDate = new Date(nowIso);
    const updated = await this.db
      .update(pairingCodes)
      .set({ consumedAt: nowDate })
      .where(and(eq(pairingCodes.codeHash, codeHash), isNull(pairingCodes.consumedAt), gt(pairingCodes.expiresAt, nowDate)))
      .returning({ userId: pairingCodes.userId });
    return updated[0] ? { userId: updated[0].userId } : null;
  }

  async createPairedDevice(
    userId: string,
    id: string,
    name: string,
    tokenHash: string,
    createdAt: string
  ): Promise<PairedDeviceInfo> {
    await this.db.insert(pairedDevices).values({
      id,
      userId,
      name,
      tokenHash,
      createdAt: new Date(createdAt),
      revokedAt: null,
    });
    return { id, name, createdAt };
  }

  async findActiveDeviceByTokenHash(tokenHash: string): Promise<{ id: string; userId: string } | null> {
    const [row] = await this.db
      .select({ id: pairedDevices.id, userId: pairedDevices.userId })
      .from(pairedDevices)
      .where(and(eq(pairedDevices.tokenHash, tokenHash), isNull(pairedDevices.revokedAt)))
      .limit(1);
    return row ?? null;
  }

  async listPairedDevices(userId: string): Promise<PairedDeviceInfo[]> {
    const rows = await this.db
      .select({
        id: pairedDevices.id,
        name: pairedDevices.name,
        createdAt: pairedDevices.createdAt,
        revokedAt: pairedDevices.revokedAt,
      })
      .from(pairedDevices)
      .where(eq(pairedDevices.userId, userId))
      .orderBy(desc(pairedDevices.createdAt));
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      createdAt: r.createdAt.toISOString(),
      ...(r.revokedAt ? { revokedAt: r.revokedAt.toISOString() } : {}),
    }));
  }

  async revokePairedDevice(userId: string, id: string, revokedAt: string): Promise<boolean> {
    const updated = await this.db
      .update(pairedDevices)
      .set({ revokedAt: new Date(revokedAt) })
      .where(and(eq(pairedDevices.userId, userId), eq(pairedDevices.id, id), isNull(pairedDevices.revokedAt)))
      .returning({ id: pairedDevices.id });
    return updated.length > 0;
  }
}

export function createSyncStore(): SyncStore {
  const dbUrl = process.env.DATABASE_URL;
  if (dbUrl && dbUrl.startsWith('postgres')) {
    return new PostgresSyncStore(dbUrl);
  }
  return new SqliteSyncStore(process.env.SQLITE_PATH ?? './data/sync.sqlite');
}
