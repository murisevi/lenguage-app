import { expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import type { LearningEvent } from '@lenguage/core';
import { danishPack } from '@lenguage/lang-da';
import { courseVocabulary, matchesVocabulary, shuffledVocabulary, studiedVocabulary } from '../src/state/vocabulary.ts';

const groups = courseVocabulary(danishPack);
const nodes = new Map(danishPack.nodes.map(node => [node.id, node]));
const first = groups[0]!;
const base = { eventId: 'test', userId: 'test', deviceId: 'test', createdAt: new Date().toISOString(), languageId: danishPack.id };

test('the glossary finds inflections and Spanish glosses and ships the audio for each entry', () => {
  const city = first.words.find(word => word.id === 'da:by')!;
  expect(matchesVocabulary(city, ' BYEN ')).toBe(true);
  expect(matchesVocabulary(city, 'ciudad')).toBe(true);
  expect(city.formNotesEs?.byen).toContain('la ciudad');
  expect(groups.some(group => group.words.some(word => word.id === city.id && word.formsInUnit?.includes('byen')))).toBe(true);
  for (const { unit, words } of groups) {
    expect(new Set(words.map(word => word.id)).size).toBe(words.length);
    for (const id of unit.keyNodeIds) expect(words.some(word => word.id === id)).toBe(true);
    for (const word of words) {
      expect(word.glossEs.trim()).toBeTruthy();
      expect(existsSync(resolve(import.meta.dir, '../public', word.audioUrl!.slice(1)))).toBe(true);
    }
  }
});

test('free practice includes completed units without enrollment and explicitly saved words, ignoring mere visits', () => {
  const skipped = groups[1]!.unit;
  const events: LearningEvent[] = [
    { ...base, kind: 'course_unit_completed', payload: { unitId: first.unit.id, outcome: 'completed', durationMs: 10000 } },
    { ...base, kind: 'course_unit_completed', payload: { unitId: skipped.id, outcome: 'skipped', durationMs: 0 } },
    { ...base, kind: 'node_lookup', payload: { nodeId: 'da:vej', contentId: 'test', addedToSrs: false } },
    { ...base, kind: 'card_enrolled', payload: { nodeId: 'da:by', skill: 'listening_meaning', source: 'lookup' } },
    { ...base, kind: 'card_enrolled', payload: { nodeId: 'da:kort', skill: 'listening_meaning', source: 'feedback' } },
    { ...base, kind: 'card_enrolled', payload: { nodeId: 'da:tog', skill: 'listening_meaning', source: 'seed' } },
  ];
  const { units, saved, all } = studiedVocabulary(groups, events, nodes);
  expect(units.map(group => group.unit.id)).toEqual([first.unit.id]);
  expect(saved.map(word => word.id)).toEqual(['da:by', 'da:kort', 'da:tog']);
  expect(all).toHaveLength(first.words.length + 2);
  expect(all.some(word => word.id === 'da:vej')).toBe(false);
  const deck = shuffledVocabulary(all);
  expect(new Set(deck.map(word => word.id))).toEqual(new Set(all.map(word => word.id)));
});
