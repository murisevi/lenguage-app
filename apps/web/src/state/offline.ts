import type { LanguagePack } from '@lenguage/core';

export const OFFLINE_AUDIO_CACHE = 'klang-audio-offline-v1';

export interface CacheLike {
  match(request: string | URL | Request): Promise<Response | undefined>;
  put(request: string | URL | Request, response: Response): Promise<void>;
}

export interface OfflineCheckResult {
  cached: number;
  missing: number;
  bytes: number;
}

export interface DownloadResult {
  downloaded: number;
  failed: number;
  bytes: number;
}

/** Collects all unique audio URLs needed to study a guided course unit offline. */
export function audioUrlsForUnit(pack: LanguagePack, unitId: string): string[] {
  const unit = (pack.course ?? []).flatMap((m) => m.units).find((u) => u.id === unitId);
  if (!unit) return [];

  const urls = new Set<string>();
  const nodeMap = new Map(pack.nodes.map((n) => [n.id, n]));

  for (const nodeId of unit.keyNodeIds) {
    const url = nodeMap.get(nodeId)?.audioUrl;
    if (url) urls.add(url);
  }

  for (const card of unit.theoryCards) {
    for (const ex of card.examples) {
      if (ex.audioUrl) urls.add(ex.audioUrl);
    }
  }

  for (const item of unit.practiceItems) {
    if ('audioUrl' in item && item.audioUrl) urls.add(item.audioUrl);
    if (item.kind === 'build_sentence' && pack.courseTokenAudioUrl) {
      for (const token of item.tokens) {
        urls.add(pack.courseTokenAudioUrl(token));
      }
    }
  }

  if (unit.dialogueContentId) {
    const dialogue = pack.seedContents.find((c) => c.id === unit.dialogueContentId);
    for (const sentence of dialogue?.sentences ?? []) {
      if (sentence.audioUrl) urls.add(sentence.audioUrl);
      if (sentence.slowAudioUrl) urls.add(sentence.slowAudioUrl);
    }
  }

  return [...urls];
}

async function openDefaultCache(): Promise<CacheLike | null> {
  if (typeof caches === 'undefined') return null;
  return caches.open(OFFLINE_AUDIO_CACHE);
}

async function responseSizeBytes(response: Response): Promise<number> {
  const header = response.headers.get('content-length');
  if (header) {
    const parsed = Number.parseInt(header, 10);
    if (Number.isFinite(parsed) && parsed >= 0) return parsed;
  }
  try {
    const clone = response.clone();
    return (await clone.arrayBuffer()).byteLength;
  } catch {
    return 0;
  }
}

/** Checks how many URLs are already present in the offline cache (and their total size in bytes). */
export async function checkOffline(
  urls: readonly string[],
  cache?: CacheLike
): Promise<OfflineCheckResult> {
  const unique = [...new Set(urls.filter(Boolean))];
  if (unique.length === 0) return { cached: 0, missing: 0, bytes: 0 };

  const target = cache ?? (await openDefaultCache());
  if (!target) return { cached: 0, missing: unique.length, bytes: 0 };

  let cached = 0;
  let missing = 0;
  let bytes = 0;

  for (const url of unique) {
    const hit = await target.match(url);
    if (hit) {
      cached += 1;
      bytes += await responseSizeBytes(hit);
    } else {
      missing += 1;
    }
  }

  return { cached, missing, bytes };
}

/** Fetches and stores every missing URL into the offline audio cache. */
export async function downloadUrls(
  urls: readonly string[],
  cache?: CacheLike,
  fetchImpl: typeof fetch = fetch
): Promise<DownloadResult> {
  const unique = [...new Set(urls.filter(Boolean))];
  const target = cache ?? (await openDefaultCache());
  if (!target) return { downloaded: 0, failed: unique.length, bytes: 0 };

  let downloaded = 0;
  let failed = 0;
  let bytes = 0;

  for (const url of unique) {
    const existing = await target.match(url);
    if (existing) continue;
    try {
      const response = await fetchImpl(url);
      if (!response.ok) {
        failed += 1;
        continue;
      }
      const size = await responseSizeBytes(response);
      await target.put(url, response.clone());
      downloaded += 1;
      bytes += size;
    } catch {
      failed += 1;
    }
  }

  return { downloaded, failed, bytes };
}

export interface StorageDiagnostics {
  usageBytes?: number;
  quotaBytes?: number;
  persisted?: boolean;
  canPersist: boolean;
}

export async function readStorageDiagnostics(): Promise<StorageDiagnostics> {
  if (typeof navigator === 'undefined' || !navigator.storage) {
    return { canPersist: false };
  }
  let usageBytes: number | undefined;
  let quotaBytes: number | undefined;
  let persisted: boolean | undefined;
  try {
    if (typeof navigator.storage.estimate === 'function') {
      const est = await navigator.storage.estimate();
      usageBytes = est.usage;
      quotaBytes = est.quota;
    }
  } catch {
    // ignore browser restrictions
  }
  try {
    if (typeof navigator.storage.persisted === 'function') {
      persisted = await navigator.storage.persisted();
    }
  } catch {
    // ignore
  }
  return {
    usageBytes,
    quotaBytes,
    persisted,
    canPersist: typeof navigator.storage.persist === 'function',
  };
}
