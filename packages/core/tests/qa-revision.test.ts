import { describe, expect, test } from 'bun:test';
import {
  ContentItemSchema,
  DEFAULT_LEARNER_PREFERENCES,
  getDueCardsSorted,
  getNextReviewForecast,
  LearnerPreferencesSchema,
  LearningEventSchema,
  makeCardKey,
  maskClozeSentence,
  planDailySession,
  projectLearnerState,
  REACTION_TIME_OFFSET_MS,
  REACTION_TIME_OFFSET_SEC,
  SyncedPreferencesSchema,
  SyncPushResponseSchema,
  toLocalDayKey,
  TranslateRequestSchema,
  TranslateResponseSchema,
  type ContentItem,
  type KnowledgeNode,
  type LanguagePack,
  type LearningEvent,
  type PhonologicalContrast,
} from '../src/index.ts';

function meta(at: string, id: string, deviceId = 'iphone-1') {
  return {
    eventId: `evt-${id.padStart(8, '0')}`,
    userId: 'user-1',
    languageId: 'da-DK',
    deviceId,
    createdAt: at,
  };
}

function makePack(overrides: Partial<LanguagePack> = {}): LanguagePack {
  const defaultContrast: PhonologicalContrast = {
    id: 'c-stod',
    languageId: 'da-DK',
    title: 'Stød',
    symbol: 'ˀ',
    descriptionEs: 'Stød',
    articulationTipEs: 'Tip',
    pairs: [
      {
        id: 'p-1',
        contrastId: 'c-stod',
        wordA: { text: 'hun', ipa: '[hun]', glossEs: 'ella' },
        wordB: { text: 'hund', ipa: '[hunˀ]', glossEs: 'perro' },
        speakers: [
          {
            speakerId: 's1',
            speakerName: 'Native',
            isNative: true,
            audioUrlA: '/hun.mp3',
            audioUrlB: '/hund.mp3',
          },
        ],
      },
    ],
  };

  return {
    id: 'da-DK',
    name: 'Danés',
    nativeName: 'Dansk',
    bcp47SpeechTag: 'da-DK',
    specialChars: ['æ', 'ø', 'å'],
    speechConfig: { defaultSpeeds: [0.8, 1.0], supportsDualRegister: true },
    theme: {
      name: 'test',
      background: '#fff',
      surface: '#fff',
      ink: '#000',
      muted: '#666',
      border: '#ddd',
      accentWarm: '#ff0',
      strandColors: { input: '#00f', study: '#0f0', output: '#f00', fluency: '#ff0' },
    },
    nodes: [],
    edges: [],
    grammarNotes: [],
    contrasts: [defaultContrast],
    seedContents: [
      {
        id: 'seed-1',
        languageId: 'da-DK',
        sourceType: 'seed_dialogue',
        title: 'Diálogo 1',
        subtitleEs: 'Primero',
        levelBand: 'A0',
        estimatedMinutes: 4,
        seedNodeIds: ['da:n1', 'da:n2', 'da:n3', 'da:n4', 'da:n5'],
        sentences: [],
      },
      {
        id: 'seed-2',
        languageId: 'da-DK',
        sourceType: 'seed_dialogue',
        title: 'Diálogo 2',
        subtitleEs: 'Segundo',
        levelBand: 'A0',
        estimatedMinutes: 4,
        seedNodeIds: ['da:n6', 'da:n7'],
        sentences: [],
      },
    ],
    milestones: [],
    normalizeAnswer: (s) => s.trim().toLowerCase(),
    checkTypedAnswer: () => ({ isExact: true, isAccepted: true, usedFallbackDigraph: false, distance: 0 }),
    explainOrthography: () => [],
    tokenizeSentence: () => [],
    tokenizeImportedText: () => ({} as ContentItem),
    ...overrides,
  };
}

