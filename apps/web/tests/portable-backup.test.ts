import { describe, expect, test } from 'bun:test';
import { createEventId, type ContentItem, type LearningEvent } from '@lenguage/core';
import {
  describeBackup,
  exportPortableBackup,
  importPortableBackup,
  putValidatedEvent,
} from '../src/db/localDb.ts';
import { createMemoryDb } from './helpers/memoryDb.ts';

const episode: ContentItem = {
  id: 'da-import-episode1',
  languageId: 'da-DK',
  sourceType: 'imported_podcast',
  title: 'Episode 1',
  subtitleEs: 'Pódcast',
  levelBand: 'A1',
  estimatedMinutes: 2,
  audioMediaId: 'media-episode-0001',
  audioMimeType: 'audio/mpeg',
  durationMs: 4000,
  timingSource: 'tapped',
  sentences: [
    { id: 's1', idx: 0, text: 'Hej.', translationEs: 'Hola.', startMs: 0, endMs: 1500, tokens: [{ surface: 'Hej', nodeId: 'da:hej' }] },
    { id: 's2', idx: 1, text: 'Farvel.', translationEs: 'Adiós.', startMs: 1500, endMs: 4000, tokens: [{ surface: 'Farvel', nodeId: 'da:farvel' }] },
  ],
};

async function profileWithEpisode() {
  const db = createMemoryDb();
  const event: LearningEvent = {
    eventId: createEventId(),
    userId: 'personal-default',
    languageId: 'da-DK',
    deviceId: 'iphone-test01',
    createdAt: '2026-12-10T10:00:00.000Z',
    kind: 'node_annotated',
    payload: { nodeId: 'da-user:farvel', display: 'farvel', glossEs: 'adiós' },
  };
  await putValidatedEvent(event, 1, db);
  await db.importedContents.put({ id: episode.id, languageId: 'da-DK', title: episode.title, content: episode, synced: 1, createdAt: '2026-12-10T09:00:00.000Z' });
  const audio = new Uint8Array(3000).map((_, i) => (i * 7) % 256);
  await db.media.put({ id: 'media-episode-0001', mimeType: 'audio/mpeg', blob: new Blob([audio], { type: 'audio/mpeg' }), size: audio.length, synced: 1, createdAt: '2026-12-10T09:00:00.000Z' });
  return { db, audio };
}

describe('portable backup with audio (1.5)', () => {
  test('restores an episode, its timings, annotations and audio on an empty device without a server', async () => {
    const { db, audio } = await profileWithEpisode();
    const file = await exportPortableBackup(db);
    expect(describeBackup(file)).toMatchObject({ format: 'klang-backup-v2', events: 1, contents: 1, media: 1, mediaBytes: 3000, contentsWithoutAudio: 0 });

    const empty = createMemoryDb();
    const report = await importPortableBackup(file, empty);
    expect(report.importedEvents).toBe(1);
    expect(report.importedContents).toBe(1);
    expect(report.importedMedia).toBe(1);

    const restored = await empty.importedContents.get(episode.id);
    expect(restored?.content.sentences.map((s) => [s.startMs, s.endMs])).toEqual([[0, 1500], [1500, 4000]]);
    const media = await empty.media.get('media-episode-0001');
    expect(new Uint8Array(await media!.blob.arrayBuffer())).toEqual(audio);
    expect((await empty.events.toArray())[0]?.kind).toBe('node_annotated');
  });

  test('rejects a damaged audio file without writing anything', async () => {
    const { db } = await profileWithEpisode();
    const file = JSON.parse(await exportPortableBackup(db));
    file.media[0].base64 = btoa('not the same audio at all');
    const empty = createMemoryDb();
    await expect(importPortableBackup(JSON.stringify(file), empty)).rejects.toThrow('No se ha restaurado nada');
    expect(await empty.events.toArray()).toHaveLength(0);
    expect(await empty.importedContents.toArray()).toHaveLength(0);
  });

  test('a v1 backup still restores and reports the audio it lacks', async () => {
    const { db } = await profileWithEpisode();
    const v2 = JSON.parse(await exportPortableBackup(db));
    const v1 = JSON.stringify({ ...v2, format: 'klang-backup-v1', media: undefined });
    expect(describeBackup(v1).contentsWithoutAudio).toBe(1);
    const report = await importPortableBackup(v1, createMemoryDb());
    expect(report.importedContents).toBe(1);
    expect(report.importedMedia).toBe(0);
  });
});
