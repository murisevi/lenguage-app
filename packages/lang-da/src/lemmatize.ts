import type { KnowledgeNode, NodeId } from '@lenguage/core';

/** Ordered longest-first so `-erne` is tried before `-ene` / `-er` / `-e`. */
const DANISH_SUFFIXES = ['erne', 'ene', 'ede', 'en', 'et', 'er', 'te', 's', 't', 'e'] as const;

const MIN_STEM_LENGTH = 2;

function buildBaseFormIndex(lexicon: readonly KnowledgeNode[]): Map<string, NodeId> {
  const index = new Map<string, NodeId>();
  for (const node of lexicon) {
    if (node.kind === 'mwe') continue;
    const forms = new Set<string>();
    for (const sf of node.surfaceForms ?? []) {
      forms.add(sf.normalize('NFC').toLowerCase());
    }
    // Strip common Danish display prefixes like «en », «et », «at ».
    const cleanDisplay = node.display
      .normalize('NFC')
      .toLowerCase()
      .replace(/^(?:en|et|at)\s+/u, '')
      .trim();
    if (cleanDisplay && !cleanDisplay.includes(' ')) {
      forms.add(cleanDisplay);
    }
    for (const form of forms) {
      if (!index.has(form)) index.set(form, node.id);
    }
  }
  return index;
}

const indexCache = new WeakMap<readonly KnowledgeNode[], Map<string, NodeId>>();

function getLexiconIndex(lexicon: readonly KnowledgeNode[]): Map<string, NodeId> {
  let cached = indexCache.get(lexicon);
  if (!cached) {
    cached = buildBaseFormIndex(lexicon);
    indexCache.set(lexicon, cached);
  }
  return cached;
}

/**
 * Rule-based Danish lemmatizer for imported texts.
 * Tries common Danish inflectional suffixes (`-erne`, `-ene`, `-ede`, `-en`, `-et`, `-er`, `-te`, `-s`, `-t`, `-e`),
 * including verb/noun stems ending in `-e` and doubled final consonants (`bussen` -> `bus`).
 */
export function lemmatizeDanish(surface: string, lexicon: readonly KnowledgeNode[]): NodeId | undefined {
  const normalized = surface.normalize('NFC').toLowerCase().trim();
  if (normalized.length < 3) return undefined;
  const index = getLexiconIndex(lexicon);

  // Direct hit (not inferred, though callers usually check exact surface lookup first).
  const direct = index.get(normalized);
  if (direct) return direct;

  for (const suffix of DANISH_SUFFIXES) {
    if (!normalized.endsWith(suffix)) continue;
    const stem = normalized.slice(0, normalized.length - suffix.length);
    if (stem.length < MIN_STEM_LENGTH) continue;

    // 1. Exact stem match (e.g. `toget` -> `tog`, `morgenen` -> `morgen`, `cyklerne` -> `cykel` handled below)
    const exact = index.get(stem);
    if (exact) return exact;

    // 2. Stem + `-e` (e.g. `købte` -> `købe`, `boede` -> `bo`/`boe`, `cykler` -> `cykle`, `kaffen` -> `kaffe`)
    const withE = index.get(`${stem}e`);
    if (withE) return withE;

    // 3. Undouble final consonant (e.g. `bussen` -> `bus`, `koppen` -> `kop`, `varmt` doesn't double)
    if (stem.length >= 3 && stem[stem.length - 1] === stem[stem.length - 2]) {
      const undoubled = stem.slice(0, -1);
      const hit = index.get(undoubled) ?? index.get(`${undoubled}e`);
      if (hit) return hit;
    }

    // 4. Syncopated `-el` / `-er` / `-en` stems (e.g. `cyklen` -> `cykel`, `cyklerne` -> `cykel`)
    if (stem.length >= 3 && /[lrn]$/.test(stem) && !/[aeiouyæøå]/.test(stem[stem.length - 2]!)) {
      const unsyncopated = `${stem.slice(0, -1)}e${stem[stem.length - 1]}`;
      const hit = index.get(unsyncopated);
      if (hit) return hit;
    }
  }

  return undefined;
}