describe('packages/core · Zod sync & API contracts (QA-01, QA-02, QA-14, QA-44)', () => {
  test('validates new event kinds and optional durationMs on dictation_attempt', () => {
    const validEvents: LearningEvent[] = [
      {
        ...meta('2026-12-08T10:00:00.000Z', '1'),
        kind: 'dictation_attempt',
        payload: { sentenceId: 's1', mode: 'gap', correct: true, durationMs: 12_000 },
      },
      {
        ...meta('2026-12-08T10:01:00.000Z', '2'),
        kind: 'dictation_attempt',
        payload: { sentenceId: 's2', mode: 'sentence', correct: false },
      },
      {
        ...meta('2026-12-08T10:02:00.000Z', '3'),
        kind: 'number_drill_attempt',
        payload: { modeId: 'base20_50_99', correct: true, durationMs: 8500 },
      },
      {
        ...meta('2026-12-08T10:03:00.000Z', '4'),
        kind: 'preferences_updated',
        payload: { preferences: { dailyMinutes: 25, desiredRetentionReceptive: 0.9 } },
      },
      {
        ...meta('2026-12-08T10:25:00.000Z', '5'),
        kind: 'session_completed',
        payload: { mode: 'standard', durationMs: 1_200_000, plannedMinutes: 20, blocksDone: 4, blocksPlanned: 4 },
      },
    ];

    for (const event of validEvents) {
      expect(LearningEventSchema.safeParse(event).success).toBe(true);
    }

    // Out-of-bounds preference is rejected
    expect(
      LearningEventSchema.safeParse({
        ...meta('2026-12-08T10:03:00.000Z', '6'),
        kind: 'preferences_updated',
        payload: { preferences: { desiredRetentionReceptive: 0.2 } },
      }).success
    ).toBe(false);
  });

  test('validates SyncedPreferencesSchema, LearnerPreferencesSchema, SyncPushResponseSchema, Translate schemas, ContentItemSchema', () => {
    expect(SyncedPreferencesSchema.safeParse({
      dailyMinutes: 20,
      maxNewPerDay: 8,
      desiredRetentionReceptive: 0.85,
      desiredRetentionProductive: 0.9,
      explanationLanguage: 'es',
      weeklyGoalUnit: 'days',
      weeklyGoalTarget: 5,
      learningGoal: 'unset',
    }).success).toBe(true);

    expect(LearnerPreferencesSchema.safeParse(DEFAULT_LEARNER_PREFERENCES).success).toBe(true);
    expect(LearnerPreferencesSchema.safeParse({ ...DEFAULT_LEARNER_PREFERENCES, dailyMinutes: 999 }).success).toBe(false);

    expect(SyncPushResponseSchema.safeParse({
      accepted: 4,
      duplicates: 1,
      latestSeq: 12,
      rejected: [{ eventId: 'evt-bad', reason: 'glossEs too long' }],
    }).success).toBe(true);

    expect(TranslateRequestSchema.safeParse({
      languageId: 'da-DK',
      sentences: ['Hej! Jeg bor i København.'],
    }).success).toBe(true);

    expect(TranslateResponseSchema.safeParse({
      translations: ['¡Hola! Vivo en Copenhague.'],
      provider: 'anthropic',
    }).success).toBe(true);

    expect(ContentItemSchema.safeParse({
      id: 'imp-1',
      languageId: 'da-DK',
      sourceType: 'imported_article',
      title: 'Noticia',
      subtitleEs: 'Artículo',
      levelBand: 'A2',
      estimatedMinutes: 3,
      sentences: [],
    }).success).toBe(true);
    expect(ContentItemSchema.safeParse({ id: 'imp-1', title: 'Missing languageId' }).success).toBe(false);
  });
});

