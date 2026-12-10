import { describe, expect, test } from 'bun:test';
import { danishPack } from '../../../packages/lang-da/src/index.ts';
import {
  audioUrlsForUnit,
  checkOffline,
  downloadUrls,
  type CacheLike,
} from '../src/state/offline.ts';

function createMemoryCache(): CacheLike {
  const store = new Map<string, Response>();
  return {
    async match(req) {
      const key = typeof req === 'string' ? req : req instanceof URL ? req.href : req.url;
      const hit = store.get(key);
      return hit ? hit.clone() : undefined;
    },
    async put(req, response) {
      const key = typeof req === 'string' ? req : req instanceof URL ? req.href : req.url;
      store.set(key, response.clone());
    },
  };
}

describe('offline audio availability & caching (11.3)', () => {
  test('audioUrlsForUnit gathers unique node, dialogue and practice audio URLs', () => {
    const firstUnit = danishPack.course![0]!.units[0]!;
    const urls = audioUrlsForUnit(danishPack, firstUnit.id);
    expect(urls.length).toBeGreaterThan(0);
    expect(new Set(urls).size).toBe(urls.length);
    expect(urls.every((u) => u.startsWith('/audio/'))).toBe(true);
  });

  test('checkOffline and downloadUrls cache missing clips and report bytes', async () => {
    const cache = createMemoryCache();
    const urls = ['/audio/a.mp3', '/audio/b.mp3', '/audio/broken.mp3'];

    const before = await checkOffline(urls, cache);
    expect(before).toEqual({ cached: 0, missing: 3, bytes: 0 });

    const fakeFetch: typeof fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('broken')) return new Response('missing', { status: 404 });
      return new Response('1234567890', { status: 200, headers: { 'content-length': '10' } });
    }) as typeof fetch;

    const dl = await downloadUrls(urls, cache, fakeFetch);
    expect(dl).toEqual({ downloaded: 2, failed: 1, bytes: 20 });

    const after = await checkOffline(urls, cache);
    expect(after).toEqual({ cached: 2, missing: 1, bytes: 20 });

    // Downloading again skips already-cached URLs.
    const second = await downloadUrls(['/audio/a.mp3', '/audio/b.mp3'], cache, fakeFetch);
    expect(second).toEqual({ downloaded: 0, failed: 0, bytes: 0 });
  });
});
