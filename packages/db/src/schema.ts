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

/** Imported contents the learner deleted, so other devices remove their copy instead of bringing it back. */
export const deletedContents = pgTable(
  'deleted_contents',
  {
    userId: text('user_id').notNull(),
    contentId: text('content_id').notNull(),
    /** ISO time as text: compared with the `updatedAt` text inside `content_json`. */
    deletedAt: text('deleted_at').notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.contentId] })]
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

/** One-time 8-character pairing codes (stored hashed) valid for 10 minutes. */
export const pairingCodes = pgTable('pairing_codes', {
  codeHash: text('code_hash').primaryKey(),
  userId: text('user_id').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  consumedAt: timestamp('consumed_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

/** Revocable per-device API tokens (stored hashed) issued by device pairing. */
export const pairedDevices = pgTable(
  'paired_devices',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull(),
    name: text('name').notNull(),
    tokenHash: text('token_hash').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('paired_devices_token_hash_uidx').on(table.tokenHash),
    index('paired_devices_user_idx').on(table.userId),
  ]
);