describe('packages/core · SRS projection QA fixes (QA-02, QA-08, QA-19, QA-42, QA-43, QA-48, QA-49)', () => {
  test('QA-02: preferences_updated overlays chronologically and produces identical FSRS schedules across devices', () => {
    const events: LearningEvent[] = [
      {
        ...meta('2026-12-01T10:00:00.000Z', '1', 'iphone'),
        kind: 'preferences_updated',
        payload: { preferences: { desiredRetentionReceptive: 0.9, dailyMinutes: 30 } },
      },
      {
        ...meta('2026-12-01T11:00:00.000Z', '2', 'pc'),
        kind: 'preferences_updated',
        payload: { preferences: { maxNewPerDay: 5 } },
      },
      {
        ...meta('2026-12-01T12:00:00.000Z', '3', 'iphone'),
        kind: 'card_enrolled',
        payload: { nodeId: 'da:kaffe', skill: 'listening_meaning', source: 'seed' },
      },
      {
        ...meta('2026-12-01T12:05:00.000Z', '4', 'iphone'),
        kind: 'recall_review',
        payload: { nodeId: 'da:kaffe', skill: 'listening_meaning', passed: true, latencyMs: 1200, replays: 0 },
      },
      {
        ...meta('2026-12-03T12:05:00.000Z', '5', 'pc'),
        kind: 'recall_review',
        payload: { nodeId: 'da:kaffe', skill: 'listening_meaning', passed: true, latencyMs: 1000, replays: 0 },
      },
    ];

    const now = new Date('2026-12-04T12:00:00.000Z');
    const deviceA = projectLearnerState(events, { ...DEFAULT_LEARNER_PREFERENCES, desiredRetentionReceptive: 0.8 }, now, { timeZoneOffsetMinutes: 0 });
    const deviceB = projectLearnerState(events, { ...DEFAULT_LEARNER_PREFERENCES, desiredRetentionReceptive: 0.85 }, now, { timeZoneOffsetMinutes: 0 });

    expect(deviceA.preferences.desiredRetentionReceptive).toBe(0.9);
    expect(deviceA.preferences.dailyMinutes).toBe(30);
    expect(deviceA.preferences.maxNewPerDay).toBe(5);
    expect(deviceA.syncedPreferences).toEqual({
      desiredRetentionReceptive: 0.9,
      dailyMinutes: 30,
      maxNewPerDay: 5,
    });
    expect(deviceA.cards.get(makeCardKey('da:kaffe', 'listening_meaning'))).toEqual(
      deviceB.cards.get(makeCardKey('da:kaffe', 'listening_meaning'))
    );

    // And the 0.90 synced retention produces a shorter interval than 0.80 would have
    const atLowRetention = projectLearnerState(
      events.filter((e) => e.kind !== 'preferences_updated'),
      { ...DEFAULT_LEARNER_PREFERENCES, desiredRetentionReceptive: 0.8 },
      now,
      { timeZoneOffsetMinutes: 0 }
    );
    const cardHigh = deviceA.cards.get(makeCardKey('da:kaffe', 'listening_meaning'))!;
    const cardLow = atLowRetention.cards.get(makeCardKey('da:kaffe', 'listening_meaning'))!;
    expect(Date.parse(cardHigh.dueAt)).toBeLessThan(Date.parse(cardLow.dueAt));
  });

  test('QA-08: explicitKnownOverride excludes cards from due list and restores them when unmarked', () => {
    const events: LearningEvent[] = [
      {
        ...meta('2026-12-01T10:00:00.000Z', '1'),
        kind: 'card_enrolled',
        payload: { nodeId: 'da:hej', skill: 'listening_meaning', source: 'seed' },
      },
      {
        ...meta('2026-12-01T10:05:00.000Z', '2'),
        kind: 'node_marked_known',
        payload: { nodeId: 'da:hej', known: true },
      },
    ];

    const now = new Date('2026-12-02T10:00:00.000Z');
    const marked = projectLearnerState(events, DEFAULT_LEARNER_PREFERENCES, now, { timeZoneOffsetMinutes: 0 });
    expect(marked.cards.has(makeCardKey('da:hej', 'listening_meaning'))).toBe(true);
    expect(getDueCardsSorted(marked, DEFAULT_LEARNER_PREFERENCES, now)).toEqual([]);

    // Unmarking restores the preserved card to the due list
    const unmarked = projectLearnerState(
      [
        ...events,
        {
          ...meta('2026-12-02T09:00:00.000Z', '3'),
          kind: 'node_marked_known',
          payload: { nodeId: 'da:hej', known: false },
        },
      ],
      DEFAULT_LEARNER_PREFERENCES,
      now,
      { timeZoneOffsetMinutes: 0 }
    );
    expect(getDueCardsSorted(unmarked, DEFAULT_LEARNER_PREFERENCES, now).map((c) => c.nodeId)).toEqual(['da:hej']);
  });

  test('QA-19: local day boundaries respect timeZoneOffsetMinutes around midnight', () => {
    // 23:30 UTC on Dec 8 is 00:30 local on Dec 9 in Spain CET (UTC+1 -> offset -60)
    const now = new Date('2026-12-08T23:30:00.000Z');
    const events: LearningEvent[] = [
      {
        ...meta('2026-12-08T22:30:00.000Z', '1'), // 23:30 CET on Dec 8 (yesterday in CET, today in UTC)
        kind: 'card_enrolled',
        payload: { nodeId: 'da:a', skill: 'listening_meaning', source: 'seed' },
      },
      {
        ...meta('2026-12-08T23:15:00.000Z', '2'), // 00:15 CET on Dec 9 (today in CET, today in UTC)
        kind: 'card_enrolled',
        payload: { nodeId: 'da:b', skill: 'listening_meaning', source: 'seed' },
      },
    ];

    expect(toLocalDayKey(now, -60)).toBe('2026-12-09');
    expect(toLocalDayKey(now, 0)).toBe('2026-12-08');

    const cetProj = projectLearnerState(events, DEFAULT_LEARNER_PREFERENCES, now, { timeZoneOffsetMinutes: -60 });
    expect(cetProj.todayKey).toBe('2026-12-09');
    expect(cetProj.newEnrolledToday).toBe(1);

    const utcProj = projectLearnerState(events, DEFAULT_LEARNER_PREFERENCES, now, { timeZoneOffsetMinutes: 0 });
    expect(utcProj.todayKey).toBe('2026-12-08');
    expect(utcProj.newEnrolledToday).toBe(2);
  });

  test('QA-48: observedRetention excludes initial and same-day re-reviews; number drills & dictation credit study minutes', () => {
    const events: LearningEvent[] = [
      { ...meta('2026-12-01T10:00:00.000Z', '1'), kind: 'card_enrolled', payload: { nodeId: 'da:w1', skill: 'listening_meaning', source: 'seed' } },
      // Day 1: initial review + same-day re-review (neither counts in observedRetention)
      { ...meta('2026-12-01T10:01:00.000Z', '2'), kind: 'recall_review', payload: { nodeId: 'da:w1', skill: 'listening_meaning', passed: true, latencyMs: 1200, replays: 0 } },
      { ...meta('2026-12-01T18:00:00.000Z', '3'), kind: 'recall_review', payload: { nodeId: 'da:w1', skill: 'listening_meaning', passed: true, latencyMs: 1000, replays: 0 } },
      // Day 3: fails first review (counts as 0/1), then re-reviews same day and passes (excluded!)
      { ...meta('2026-12-03T10:00:00.000Z', '4'), kind: 'recall_review', payload: { nodeId: 'da:w1', skill: 'listening_meaning', passed: false, latencyMs: 2500, replays: 1 } },
      { ...meta('2026-12-03T10:05:00.000Z', '5'), kind: 'recall_review', payload: { nodeId: 'da:w1', skill: 'listening_meaning', passed: true, latencyMs: 900, replays: 0 } },
      // Day 5: passes (counts as 1/2)
      { ...meta('2026-12-05T10:00:00.000Z', '6'), kind: 'recall_review', payload: { nodeId: 'da:w1', skill: 'listening_meaning', passed: true, latencyMs: 1100, replays: 0 } },
      // Listening lab events with duration
      { ...meta('2026-12-05T11:00:00.000Z', '7'), kind: 'number_drill_attempt', payload: { modeId: 'base20_50_99', correct: true, durationMs: 60_000 } },
      { ...meta('2026-12-05T11:05:00.000Z', '8'), kind: 'dictation_attempt', payload: { sentenceId: 's1', mode: 'sentence', correct: true, durationMs: 120_000 } },
      // Legacy dictation without durationMs does not break or add minutes
      { ...meta('2026-12-05T11:10:00.000Z', '9'), kind: 'dictation_attempt', payload: { sentenceId: 's2', mode: 'gap', correct: false } },
    ];

    const proj = projectLearnerState(events, DEFAULT_LEARNER_PREFERENCES, new Date('2026-12-05T12:00:00.000Z'), { timeZoneOffsetMinutes: 0 });
    expect(proj.totalReviews).toBe(5);
    expect(proj.passedReviews).toBe(4);
    expect(proj.retentionSampleSize).toBe(2);
    expect(proj.observedRetention).toBe(0.5);
    // 1 min number drill + 2 min dictation + review minutes
    expect(proj.weeklyMinutesByStrand.study).toBeGreaterThanOrEqual(3);
    expect(proj.activityByDay.get('2026-12-05')?.minutes).toBeGreaterThanOrEqual(3);
  });

  test('QA-42: levelCounts cleanly separates seen, learning, learned, and known', () => {
    const events: LearningEvent[] = [
      // 1. Seen via lookup only
      { ...meta('2026-12-01T10:00:00.000Z', '1'), kind: 'node_lookup', payload: { nodeId: 'da:seen_lookup', contentId: 'c1', addedToSrs: false } },
      // 2. Seen via implicit exposure only
      { ...meta('2026-12-01T10:01:00.000Z', '2'), kind: 'implicit_exposure', payload: { nodeId: 'da:seen_exp', contentId: 'c1', mode: 'read', lookedUp: false } },
      // 3. Learning (enrolled, stability < 7d)
      { ...meta('2026-12-01T10:02:00.000Z', '3'), kind: 'card_enrolled', payload: { nodeId: 'da:learning', skill: 'listening_meaning', source: 'seed' } },
      // 4. Learned (stability >= 7d and < 21d)
      { ...meta('2026-11-20T10:00:00.000Z', '4'), kind: 'card_enrolled', payload: { nodeId: 'da:learned', skill: 'listening_meaning', source: 'seed' } },
      { ...meta('2026-11-20T10:05:00.000Z', '5'), kind: 'recall_review', payload: { nodeId: 'da:learned', skill: 'listening_meaning', passed: true, latencyMs: 1000, replays: 0 } },
      { ...meta('2026-11-23T10:05:00.000Z', '6'), kind: 'recall_review', payload: { nodeId: 'da:learned', skill: 'listening_meaning', passed: true, latencyMs: 1000, replays: 0 } },
      // 5. Known (explicit override)
      { ...meta('2026-12-01T10:03:00.000Z', '7'), kind: 'node_marked_known', payload: { nodeId: 'da:known', known: true } },
    ];

    const proj = projectLearnerState(events, DEFAULT_LEARNER_PREFERENCES, new Date('2026-12-02T10:00:00.000Z'), { timeZoneOffsetMinutes: 0 });
    const learnedNode = proj.nodes.get('da:learned')!;
    expect(learnedNode.receptiveStability).toBeGreaterThanOrEqual(7);
    expect(learnedNode.receptiveStability).toBeLessThan(21);
    expect(proj.levelCounts).toEqual({
      seen: 2,
      learning: 1,
      learned: 1,
      known: 1,
    });
  });

  test('QA-43 & QA-20: session_completed updates activityByDay and streakDays up to today or yesterday', () => {
    const mkSession = (dateIso: string, id: string, mode: 'standard' | 'rescue_2min' = 'standard'): LearningEvent => ({
      ...meta(dateIso, id),
      kind: 'session_completed',
      payload: { mode, durationMs: 1_200_000, plannedMinutes: 20, blocksDone: 4, blocksPlanned: 4 },
    });

    const events = [
      mkSession('2026-12-05T10:00:00.000Z', '1'),
      mkSession('2026-12-06T10:00:00.000Z', '2'),
      mkSession('2026-12-07T10:00:00.000Z', '3'),
      mkSession('2026-12-08T10:00:00.000Z', '4', 'rescue_2min'),
    ];

    // On Dec 8 (yesterday had standard session, today only rescue): streak is 3 (Dec 5, 6, 7)
    const onDec8 = projectLearnerState(events, DEFAULT_LEARNER_PREFERENCES, new Date('2026-12-08T18:00:00.000Z'), { timeZoneOffsetMinutes: 0 });
    expect(onDec8.streakDays).toBe(3);
    expect(onDec8.activityByDay.get('2026-12-08')).toEqual({
      dayKey: '2026-12-08',
      minutes: 0,
      sessionsCompleted: 1,
      standardSessionsCompleted: 0,
      sessionMinutes: 20,
      rescueSessionsCompleted: 1,
      bySource: { course: 0, review: 0, practice: 0, writing: 0, external: 0 },
    });

    // Completing a standard session on Dec 8 extends streak to 4
    const withToday = projectLearnerState(
      [...events, mkSession('2026-12-08T19:00:00.000Z', '5', 'standard')],
      DEFAULT_LEARNER_PREFERENCES,
      new Date('2026-12-08T20:00:00.000Z'),
      { timeZoneOffsetMinutes: 0 }
    );
    expect(withToday.streakDays).toBe(4);
    expect(withToday.activityByDay.get('2026-12-08')?.standardSessionsCompleted).toBe(1);

    // Missing 2 days breaks streak
    const onDec10 = projectLearnerState(events, DEFAULT_LEARNER_PREFERENCES, new Date('2026-12-10T10:00:00.000Z'), { timeZoneOffsetMinutes: 0 });
    expect(onDec10.streakDays).toBe(0);
  });

  test('QA-49: projects 50,000 synthetic events efficiently without O(N^2) slowdown', () => {
    const baseMs = Date.parse('2026-01-01T08:00:00.000Z');
    const events: LearningEvent[] = [];
    for (let i = 0; i < 50_000; i++) {
      const createdAt = new Date(baseMs + i * 30_000).toISOString();
      const nodeId = `da:w${i % 400}`;
      if (i < 400) {
        events.push({
          ...meta(createdAt, String(i)),
          kind: 'card_enrolled',
          payload: { nodeId, skill: 'listening_meaning', source: 'seed' },
        });
      } else if (i % 10 === 0) {
        events.push({
          ...meta(createdAt, String(i)),
          kind: 'recall_review',
          payload: { nodeId, skill: 'listening_meaning', passed: i % 50 !== 0, latencyMs: 1400, replays: 0 },
        });
      } else {
        events.push({
          ...meta(createdAt, String(i)),
          kind: 'implicit_exposure',
          payload: { nodeId, contentId: `c${i % 20}`, mode: 'read', lookedUp: false },
        });
      }
    }

    const start = performance.now();
    const proj = projectLearnerState(events, DEFAULT_LEARNER_PREFERENCES, new Date('2026-01-20T00:00:00.000Z'), { timeZoneOffsetMinutes: 0 });
    const elapsedMs = performance.now() - start;

    expect(proj.cards.size).toBeGreaterThanOrEqual(400);
    expect(proj.totalReviews).toBeGreaterThan(4000);
    expect(elapsedMs).toBeLessThan(2000);
  });
});

