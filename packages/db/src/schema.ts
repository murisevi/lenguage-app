import {
  bigserial,
  customType,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: text('id').primaryKey(),
  email: text('email').unique(),
  displayName: text('display_name'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

/**
 * Append-only immutable event log: the single source of truth across all devices.
 * Multi-user and multi-language from Day 1 via (user_id, language_id).
 */
export const learningEvents = pgTable(
  'learning_events',
  {
    seqServer: bigserial('seq_server', { mode: 'number' }).primaryKey(),
    eventId: text('event_id').notNull(),
    userId: text('user_id').notNull(),
    languageId: text('language_id').notNull(),
    deviceId: text('device_id').notNull(),
    kind: text('kind').notNull(),
    payloadJson: jsonb('payload_json').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    receivedAt: timestamp('received_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('learning_events_event_id_uidx').on(table.eventId),
    index('learning_events_sync_idx').on(table.userId, table.languageId, table.seqServer),
  ]
);

/**
 * User-imported authentic content (DR Ligetil articles, podcast transcripts, etc.)
 * synced across mobile and desktop.
 */
export const importedContents = pgTable(
  'imported_contents',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull(),
    languageId: text('language_id').notNull(),
    title: text('title').notNull(),
    contentJson: jsonb('content_json').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('imported_contents_user_lang_idx').on(table.userId, table.languageId),
  ]
);

export const userPreferences = pgTable(
  'user_preferences',
  {
    userId: text('user_id').notNull(),
    languageId: text('language_id').notNull(),
    prefsJson: jsonb('prefs_json').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.languageId] }),
  ]
);

const bytea = customType<{ data: Uint8Array; driverData: Uint8Array }>({
  dataType: () => 'bytea',
  fromDriver: (value) => new Uint8Array(value),
});

/**
 * Audio uploaded with imported content (podcast episodes with their transcript). Kept in the
 * database so both backends need no extra storage service; clients cache the bytes offline.
 */
export const mediaFiles = pgTable(
  'media_files',
  {
    userId: text('user_id').notNull(),
    id: text('id').notNull(),
    mimeType: text('mime_type').notNull(),
    size: integer('size').notNull(),
    bytes: bytea('bytes').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.id] })]
);
