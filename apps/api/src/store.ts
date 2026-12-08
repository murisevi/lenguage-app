import { Database } from 'bun:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { MAX_PULL_EVENTS, type ContentItem, type LearningEvent } from '@lenguage/core';
import {
  and,
  asc,
  createPostgresDb,
  desc,
  eq,
  gt,
  importedContents,
  learningEvents,
  max,
  mediaFiles,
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

export interface SyncStore {
  readonly backend: 'sqlite' | 'postgres';
  pushEvents(
    userId: string,
    events: LearningEvent[]
  ): Promise<{ accepted: number; duplicates: number; latestSeq: number }>;
  pullEvents(userId: string, languageId: string | undefined, afterSeq: number, limit?: number): Promise<PullResult>;
  listImportedContents(userId: string, languageId: string): Promise<ContentItem[]>;
  /** Keeps the copy with the newest `updatedAt`; another user's item with the same id is never replaced. */
  saveImportedContent(userId: string, content: ContentItem): Promise<void>;
  deleteImportedContent(userId: string, contentId: string): Promise<{ deleted: boolean; audioMediaId?: string }>;
  saveMedia(userId: string, id: string, media: StoredMedia): Promise<void>;
  getMedia(userId: string, id: string): Promise<StoredMedia | undefined>;
  /** Deletes a stored media file for `userId` only if no remaining imported content of that user references it. */
  deleteMediaIfUnreferenced(userId: string, id: string): Promise<boolean>;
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

      CREATE TABLE IF NOT EXISTS media_files (
        user_id TEXT NOT NULL,
        id TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        size INTEGER NOT NULL,
        bytes BLOB NOT NULL,
        created_at TEXT NOT NULL,
        PRIMARY KEY (user_id, id)
      );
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

  async saveImportedContent(userId: string, content: ContentItem): Promise<void> {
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
  }

  async deleteImportedContent(userId: string, contentId: string): Promise<{ deleted: boolean; audioMediaId?: string }> {
    const tx = this.db.transaction(() => {
      const existing = this.db
        .prepare('SELECT content_json FROM imported_contents WHERE id = ? AND user_id = ?')
        .get(contentId, userId) as { content_json: string } | null;
      if (!existing) return { deleted: false };
      let audioMediaId: string | undefined;
      try {
        const parsed = JSON.parse(existing.content_json) as { audioMediaId?: unknown };
        if (typeof parsed.audioMediaId === 'string' && parsed.audioMediaId.length > 0) {
          audioMediaId = parsed.audioMediaId;
        }
      } catch {
        // Ignore malformed JSON while still deleting the row.
      }
      const res = this.db
        .prepare('DELETE FROM imported_contents WHERE id = ? AND user_id = ?')
        .run(contentId, userId);
      return res.changes > 0 ? { deleted: true, audioMediaId } : { deleted: false };
    });
    return tx();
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

  async saveImportedContent(userId: string, content: ContentItem): Promise<void> {
    await this.db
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
  }

  async deleteImportedContent(userId: string, contentId: string): Promise<{ deleted: boolean; audioMediaId?: string }> {
    const [removed] = await this.db
      .delete(importedContents)
      .where(and(eq(importedContents.id, contentId), eq(importedContents.userId, userId)))
      .returning({ contentJson: importedContents.contentJson });
    if (!removed) return { deleted: false };
    const parsed = removed.contentJson as { audioMediaId?: unknown } | null;
    const audioMediaId =
      parsed && typeof parsed.audioMediaId === 'string' && parsed.audioMediaId.length > 0
        ? parsed.audioMediaId
        : undefined;
    return { deleted: true, audioMediaId };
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
}

export function createSyncStore(): SyncStore {
  const dbUrl = process.env.DATABASE_URL;
  if (dbUrl && dbUrl.startsWith('postgres')) {
    return new PostgresSyncStore(dbUrl);
  }
  return new SqliteSyncStore(process.env.SQLITE_PATH ?? './data/sync.sqlite');
}