describe('packages/core · Session planner QA fixes (QA-07, QA-13, QA-22, QA-27, QA-37)', () => {
  test('QA-07: enforces maxNewPerDay quota and exposes remainingNewQuota', () => {
    const now = new Date('2026-12-08T12:00:00.000Z');
    const events: LearningEvent[] = Array.from({ length: 6 }, (_, i) => ({
      ...meta(`2026-12-08T09:0${i}:00.000Z`, String(i + 1)),
      kind: 'card_enrolled' as const,
      payload: { nodeId: `da:prev${i}`, skill: 'listening_meaning' as const, source: 'seed' as const },
    }));

    const proj = projectLearnerState(events, { ...DEFAULT_LEARNER_PREFERENCES, maxNewPerDay: 8 }, now, { timeZoneOffsetMinutes: 0 });
    const plan = planDailySession({ projection: proj, pack: makePack(), now });

    expect(plan.remainingNewQuota).toBe(2);
    const inputBlock = plan.blocks.find((b) => b.kind === 'input');
    expect(inputBlock?.suggestedNewNodeIds).toEqual(['da:n1', 'da:n2']);
  });

  test('QA-13: never emits an empty perception block and skips unrecorded contrasts', () => {
    const now = new Date('2026-12-08T12:00:00.000Z');
    const emptyPack = makePack({
      contrasts: [
        {
          id: 'c-unrecorded',
          languageId: 'da-DK',
          title: 'Sin audio',
          symbol: 'ð',
          descriptionEs: '',
          articulationTipEs: '',
          pairs: [{ id: 'p-empty', contrastId: 'c-unrecorded', wordA: { text: 'mad', ipa: '', glossEs: '' }, wordB: { text: 'mat', ipa: '', glossEs: '' }, speakers: [] }],
        },
      ],
    });

    const proj = projectLearnerState([], DEFAULT_LEARNER_PREFERENCES, now, { timeZoneOffsetMinutes: 0 });
    const standardPlan = planDailySession({ projection: proj, pack: emptyPack, now });
    expect(standardPlan.blocks.some((b) => b.kind === 'perception')).toBe(false);

    const rescuePlan = planDailySession({ projection: proj, pack: emptyPack, now, mode: 'rescue_2min' });
    expect(rescuePlan.blocks.some((b) => b.kind === 'perception')).toBe(false);

    // Even after practicing the one recorded contrast, the planner still picks it rather than an unrecorded contrast
    const mixedPack = makePack({
      contrasts: [
        ...makePack().contrasts,
        ...emptyPack.contrasts,
      ],
    });
    const practicedProj = projectLearnerState(
      [{ ...meta('2026-12-08T09:00:00.000Z', '1'), kind: 'perception_trial', payload: { contrastId: 'c-stod', pairId: 'p-1', speakerId: 's1', correct: true, latencyMs: 600 } }],
      DEFAULT_LEARNER_PREFERENCES,
      now,
      { timeZoneOffsetMinutes: 0 }
    );
    const mixedPlan = planDailySession({ projection: practicedProj, pack: mixedPack, now });
    expect(mixedPlan.blocks.find((b) => b.kind === 'perception')?.contrastIds).toEqual(['c-stod']);
  });

  test('QA-22 & QA-37: rotates completed content by oldest completion and picks most recent for fluency', () => {
    const now = new Date('2026-12-08T12:00:00.000Z');
    // Completed seed-2 first (Dec 1), then seed-1 more recently (Dec 6)
    const events: LearningEvent[] = [
      { ...meta('2026-12-01T10:00:00.000Z', '1'), kind: 'content_completed', payload: { contentId: 'seed-2', mode: 'input', durationMs: 180_000 } },
      { ...meta('2026-12-06T10:00:00.000Z', '2'), kind: 'content_completed', payload: { contentId: 'seed-1', mode: 'input', durationMs: 180_000 } },
    ];
    const proj = projectLearnerState(events, DEFAULT_LEARNER_PREFERENCES, now, { timeZoneOffsetMinutes: 0 });
    const plan = planDailySession({ projection: proj, pack: makePack(), now });

    expect(plan.allContentCompleted).toBe(true);
    // Input rotates to oldest completed (seed-2)
    expect(plan.blocks.find((b) => b.kind === 'input')?.contentId).toBe('seed-2');
    // Fluency picks most recently completed (seed-1), NOT last in pack order
    expect(plan.blocks.find((b) => b.kind === 'fluency')?.contentId).toBe('seed-1');
  });

  test('QA-37: backlog mode skips input and uses an already-completed content for production', () => {
    const now = new Date('2026-12-08T12:00:00.000Z');
    const events: LearningEvent[] = [
      { ...meta('2026-12-01T10:00:00.000Z', '1'), kind: 'content_completed', payload: { contentId: 'seed-1', mode: 'input', durationMs: 180_000 } },
      // Create 30 due cards to trigger review backlog
      ...Array.from({ length: 30 }, (_, i) => ({
        ...meta(`2026-12-02T10:${String(i).padStart(2, '0')}:00.000Z`, String(i + 10)),
        kind: 'card_enrolled' as const,
        payload: { nodeId: `da:due${i}`, skill: 'listening_meaning' as const, source: 'seed' as const },
      })),
    ];
    const proj = projectLearnerState(events, DEFAULT_LEARNER_PREFERENCES, now, { timeZoneOffsetMinutes: 0 });
    // The due cards must belong to words in the pack, or the planner leaves them out.
    const pack = packWith(...Array.from({ length: 30 }, (_, i) => `da:due${i}`));
    const plan = planDailySession({ projection: proj, pack, now });

    expect(plan.isReviewBacklogged).toBe(true);
    expect(plan.blocks.find((b) => b.kind === 'input')).toBeUndefined();
    // Production uses completed seed-1, NOT unread seed-2
    expect(plan.blocks.find((b) => b.kind === 'production')?.contentId).toBe('seed-1');
  });

  test('QA-27: planner strings avoid technical jargon and accurately describe guided writing', () => {
    const now = new Date('2026-12-08T12:00:00.000Z');
    const proj = projectLearnerState([], DEFAULT_LEARNER_PREFERENCES, now, { timeZoneOffsetMinutes: 0 });
    const plan = planDailySession({ projection: proj, pack: makePack(), now });

    const allLabels = plan.blocks.flatMap((b) => [b.titleEs, b.subtitleEs]).join(' ');
    expect(allLabels).not.toMatch(/nodos|fsrs|chunk|hueco con audio/i);
    expect(plan.blocks.find((b) => b.kind === 'production')?.subtitleEs).toContain('Escritura');
  });
});

