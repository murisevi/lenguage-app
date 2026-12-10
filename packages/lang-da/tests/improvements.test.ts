import { describe, expect, test } from 'bun:test';
import { danishPack } from '../src/index.ts';

describe('lang-da · official milestones (1.4)', () => {
  test('PD1 states A1 for the written part and A2+ for the oral part, with its source', () => {
    const pd1 = danishPack.milestones.find((milestone) => milestone.id === 'da-pd1')!;
    expect(pd1.cefr).not.toContain('B1');
    expect(pd1.levels).toEqual([
      { partEs: 'Lectura y escritura', cefr: 'A1' },
      { partEs: 'Oral', cefr: 'A2+' },
    ]);
  });

  test('every official milestone links the Danish authority and says when it was checked', () => {
    for (const milestone of danishPack.milestones.filter((m) => m.id.startsWith('da-pd'))) {
      expect(milestone.sourceUrl).toStartWith('https://danskogproever.dk/');
      expect(milestone.reviewedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(milestone.canDoEs?.length).toBeGreaterThan(0);
    }
  });
});
