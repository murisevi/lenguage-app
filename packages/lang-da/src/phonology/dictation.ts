import type { ContentItem, DictationItem } from '@lenguage/core';

// Each target is a functional word or a word with a reduction worth listening for.
const TARGETS = [
  ['da-seed-01-hej-s1', 'Jeg'],
  ['da-seed-01-hej-s3', 'du'],
  ['da-seed-01-hej-s5', 'lidt'],
  ['da-seed-02-bageren-s1', 'Det'],
  ['da-seed-02-bageren-s3', 'Der'],
  ['da-seed-02-bageren-s4', 'skulle'],
  ['da-seed-03-cafe-s1', 'vil'],
  ['da-seed-03-cafe-s4', 'det'],
  ['da-seed-03-cafe-s6', 'med'],
  ['da-seed-04-metro-s2', 'skal'],
  ['da-seed-04-metro-s3', 'om'],
  ['da-seed-05-cykel-s2', 'det'],
] as const;

export function buildDanishDictation(contents: ContentItem[]): DictationItem[] {
  const sentences = new Map(contents.flatMap((content) => content.sentences.map((sentence) => [sentence.id, sentence] as const)));
  return TARGETS.map(([id, answer]) => {
    const sentence = sentences.get(id);
    const match = sentence && [...sentence.text.matchAll(/[\p{L}\p{N}]+/gu)].find((word) => word[0] === answer);
    if (!sentence || !match) throw new Error(`Invalid Danish dictation target ${id}: ${answer}`);
    const before = sentence.text.slice(0, match.index);
    return { sentence, gap: { before, answer, after: sentence.text.slice(before.length + answer.length) } };
  });
}