describe('packages/core · Token-based cloze masking & timing constants (QA-05, QA-47)', () => {
  test('masks exact token span without splitting inside another word', () => {
    const sentence = {
      text: 'Jeg kommer fra Spanien, men jeg bor i København nu.',
      tokens: [
        { surface: 'Jeg', nodeId: 'da:jeg' },
        { surface: 'kommer', nodeId: 'da:komme' },
        { surface: 'fra', nodeId: 'da:fra' },
        { surface: 'Spanien', isNonLexical: true },
        { surface: ',', isPunctuation: true },
        { surface: 'men', nodeId: 'da:men' },
        { surface: 'jeg', nodeId: 'da:jeg' },
        { surface: 'bor', nodeId: 'da:bo' },
        { surface: 'i', nodeId: 'da:i' },
        { surface: 'København', isNonLexical: true },
        { surface: 'nu', nodeId: 'da:nu' },
        { surface: '.', isPunctuation: true },
      ],
    };

    const res = maskClozeSentence(sentence, { id: 'da:i', display: 'i', kind: 'lemma' });
    expect(res).toEqual({
      maskedText: 'Jeg kommer fra Spanien, men jeg bor _____ København nu.',
      expectedAnswer: 'i',
      matched: true,
    });
  });

  test('exports expected default reaction time compensation constants', () => {
    expect(REACTION_TIME_OFFSET_SEC).toBe(0.25);
    expect(REACTION_TIME_OFFSET_MS).toBe(250);
  });
});

