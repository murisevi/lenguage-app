import { describe, expect, test } from 'bun:test';
import type { ContentItem } from '@lenguage/core';
import { createApp } from '../../api/src/app.ts';
import { SqliteSyncStore } from '../../api/src/store.ts';
import { exportPortableBackup, importPortableBackup, queueContentDelete, type LocalDbLike } from '../src/db/localDb.ts';
import { syncWithServer } from '../src/sync/syncEngine.ts';
import { createMemoryDb } from './helpers/memoryDb.ts';

const TEXT_ID = 'da-import-1';
const AUDIO_ID = 'audio_import_1';
const at = (minute: number) => `2026-12-20T10:${String(minute).padStart(2, '0')}:00.000Z`;

/** The real API in memory, shared by every simulated device. */
function createServer() {
  const app = createApp({ store: new SqliteSyncStore(':memory:') });
  const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) =>
    app.request(String(input), init)) as typeof fetch;
  return {
    sync: (db: LocalDbLike) => syncWithServer('da-DK', { db, fetch: fetchFn, isOffline: () => false }),
    hasAudio: async () => (await app.request(`/api/media/${AUDIO_ID}`)).status === 200,
  };
}

async function writeText(db: LocalDbLike, title: string, updatedAt: string) {
  const content: ContentItem = {
    id: TEXT_ID,
    languageId: 'da-DK',
    sourceType: 'imported_podcast',
    title,
    subtitleEs: '',
    levelBand: 'A1',
    estimatedMinutes: 1,
    sentences: [{ id: 's1', idx: 0, text: 'Hej.', translationEs: '', tokens: [{ surface: 'Hej', nodeId: 'da:hej' }] }],
    createdAt: at(0),
    updatedAt,
    audioMediaId: AUDIO_ID,
  };
  await db.importedContents.put({
    id: TEXT_ID, languageId: 'da-DK', title, content, synced: 0, syncStatus: 'pending', createdAt: at(0),
  });
}

async function addAudio(db: LocalDbLike) {
  const blob = new Blob(['ID3'], { type: 'audio/mpeg' });
  await db.media.put({ id: AUDIO_ID, mimeType: 'audio/mpeg', blob, size: 3, synced: 0, createdAt: at(0) });
}

async function deleteText(db: LocalDbLike, deletedAt: string) {
  await queueContentDelete(TEXT_ID, undefined, db);
  await db.pendingDeletes.update(TEXT_ID, { deletedAt });
}

const titleOn = async (db: LocalDbLike) => (await db.importedContents.get(TEXT_ID))?.title;

async function twoDevicesWithTheText() {
  const { sync, hasAudio } = createServer();
  const phone = createMemoryDb();
  const laptop = createMemoryDb();
  await writeText(phone, 'Podcast', at(1));
  await addAudio(phone);
  await addAudio(laptop);
  await sync(phone);
  await sync(laptop);
  expect(await titleOn(laptop)).toBe('Podcast');
  return { sync, hasAudio, phone, laptop };
}

describe('deleting an imported text on one of two devices', () => {
  test('removes the text and its audio from the other device, and it never comes back', async () => {
    const { sync, hasAudio, phone, laptop } = await twoDevicesWithTheText();
    await deleteText(phone, at(5));
    await sync(phone);
    await sync(laptop);
    expect(await titleOn(laptop)).toBeUndefined();
    expect(await laptop.media.get(AUDIO_ID)).toBeUndefined();
    expect(await hasAudio()).toBe(false);

    // A third device still holding an older edit cannot bring it back either.
    const tablet = createMemoryDb();
    await writeText(tablet, 'Copia vieja', at(3));
    await sync(tablet);
    await sync(phone);
    expect(await titleOn(tablet)).toBeUndefined();
    expect(await titleOn(phone)).toBeUndefined();
  });

  test('an edit made after the deletion wins, with its audio, whatever the order of the syncs', async () => {
    for (const deleteArrivesFirst of [true, false]) {
      const { sync, hasAudio, phone, laptop } = await twoDevicesWithTheText();
      await deleteText(phone, at(5));
      await writeText(laptop, 'Editado después', at(8));
      if (deleteArrivesFirst) await sync(phone);
      await sync(laptop);
      await sync(phone);
      expect(await titleOn(laptop)).toBe('Editado después');
      expect(await titleOn(phone)).toBe('Editado después');

      expect(await hasAudio()).toBe(true);
      expect((await sync(laptop)).pendingCount).toBe(0);
    }
  });

  test('restoring a backup brings a deleted text back on every device', async () => {
    const { sync, hasAudio, phone, laptop } = await twoDevicesWithTheText();
    const backup = await exportPortableBackup(phone);
    await deleteText(phone, at(5));
    await sync(phone);
    await sync(laptop);
    await importPortableBackup(backup, phone);
    await sync(phone);
    await sync(laptop);
    expect(await titleOn(phone)).toBe('Podcast');
    expect(await titleOn(laptop)).toBe('Podcast');
    expect(await hasAudio()).toBe(true);
  });
});
