import { Database } from 'bun:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import type { ContentItem, LearningEvent } from '@lenguage/core';
import {
  and,
  asc,
  createPostgresDb,
  eq,
  gt,
  importedContents,
  learningEvents,
  max,
  type PostgresDb,
} from '@lenguage/db';

export interface SyncStore {
  readonly backend: 'sqlite' | 'postgres';
  pushEvents(
    userId: string,
    events: LearningEvent[]
  ): Promise<{ accepted: number; duplicates: number; latestSeq: number }>;
  pullEvents(
    userId: string,
    languageId: string | undefined,
    afterSeq: number
  ): Promise<{ events: LearningEvent[]; latestSeq: number }>;
  listImportedContents(userId: string, languageId: string): Promise<ContentItem[]>;
  saveImportedContent(userId: string, content: ContentItem): Promise<void>;
}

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

  async pullEvents(userId: string, languageId: string | undefined, afterSeq: number) {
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

    const rows = (
      languageId
        ? this.db
            .prepare(
              `SELECT * FROM learning_events
               WHERE user_id = ? AND language_id = ? AND seq_server > ?
               ORDER BY seq_server ASC LIMIT 1000`
            )
            .all(userId, languageId, afterSeq)
        : this.db
            .prepare(
              `SELECT * FROM learning_events
               WHERE user_id = ? AND seq_server > ?
               ORDER BY seq_server ASC LIMIT 1000`
            )
            .all(userId, afterSeq)
    ) as RawRow[];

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

    const latestRow = this.db
      .prepare('SELECT COALESCE(MAX(seq_server), 0) AS latest FROM learning_events WHERE user_id = ?')
      .get(userId) as { latest: number };

    return { events, latestSeq: latestRow.latest };
  }

  async listImportedContents(userId: string, languageId: string): Promise<ContentItem[]> {
    const rows = this.db
      .prepare(
        `SELECT content_json FROM imported_contents
         WHERE user_id = ? AND language_id = ?
         ORDER BY created_at DESC`
      )
      .all(userId, languageId) as { content_json: string }[];

    return rows.map((r) => JSON.parse(r.content_json) as ContentItem);
  }

  async saveImportedContent(userId: string, content: ContentItem): Promise<void> {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO imported_contents
          (id, user_id, language_id, title, content_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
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

  async pullEvents(userId: string, languageId: string | undefined, afterSeq: number) {
    const condition = languageId
      ? and(
          eq(learningEvents.userId, userId),
          eq(learningEvents.languageId, languageId),
          gt(learningEvents.seqServer, afterSeq)
        )
      : and(eq(learningEvents.userId, userId), gt(learningEvents.seqServer, afterSeq));

    const rows = await this.db
      .select()
      .from(learningEvents)
      .where(condition)
      .orderBy(asc(learningEvents.seqServer))
      .limit(1000);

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

    const [latest] = await this.db
      .select({ latestSeq: max(learningEvents.seqServer) })
      .from(learningEvents)
      .where(eq(learningEvents.userId, userId));

    return { events, latestSeq: latest?.latestSeq ?? 0 };
  }

  async listImportedContents(userId: string, languageId: string): Promise<ContentItem[]> {
    const rows = await this.db
      .select({ contentJson: importedContents.contentJson })
      .from(importedContents)
      .where(
        and(eq(importedContents.userId, userId), eq(importedContents.languageId, languageId))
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
      });
  }
}

export function createSyncStore(): SyncStore {
  const dbUrl = process.env.DATABASE_URL;
  if (dbUrl && dbUrl.startsWith('postgres')) {
    return new PostgresSyncStore(dbUrl);
  }
  return new SqliteSyncStore(process.env.SQLITE_PATH ?? './data/sync.sqlite');
}