function packWith(...ids: string[]): LanguagePack {
  const node = (id: string): KnowledgeNode => ({ id, languageId: 'da-DK', kind: 'lemma', canonicalKey: id, display: id.slice(3), glossEs: id });
  return makePack({ nodes: ids.map(node) });
}

describe('next review forecast', () => {
  const enrolAndPass = (nodeId: string, id: number, at: string): LearningEvent[] => [
    { ...meta(at, String(id)), kind: 'card_enrolled', payload: { nodeId, skill: 'listening_meaning', source: 'seed' } },
    { ...meta(at, String(id + 1)), kind: 'recall_review', payload: { nodeId, skill: 'listening_meaning', passed: true, latencyMs: 2000, replays: 0 } },
  ];

  test('counts every future card on the local day of the earliest one, skipping due and known cards', () => {
    const at = '2026-12-01T10:00:00.000Z';
    const events: LearningEvent[] = [
      ...enrolAndPass('da:hej', 1, at),
      ...enrolAndPass('da:kaffe', 3, at),
      ...enrolAndPass('da:ja', 5, at),
      { ...meta(at, '7'), kind: 'node_marked_known', payload: { nodeId: 'da:ja', known: true } },
      { ...meta(at, '8'), kind: 'card_enrolled', payload: { nodeId: 'da:tak', skill: 'listening_meaning', source: 'seed' } },
    ];
    const now = new Date('2026-12-01T10:05:00.000Z');
    const projection = projectLearnerState(events, DEFAULT_LEARNER_PREFERENCES, now, { timeZoneOffsetMinutes: 0 });
    const hejDue = projection.cards.get(makeCardKey('da:hej', 'listening_meaning'))!.dueAt;
    expect(Date.parse(hejDue)).toBeGreaterThan(now.getTime());

    expect(getNextReviewForecast(projection, packWith('da:hej', 'da:kaffe', 'da:ja', 'da:tak'), now, 0)).toEqual({ dayKey: toLocalDayKey(Date.parse(hejDue), 0), count: 2 });
  });

  test('returns null when no card is scheduled after now', () => {
    const at = '2026-12-01T10:00:00.000Z';
    const events: LearningEvent[] = [
      { ...meta(at, '1'), kind: 'card_enrolled', payload: { nodeId: 'da:tak', skill: 'listening_meaning', source: 'seed' } },
    ];
    const now = new Date('2026-12-01T10:05:00.000Z');
    const projection = projectLearnerState(events, DEFAULT_LEARNER_PREFERENCES, now, { timeZoneOffsetMinutes: 0 });

    expect(getNextReviewForecast(projection, packWith('da:tak'), now, 0)).toBeNull();
  });
});

