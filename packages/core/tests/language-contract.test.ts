import { describe, expect, test } from 'bun:test';
import {
  computeContentCoverage,
  DEFAULT_LEARNER_PREFERENCES,
  getCourseProgress,
  getMissionState,
  planDailySession,
  projectLearnerState,
  recommendTodayAction,
  type LearningEvent,
} from '../src/index.ts';
import { solariTestPack } from './fixtures/test-pack.ts';

describe('language-agnostic core contract with a second fictional language (16.2)', () => {
  const now = new Date('2026-12-10T10:00:00.000Z');

  test('runs import, coverage, SRS review, local writing review, course, Hoy and mission without Danish assumptions', () => {
    // 1. Import & coverage
    const imported = solariTestPack.tokenizeImportedText('Nota Solari', 'Salo! Mi vola pana. Mi vola luna.');
    expect(imported.sentences).toHaveLength(3);

    const events: LearningEvent[] = [
      {
        eventId: 'sol-e1',
        userId: 'u1',
        deviceId: 'd1',
        languageId: 'sol-XX',
        createdAt: '2026-12-01T10:00:00.000Z',
        kind: 'node_marked_known',
        payload: { nodeId: 'sol:salo', known: true },
      },
      {
        eventId: 'sol-e2',
        userId: 'u1',
        deviceId: 'd1',
        languageId: 'sol-XX',
        createdAt: '2026-12-01T10:01:00.000Z',
        kind: 'node_marked_known',
        payload: { nodeId: 'sol:mi', known: true },
      },
      {
        eventId: 'sol-e3',
        userId: 'u1',
        deviceId: 'd1',
        languageId: 'sol-XX',
        createdAt: '2026-12-01T10:02:00.000Z',
        kind: 'node_marked_known',
        payload: { nodeId: 'sol:vola', known: true },
      },
      {
        eventId: 'sol-e4',
        userId: 'u1',
        deviceId: 'd1',
        languageId: 'sol-XX',
        createdAt: '2026-12-01T10:03:00.000Z',
        kind: 'card_enrolled',
        payload: { nodeId: 'sol:pana', skill: 'listening_meaning', source: 'seed' },
      },
      {
        eventId: 'sol-e5',
        userId: 'u1',
        deviceId: 'd1',
        languageId: 'sol-XX',
        createdAt: '2026-12-02T10:00:00.000Z',
        kind: 'recall_review',
        payload: { nodeId: 'sol:pana', skill: 'listening_meaning', passed: true, latencyMs: 1800, replays: 0 },
      },
    ];

    const projection = projectLearnerState(events, DEFAULT_LEARNER_PREFERENCES, now, { timeZoneOffsetMinutes: 0 });
    const cov = computeContentCoverage(imported, projection, solariTestPack.edges);
    expect(cov.totalLexicalTokens).toBe(7);
    expect(cov.knownTokens).toBe(5);
    expect(cov.unknownTokens).toBe(1); // «luna»
    expect(cov.band).not.toBe('unassessable');

    // 2. Course & Daily session & Hoy
    const course = getCourseProgress(solariTestPack, projection);
    expect(course.total).toBe(1);
    expect(course.nextRecommended?.unit.id).toBe('sol-u1');

    const session = planDailySession({ projection, pack: solariTestPack, now });
    expect(session.blocks.length).toBeGreaterThan(0);

    const today = recommendTodayAction({
      pack: solariTestPack,
      projection,
      events,
      now,
      availableMinutes: 15,
      context: 'listen',
      dueCount: 0,
      sessionMinutes: session.totalMinutes,
    });
    expect(today.primary.kind).toBe('next_unit');

    // 3. Local writing review
    const review = solariTestPack.reviewWriting!('Vola mi pana.');
    expect(review.correctedText).toBe('Mi vola pana.');
    expect(review.issues[0]?.kind).toBe('word_order');

    // 4. Mission planner
    const mission = solariTestPack.missions![0]!;
    const missionState = getMissionState(mission, events, now, 0);
    expect(missionState.phaseDue).toBe('baseline');
    expect(missionState.practiceVariantIds).toEqual(['prac-1']);
  });
});
