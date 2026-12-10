import { describe, expect, test } from 'bun:test';
import {
  computeContentCoverage,
  createEventId,
  DEFAULT_LEARNER_PREFERENCES,
  getWeeklyStrandTargets,
  makeCardKey,
  planDailySession,
  prioritizeContrasts,
  projectLearnerState,
  STAGE_STRAND_WEIGHTS,
  type ContentItem,
  type LanguagePack,
  type LearningEvent,
  type NodeEdge,
} from '../src/index.ts';

const BASE_TIME = new Date('2026-12-01T10:00:00.000Z');
const addHours = (d: Date, hours: number) => new Date(d.getTime() + hours * 3_600_000).toISOString();
const addDays = (d: Date, days: number) => new Date(d.getTime() + days * 86_400_000).toISOString();

function baseMeta(at: string, idSuffix: string) {
  return {
    eventId: `evt-${idSuffix.padStart(8, '0')}`,
    userId: 'user-1',
    languageId: 'da-DK',
    deviceId: 'iphone-1',
    createdAt: at,
  };
}

describe('packages/core · Event Sourcing & FSRS Engine', () => {
  test('event ID generator produces unique monotonically sortable IDs', () => {
    const ids = Array.from({ length: 50 }, () => createEventId());
    expect(new Set(ids).size).toBe(50);
    const sorted = [...ids].sort();
    expect(ids).toEqual(sorted);
  });

  test('replay is deterministic regardless of input event order (multi-device sync safe)', () => {
    const events: LearningEvent[] = [
      {
        ...baseMeta(addDays(BASE_TIME, 0), '1'),
        kind: 'card_enrolled',
        payload: { nodeId: 'da:koe', skill: 'listening_meaning', source: 'seed' },
      },
      {
        ...baseMeta(addHours(BASE_TIME, 1), '2'),
        kind: 'recall_review',
        payload: {
          nodeId: 'da:koe',
          skill: 'listening_meaning',
          passed: true,
          latencyMs: 1800,
          replays: 0,
        },
      },
      {
        ...baseMeta(addDays(BASE_TIME, 2), '3'),
        kind: 'recall_review',
        payload: {
          nodeId: 'da:koe',
          skill: 'listening_meaning',
          passed: true,
          latencyMs: 1400,
          replays: 0,
        },
      },
    ];

    const now = new Date(addDays(BASE_TIME, 3));
    const forward = projectLearnerState(events, DEFAULT_LEARNER_PREFERENCES, now);
    const reversed = projectLearnerState([...events].reverse(), DEFAULT_LEARNER_PREFERENCES, now);

    const cardA = forward.cards.get(makeCardKey('da:koe', 'listening_meaning'));
    const cardB = reversed.cards.get(makeCardKey('da:koe', 'listening_meaning'));
    expect(cardA).toEqual(cardB);
    expect(cardA!.reps).toBe(2);
    expect(cardA!.stability).toBeGreaterThan(2);
  });

  test('node_lookup inspects without auto-enrolling or penalizing unless addedToSrs=true', () => {
    const events: LearningEvent[] = [
      {
        ...baseMeta(addHours(BASE_TIME, 0), '1'),
        kind: 'node_lookup',
        payload: { nodeId: 'da:rugbroed', contentId: 'c1', addedToSrs: false },
      },
    ];

    const proj = projectLearnerState(events, DEFAULT_LEARNER_PREFERENCES, BASE_TIME);
    expect(proj.cards.size).toBe(0);
    expect(proj.nodes.get('da:rugbroed')?.lookups).toBe(1);

    // Explicitly adding enrolls the card
    events.push({
      ...baseMeta(addHours(BASE_TIME, 1), '2'),
      kind: 'node_lookup',
      payload: { nodeId: 'da:rugbroed', contentId: 'c1', addedToSrs: true },
    });
    const proj2 = projectLearnerState(events, DEFAULT_LEARNER_PREFERENCES, new Date(addHours(BASE_TIME, 2)));
    expect(proj2.cards.has(makeCardKey('da:rugbroed', 'listening_meaning'))).toBe(true);
  });

  test('implicit exposure boosts stability conservatively within sweet spot and respects cooldown', () => {
    const events: LearningEvent[] = [
      {
        ...baseMeta(addDays(BASE_TIME, 0), '1'),
        kind: 'card_enrolled',
        payload: { nodeId: 'da:bager', skill: 'listening_meaning', source: 'seed' },
      },
      {
        ...baseMeta(addHours(BASE_TIME, 1), '2'),
        kind: 'recall_review',
        payload: {
          nodeId: 'da:bager',
          skill: 'listening_meaning',
          passed: true,
          latencyMs: 1200,
          replays: 0,
        },
      },
    ];

    const beforeImplicit = projectLearnerState(
      events,
      DEFAULT_LEARNER_PREFERENCES,
      new Date(addDays(BASE_TIME, 2))
    );
    const cardBefore = beforeImplicit.cards.get(makeCardKey('da:bager', 'listening_meaning'))!;

    // Encounter in a story 2 days later (within retrievability sweet spot)
    const withImplicit: LearningEvent[] = [
      ...events,
      {
        ...baseMeta(addDays(BASE_TIME, 2), '3'),
        kind: 'implicit_exposure',
        payload: { nodeId: 'da:bager', contentId: 'story-1', mode: 'read', lookedUp: false },
      },
      // Duplicate encounter 10 minutes later -> must be ignored by cooldown
      {
        ...baseMeta(addHours(new Date(addDays(BASE_TIME, 2)), 0.16), '4'),
        kind: 'implicit_exposure',
        payload: { nodeId: 'da:bager', contentId: 'story-1', mode: 'read', lookedUp: false },
      },
    ];

    const afterImplicit = projectLearnerState(
      withImplicit,
      DEFAULT_LEARNER_PREFERENCES,
      new Date(addDays(BASE_TIME, 3))
    );
    const cardAfter = afterImplicit.cards.get(makeCardKey('da:bager', 'listening_meaning'))!;

    expect(cardAfter.implicitBoosts).toBe(1);
    expect(cardAfter.stability).toBeGreaterThan(cardBefore.stability);
  });

  test('automatically unlocks production_cloze card once receptive stability reaches threshold', () => {
    const events: LearningEvent[] = [
      {
        ...baseMeta(addDays(BASE_TIME, 0), '1'),
        kind: 'card_enrolled',
        payload: { nodeId: 'da:betale', skill: 'listening_meaning', source: 'seed' },
      },
      {
        ...baseMeta(addHours(BASE_TIME, 1), '2'),
        kind: 'recall_review',
        payload: { nodeId: 'da:betale', skill: 'listening_meaning', passed: true, latencyMs: 1200, replays: 0 },
      },
      {
        ...baseMeta(addDays(BASE_TIME, 2), '3'),
        kind: 'recall_review',
        payload: { nodeId: 'da:betale', skill: 'listening_meaning', passed: true, latencyMs: 1000, replays: 0 },
      },
      {
        ...baseMeta(addDays(BASE_TIME, 7), '4'),
        kind: 'recall_review',
        payload: { nodeId: 'da:betale', skill: 'listening_meaning', passed: true, latencyMs: 900, replays: 0 },
      },
    ];

    const proj = projectLearnerState(
      events,
      DEFAULT_LEARNER_PREFERENCES,
      new Date(addDays(BASE_TIME, 8))
    );
    const recCard = proj.cards.get(makeCardKey('da:betale', 'listening_meaning'))!;
    expect(recCard.stability).toBeGreaterThanOrEqual(DEFAULT_LEARNER_PREFERENCES.productionUnlockDays);
    expect(proj.cards.has(makeCardKey('da:betale', 'production_cloze'))).toBe(true);
  });
});

