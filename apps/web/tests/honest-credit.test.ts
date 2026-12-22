import { describe, expect, test } from 'bun:test';
import { danishPack } from '@lenguage/lang-da';
import { shuffledOrder, transcriptNeededLater } from '../src/state/quiz.ts';
import { assessUnitWork, type UnitWorkInput } from '../src/state/unitWork.ts';

describe('quiz answers are not given away', () => {
  test('the conversation stays hidden while a later question depends on it', () => {
    const talk = [{ transcript: 'Det bliver 48 kroner' }, { transcript: 'Det bliver 48 kroner' }, { transcript: 'Farvel' }, {}];
    expect(talk.map((_, index) => transcriptNeededLater(talk, index))).toEqual([true, false, false, false]);
  });

  test('every option can appear in every position', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 300; i++) {
      const order = shuffledOrder(3);
      expect([...order].sort()).toEqual([0, 1, 2]);
      order.forEach((option, position) => seen.add(`${option}@${position}`));
    }
    expect(seen.size).toBe(9);
  });

  test('the right gist option does not stand out for being the longest', () => {
    const questions = danishPack.seedContents.flatMap((item) => item.gistQuestions ?? []);
    const longest = questions.filter((q) =>
      q.options.every((option, index) => index === q.correctIndex || option.length < q.options[q.correctIndex]!.length)
    );
    expect(questions.length).toBeGreaterThan(10);
    expect(longest.length / questions.length).toBeLessThanOrEqual(1 / 3);
  });
});

describe('a unit credits only what was done', () => {
  const nothing: UnitWorkInput = {
    practiceTotal: 5, practiceAnswered: 0, sentenceCount: 6, sentencesHeard: 0, dialogueMs: 0, hasProduction: true, wrote: false,
  };

  test('jumping to the last step is not completing the unit', () => {
    expect(assessUnitWork(nothing)).toEqual({ practiced: false, dialogueStudied: false, wrote: false, worked: false });
    expect(assessUnitWork({ ...nothing, practiceAnswered: 1, sentencesHeard: 1, dialogueMs: 3_000 }).worked).toBe(false);
  });

  test('practising completes it without crediting a dialogue nobody opened', () => {
    expect(assessUnitWork({ ...nothing, practiceAnswered: 5 })).toMatchObject({ worked: true, dialogueStudied: false });
  });

  test('the dialogue counts when it is played or read', () => {
    expect(assessUnitWork({ ...nothing, sentencesHeard: 3 }).dialogueStudied).toBe(true);
    expect(assessUnitWork({ ...nothing, dialogueMs: 20_000 }).dialogueStudied).toBe(true);
  });

  test('a unit with only theory can be completed', () => {
    expect(assessUnitWork({ ...nothing, practiceTotal: 0, sentenceCount: 0, hasProduction: false }).worked).toBe(true);
  });
});