describe('cards whose word is no longer in the pack', () => {
  const enrol = (nodeId: string, id: string, at = '2026-12-01T10:00:00.000Z'): LearningEvent =>
    ({ ...meta(at, id), kind: 'card_enrolled', payload: { nodeId, skill: 'listening_meaning', source: 'seed' } });
  const now = new Date('2026-12-02T10:00:00.000Z');

  test('are neither counted as pending nor queued in the review round', () => {
    const projection = projectLearnerState([enrol('da:ko', '1'), enrol('da:hej', '2')], DEFAULT_LEARNER_PREFERENCES, now, { timeZoneOffsetMinutes: 0 });
    const plan = planDailySession({ projection, pack: packWith('da:hej'), now, mode: 'rescue_2min' });

    expect(plan.dueCount).toBe(1);
    expect(plan.blocks.find((block) => block.kind === 'review')?.dueCards?.map((card) => card.nodeId)).toEqual(['da:hej']);
  });

  test('do not hide words the learner defined from imported texts', () => {
    const projection = projectLearnerState([enrol('da:raw:smørrebrød', '1')], DEFAULT_LEARNER_PREFERENCES, now, { timeZoneOffsetMinutes: 0 });

    expect(planDailySession({ projection, pack: packWith(), now, mode: 'rescue_2min' }).dueCount).toBe(1);
  });

  test('are left out of the next review forecast', () => {
    const at = '2026-12-02T09:58:00.000Z';
    const pass = (nodeId: string, id: string): LearningEvent =>
      ({ ...meta(at, id), kind: 'recall_review', payload: { nodeId, skill: 'listening_meaning', passed: true, latencyMs: 2000, replays: 0 } });
    const events = [enrol('da:ko', '1', at), pass('da:ko', '2'), enrol('da:hej', '3', at), pass('da:hej', '4')];
    const projection = projectLearnerState(events, DEFAULT_LEARNER_PREFERENCES, now, { timeZoneOffsetMinutes: 0 });

    expect(getNextReviewForecast(projection, packWith('da:hej'), now, 0)?.count).toBe(1);
  });
});
