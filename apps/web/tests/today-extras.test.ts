import { describe, expect, test } from 'bun:test';
import { projectLearnerState, recommendTodayAction, type LearningEvent } from '@lenguage/core';
import { danishPack } from '@lenguage/lang-da';
import { buildTodayExtras } from '../src/state/todayExtras.ts';

const meta = (id: string, createdAt: string) => ({
  eventId: `evt-extra-${id.padStart(4, '0')}`,
  userId: 'user-1',
  languageId: 'da-DK',
  deviceId: 'pc-1',
  createdAt,
});

describe('Hoy · writing follow-up (6.1)', () => {
  const events: LearningEvent[] = [
    { ...meta('1', '2026-12-06T10:00:00.000Z'), kind: 'production_submission', payload: { prompt: 'p', responseText: 'I dag jeg cykler.', durationMs: 60_000 } },
    {
      ...meta('2', '2026-12-06T10:00:05.000Z'),
      kind: 'production_feedback',
      payload: {
        submissionId: 'evt-extra-0001',
        feedback: {
          correctedText: 'I dag cykler jeg.',
          explanation: 'V2',
          isCorrect: false,
          issues: [{ kind: 'word_order', original: 'jeg cykler', correction: 'cykler jeg', noteEs: 'V2' }],
          reinforceNodeIds: [],
          grammarNoteIds: [],
          provider: 'local_heuristic',
        },
      },
    },
  ];
  const now = new Date('2026-12-10T18:00:00Z');

  test('a due follow-up becomes a Hoy action that opens /write with its id', () => {
    const projection = projectLearnerState(events, undefined, now, { timeZoneOffsetMinutes: 0 });
    const extras = buildTodayExtras(danishPack, projection, now, 0);
    expect(extras).toEqual([
      expect.objectContaining({ kind: 'writing_followup', to: '/write', search: { followUp: 'evt-extra-0001' }, minutes: 3 }),
    ]);
    const plan = recommendTodayAction({
      pack: danishPack, projection, events, now, availableMinutes: 20, context: 'text_only', dueCount: 0, sessionMinutes: 18, extras, timeZoneOffsetMinutes: 0,
    });
    expect([plan.primary, ...plan.secondary].some((action) => action.kind === 'writing_followup')).toBe(true);
  });

  test('nothing before the third day', () => {
    const early = new Date('2026-12-08T18:00:00Z');
    const projection = projectLearnerState(events, undefined, early, { timeZoneOffsetMinutes: 0 });
    expect(buildTodayExtras(danishPack, projection, early, 0)).toEqual([]);
  });
});
