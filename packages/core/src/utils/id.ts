/**
 * Generates a monotonically sortable, collision-resistant event ID (UUIDv7-style).
 * Works identically in browser (Web Crypto) and Bun/Node.
 */
let lastMs = 0;
let seqCounter = 0;

export function createEventId(nowMs = Date.now()): string {
  if (nowMs === lastMs) {
    seqCounter = (seqCounter + 1) & 0xfff;
  } else {
    lastMs = nowMs;
    seqCounter = 0;
  }

  const timeHex = nowMs.toString(16).padStart(12, '0');
  const seqHex = seqCounter.toString(16).padStart(3, '0');

  const randBytes = new Uint8Array(8);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(randBytes);
  } else {
    for (let i = 0; i < randBytes.length; i++) {
      randBytes[i] = Math.floor(Math.random() * 256);
    }
  }

  const randHex = Array.from(randBytes, (b) => b.toString(16).padStart(2, '0')).join('');
  // Format as 8-4-4-4-12 UUIDv7-like string
  const part1 = timeHex.slice(0, 8);
  const part2 = timeHex.slice(8, 12);
  const part3 = `7${seqHex}`;
  const part4 = ((parseInt(randHex.slice(0, 2), 16) & 0x3f) | 0x80).toString(16).padStart(2, '0') + randHex.slice(2, 4);
  const part5 = randHex.slice(4, 16);

  return `${part1}-${part2}-${part3}-${part4}-${part5}`;
}

/** Id of the learner-side node for a word outside the pack lexicon, e.g. `da:raw:smørrebrød`. */
export function learnerDefinedNodeId(languageId: string, surface: string): string {
  return `${languageId.split('-')[0]!.toLowerCase()}:raw:${surface.normalize('NFC').toLowerCase()}`;
}

/** Nodes created for words outside a pack lexicon use ids such as `da:raw:smørrebrød`. */
export function isLearnerDefinedNodeId(nodeId: string): boolean {
  return nodeId.includes(':raw:');
}

/** The surface form stored in a learner-defined node id. */
export function learnerDefinedSurface(nodeId: string): string {
  return nodeId.slice(nodeId.indexOf(':raw:') + 5);
}