describe('packages/core · Adaptive Four Strands & Coverage', () => {
  test('perception ranks new contrasts first and uses latency to break equal accuracy', () => {
    const contrasts = ['fast', 'slow', 'new', 'wrong'].map((id) => ({
      id, languageId: 'da-DK', title: id, symbol: id, descriptionEs: '', articulationTipEs: '', pairs: [],
    }));
    const events: LearningEvent[] = [
      { contrastId: 'fast', correct: true, latencyMs: 200 },
      { contrastId: 'slow', correct: true, latencyMs: 700 },
      { contrastId: 'slow', correct: true, latencyMs: 900 },
      { contrastId: 'wrong', correct: false, latencyMs: 100 },
    ].map((payload, index) => ({
      ...baseMeta(addHours(BASE_TIME, index), String(index)),
      kind: 'perception_trial',
      payload: { ...payload, pairId: 'pair', speakerId: 'native' },
    }));
    const projection = projectLearnerState(events, DEFAULT_LEARNER_PREFERENCES, new Date(addHours(BASE_TIME, 5)));
    expect(projection.contrasts.get('slow')?.averageLatencyMs).toBe(800);
    expect(prioritizeContrasts(contrasts, projection.contrasts).map(({ id }) => id)).toEqual(['new', 'wrong', 'slow', 'fast']);
  });

  test('A0 stage allocates heavier study+input weights than A2_B1 25/25/25/25 equilibrium', () => {
    expect(STAGE_STRAND_WEIGHTS.A0.study).toBeGreaterThan(STAGE_STRAND_WEIGHTS.A2_B1.study);
    expect(STAGE_STRAND_WEIGHTS.A0.output).toBeLessThan(STAGE_STRAND_WEIGHTS.A2_B1.output);

    const a0Targets = getWeeklyStrandTargets('A0', 20);
    const total = a0Targets.input + a0Targets.study + a0Targets.output + a0Targets.fluency;
    expect(total).toBe(140);
    expect(a0Targets.study).toBe(63);
    expect(a0Targets.output).toBe(14);
  });

  test('compound transparency credits known coverage when all compound parts are known', () => {
    const events: LearningEvent[] = [
      { ...baseMeta(addHours(BASE_TIME, 0), '1'), kind: 'node_marked_known', payload: { nodeId: 'da:rug', known: true } },
      { ...baseMeta(addHours(BASE_TIME, 0), '2'), kind: 'node_marked_known', payload: { nodeId: 'da:broed', known: true } },
    ];
    const proj = projectLearnerState(events, DEFAULT_LEARNER_PREFERENCES, BASE_TIME);

    const edges: NodeEdge[] = [
      { sourceId: 'da:rugbroed', targetId: 'da:rug', relation: 'compound_of' },
      { sourceId: 'da:rugbroed', targetId: 'da:broed', relation: 'compound_of' },
    ];

    const item: ContentItem = {
      id: 'story-test',
      languageId: 'da-DK',
      sourceType: 'graded_story',
      title: 'Test',
      subtitleEs: 'Prueba',
      levelBand: 'A0',
      estimatedMinutes: 2,
      sentences: [
        {
          id: 's1',
          idx: 0,
          text: 'Et rugbrød.',
          translationEs: 'Un pan de centeno.',
          tokens: [
            { surface: 'Et', nodeId: 'da:et' },
            { surface: 'rugbrød', nodeId: 'da:rugbroed' },
            { surface: '.', isPunctuation: true },
          ],
        },
      ],
    };

    const cov = computeContentCoverage(item, proj, edges);
    expect(cov.totalLexicalTokens).toBe(2);
    expect(cov.knownTokens).toBe(1); // rugbrød recognized via rug + brød
    expect(cov.knownPct).toBe(50);
  });

  test('A0 cold-start planner selects seed dialogue even with 0 known words', () => {
    const proj = projectLearnerState([], DEFAULT_LEARNER_PREFERENCES, BASE_TIME);
    const mockPack = {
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
      contrasts: [
        {
          id: 'c-stod',
          languageId: 'da-DK',
          title: 'Stød',
          symbol: 'ˀ',
          descriptionEs: 'Stød',
          articulationTipEs: 'Tip',
          pairs: [
            {
              id: 'p-hun-hund',
              contrastId: 'c-stod',
              wordA: { text: 'hun', ipa: '[hun]', glossEs: 'ella' },
              wordB: { text: 'hund', ipa: '[hunˀ]', glossEs: 'perro' },
              speakers: [
                {
                  speakerId: 's1',
                  speakerName: 'Native',
                  isNative: true,
                  audioUrlA: '/a.mp3',
                  audioUrlB: '/b.mp3',
                },
              ],
            },
          ],
        },
      ],
      seedContents: [
        {
          id: 'seed-1',
          languageId: 'da-DK',
          sourceType: 'seed_dialogue',
          title: 'Hos bageren',
          subtitleEs: 'En la panadería',
          levelBand: 'A0',
          estimatedMinutes: 4,
          seedNodeIds: ['da:hej'],
          sentences: [],
        },
      ],
      milestones: [],
      normalizeAnswer: (s) => s.trim().toLowerCase(),
      checkTypedAnswer: () => ({ isExact: true, isAccepted: true, usedFallbackDigraph: false, distance: 0 }),
      explainOrthography: () => [],
      tokenizeSentence: () => [],
      tokenizeImportedText: () => ({} as ContentItem),
    } satisfies LanguagePack;

    const plan = planDailySession({ projection: proj, pack: mockPack, now: BASE_TIME });
    expect(plan.stage).toBe('A0');
    expect(plan.blocks.some((b) => b.kind === 'perception')).toBe(true);
    expect(plan.blocks.some((b) => b.kind === 'input' && b.contentId === 'seed-1')).toBe(true);

    const rescue = planDailySession({
      projection: proj,
      pack: mockPack,
      now: BASE_TIME,
      mode: 'rescue_2min',
    });
    expect(rescue.totalMinutes).toBe(2);
    expect(rescue.blocks.length).toBe(1);
  });
});

describe('packages/core · subtitle parser (11.2)', () => {
  test('parses SRT and WebVTT subtitles with exact timestamps and cleans markup', async () => {
    const { parseSubtitles } = await import('../src/index.ts');

    const srt = [
      '1',
      '00:00:01,250 --> 00:00:03,500',
      'Hej! Jeg hedder Mikkel.',
      '',
      '2',
      '00:00:04,000 --> 00:00:07,200',
      '<i>Jeg kommer fra</i>',
      'Danmark.',
    ].join('\n');

    expect(parseSubtitles(srt)).toEqual([
      { startMs: 1250, endMs: 3500, text: 'Hej! Jeg hedder Mikkel.' },
      { startMs: 4000, endMs: 7200, text: 'Jeg kommer fra Danmark.' },
    ]);

    const vtt = [
      'WEBVTT',
      '',
      'NOTE comment ignored',
      '',
      '01:02.100 --> 01:05.400 align:start',
      'Det koster tooghalvtreds kroner.',
      '',
      '00:01:06.000 --> 00:01:09.000',
      '<c>Jeg betaler med kort.</c>',
    ].join('\n');

    expect(parseSubtitles(vtt)).toEqual([
      { startMs: 62100, endMs: 65400, text: 'Det koster tooghalvtreds kroner.' },
      { startMs: 66000, endMs: 69000, text: 'Jeg betaler med kort.' },
    ]);
  });
});
