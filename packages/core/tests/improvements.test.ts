import { describe, expect, test } from 'bun:test';
import {
  computeContentCoverage,
  getCourseProgress,
  getWeeklyGoalProgress,
  isLightWeek,
  LearningEventSchema,
  projectLearnerState,
  weekDayKeys,
  type ContentItem,
  type LanguagePack,
  type LearningEvent,
} from '../src/index.ts';

let seq = 0;
export function at(createdAt: string, deviceId = 'pc-1') {
  seq += 1;
  return {
    eventId: `evt-imp-${String(seq).padStart(6, '0')}`,
    userId: 'user-1',
    languageId: 'da-DK',
    deviceId,
    createdAt,
  };
}

const NOW = new Date('2026-12-10T18:00:00Z');
const UTC = { timeZoneOffsetMinutes: 0 };

function project(events: LearningEvent[], now = NOW) {
  for (const event of events) expect(LearningEventSchema.safeParse(event).success).toBe(true);
  return projectLearnerState(events, undefined, now, UTC);
}

describe('unit minutes are not counted twice (1.1)', () => {
  test('a legacy 20-minute unit with its dialogue adds up to 20 minutes', () => {
    const state = project([
      { ...at('2026-12-10T12:00:00.000Z'), kind: 'content_completed', payload: { contentId: 'da-a0-001', mode: 'input', durationMs: 540_000 } },
      { ...at('2026-12-10T12:00:01.000Z'), kind: 'course_unit_completed', payload: { unitId: 'u1', durationMs: 1_200_000, outcome: 'completed' } },
    ]);
    const day = state.activityByDay.get('2026-12-10')!;
    expect(day.minutes).toBe(20);
    expect(state.weeklyMinutesByStrand.study + state.weeklyMinutesByStrand.input).toBe(20);
  });

  test('legacy writing inside the unit is not added on top of the unit time', () => {
    const state = project([
      { ...at('2026-12-10T11:55:00.000Z'), kind: 'production_submission', payload: { contentId: 'da-a0-001', prompt: 'p', responseText: 'Jeg hedder Ana.', durationMs: 180_000 } },
      { ...at('2026-12-10T11:59:59.000Z'), kind: 'content_completed', payload: { contentId: 'da-a0-001', mode: 'input', durationMs: 540_000 } },
      { ...at('2026-12-10T12:00:00.000Z'), kind: 'course_unit_completed', payload: { unitId: 'u1', durationMs: 1_200_000, outcome: 'completed' } },
    ]);
    expect(state.activityByDay.get('2026-12-10')!.minutes).toBe(20);
  });

  test('activity on another device during the unit still counts', () => {
    const state = project([
      { ...at('2026-12-10T11:50:00.000Z', 'iphone-1'), kind: 'content_completed', payload: { contentId: 'x', mode: 'input', durationMs: 300_000 } },
      { ...at('2026-12-10T12:00:00.000Z'), kind: 'course_unit_completed', payload: { unitId: 'u1', durationMs: 1_200_000, outcome: 'completed' } },
    ]);
    expect(state.activityByDay.get('2026-12-10')!.minutes).toBe(25);
  });

  test('active-time units credit exactly what they say, in any event order', () => {
    const events: LearningEvent[] = [
      { ...at('2026-12-10T12:00:00.000Z'), kind: 'content_completed', payload: { contentId: 'da-a0-001', mode: 'input', durationMs: 540_000, unitId: 'u1' } },
      { ...at('2026-12-10T12:00:01.000Z'), kind: 'course_unit_completed', payload: { unitId: 'u1', durationMs: 660_000, outcome: 'completed', timing: 'active' } },
    ];
    const forward = project(events);
    const backward = project([...events].reverse());
    expect(forward.activityByDay.get('2026-12-10')!.minutes).toBe(20);
    expect(forward.activityByDay.get('2026-12-10')!.bySource.course).toBe(20);
    expect(backward.activityByDay.get('2026-12-10')).toEqual(forward.activityByDay.get('2026-12-10'));
  });
});

describe('skipped, practiced and demonstrated units (1.2)', () => {
  const pack = {
    course: [
      {
        id: 'm1', order: 1, code: 'M1', titleEs: 'M', subtitleEs: '', cefrBand: 'A0',
        units: ['u1', 'u2', 'u3', 'u4'].map((id, order) => ({
          id, moduleId: 'm1', order, code: id, titleEs: id, subtitleEs: '', objectiveEs: '', cefrBand: 'A0',
          kind: 'lesson', estimatedMinutes: 10, keyNodeIds: [], theoryCards: [], practiceItems: [],
        })),
      },
    ],
  } as unknown as LanguagePack;

  test('each outcome keeps its meaning and a better later result wins', () => {
    const state = project([
      { ...at('2026-12-09T10:00:00Z'), kind: 'course_unit_completed', payload: { unitId: 'u1', durationMs: 0, outcome: 'skipped' } },
      { ...at('2026-12-09T10:10:00Z'), kind: 'course_unit_completed', payload: { unitId: 'u2', durationMs: 600_000, outcome: 'completed', practiceScore: 0.5, timing: 'active' } },
      { ...at('2026-12-09T10:20:00Z'), kind: 'course_unit_completed', payload: { unitId: 'u3', durationMs: 60_000, outcome: 'tested_out', timing: 'active' } },
      { ...at('2026-12-09T10:30:00Z'), kind: 'course_unit_completed', payload: { unitId: 'u2', durationMs: 0, outcome: 'skipped' } },
    ]);
    expect(state.unitOutcomes.get('u1')).toBe('skipped');
    expect(state.unitOutcomes.get('u2')).toBe('practiced');
    expect(state.unitOutcomes.get('u3')).toBe('demonstrated');
    const progress = getCourseProgress(pack, state);
    expect(progress.completed).toBe(3);
    expect(progress.skipped).toBe(1);
    expect(progress.demonstrated).toBe(1);
    expect(progress.nextRecommended?.unit.id).toBe('u4');
  });

  test('a unit without a session counts as an active day but not for the session streak', () => {
    const state = project([
      { ...at('2026-12-10T12:00:00Z'), kind: 'course_unit_completed', payload: { unitId: 'u1', durationMs: 900_000, outcome: 'completed', timing: 'active' } },
    ]);
    expect(state.streakDays).toBe(0);
    const goal = getWeeklyGoalProgress(state, { unit: 'days', target: 5 });
    expect(goal.activeDays).toBe(1);
    expect(goal.bySource.course).toBe(15);
  });
});

describe('weekly goal (1.2, 5.1)', () => {
  test('weeks start on Monday', () => {
    expect(weekDayKeys('2026-12-10')).toEqual([
      '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13',
    ]);
    expect(weekDayKeys('2026-12-07')[0]).toBe('2026-12-07');
    expect(weekDayKeys('2026-12-13')[0]).toBe('2026-12-07');
  });

  test('coming back after a break halves the target', () => {
    const review = (createdAt: string) => ({
      ...at(createdAt),
      kind: 'session_completed' as const,
      payload: { mode: 'rescue_2min' as const, durationMs: 120_000, plannedMinutes: 2, blocksDone: 1, blocksPlanned: 1 },
    });
    const back = project([review('2026-11-20T10:00:00Z'), review('2026-12-08T10:00:00Z')]);
    expect(isLightWeek(back)).toBe(true);
    const goal = getWeeklyGoalProgress(back, { unit: 'days', target: 5 });
    expect(goal.target).toBe(3);
    expect(goal.rescueSessions).toBe(1);

    const steady = project([review('2026-12-05T10:00:00Z'), review('2026-12-08T10:00:00Z')]);
    expect(isLightWeek(steady)).toBe(false);
    expect(isLightWeek(project([]))).toBe(false);
  });
});

describe('sessions without any block done', () => {
  test('do not count as a session nor keep the streak', () => {
    const session = (blocksDone: number) => ({
      ...at('2026-12-10T10:00:00Z'),
      kind: 'session_completed' as const,
      payload: { mode: 'standard' as const, durationMs: 5_000, plannedMinutes: 20, blocksDone, blocksPlanned: 4 },
    });
    expect(project([session(0)]).streakDays).toBe(0);
    expect(project([session(0)]).activityByDay.get('2026-12-10')?.sessionsCompleted ?? 0).toBe(0);
    expect(project([session(1)]).streakDays).toBe(1);
  });
});

describe('coverage without assessable words (1.3)', () => {
  const item = (text: string, tokens: ContentItem['sentences'][number]['tokens']): ContentItem => ({
    id: 'c', languageId: 'da-DK', sourceType: 'imported_article', title: 't', subtitleEs: '', levelBand: 'A1',
    estimatedMinutes: 1, sentences: [{ id: 's1', idx: 0, text, translationEs: '', tokens }],
  });

  test('only figures', () => {
    const report = computeContentCoverage(
      item('12:30. 14:45.', [
        { surface: '12:30', isNonLexical: true }, { surface: '.', isPunctuation: true },
        { surface: '14:45', isNonLexical: true }, { surface: '.', isPunctuation: true },
      ]),
      project([])
    );
    expect(report.band).toBe('unassessable');
    expect(report.knownPct).toBe(0);
    expect(report.familiarPct).toBe(0);
    expect(report.figureTokens).toBe(2);
  });

  test('only names', () => {
    const report = computeContentCoverage(
      item('Mette Frederiksen.', [{ surface: 'Mette', isNonLexical: true }, { surface: 'Frederiksen', isNonLexical: true }, { surface: '.', isPunctuation: true }]),
      project([])
    );
    expect(report.band).toBe('unassessable');
    expect(report.figureTokens).toBe(0);
  });

  test('a mixed text is measured on its words only', () => {
    const report = computeContentCoverage(
      item('Klokken er 12:30.', [
        { surface: 'Klokken', nodeId: 'da:klokken' }, { surface: 'er', nodeId: 'da:er' },
        { surface: '12:30', isNonLexical: true }, { surface: '.', isPunctuation: true },
      ]),
      project([])
    );
    expect(report.band).not.toBe('unassessable');
    expect(report.totalLexicalTokens).toBe(2);
    expect(report.figureTokens).toBe(1);
  });

  test('a word that had to be looked up is not familiar until it is read without help or reviewed', () => {
    const text = item('Hun mener.', [{ surface: 'Hun', nodeId: 'da:hun' }, { surface: 'mener', nodeId: 'da:mene' }, { surface: '.', isPunctuation: true }]);
    const read = (createdAt: string, nodeId: string, lookedUp: boolean) => ({
      ...at(createdAt), kind: 'implicit_exposure' as const, payload: { nodeId, contentId: 'c', mode: 'read' as const, lookedUp },
    });
    const first = [read('2026-12-07T10:00:00Z', 'da:hun', false), read('2026-12-07T10:00:00Z', 'da:mene', true)];
    expect(computeContentCoverage(text, project(first))).toMatchObject({ familiarPct: 50, unknownNodeIds: ['da:mene'] });

    const again = read('2026-12-08T10:00:00Z', 'da:mene', false);
    expect(computeContentCoverage(text, project([...first, again])).familiarPct).toBe(100);

    const enrolled = {
      ...at('2026-12-07T10:01:00Z'), kind: 'card_enrolled' as const,
      payload: { nodeId: 'da:mene', skill: 'listening_meaning' as const, source: 'lookup' as const },
    };
    expect(computeContentCoverage(text, project([...first, enrolled])).familiarPct).toBe(100);
  });
});

describe('missions with reserved check material (2.1)', () => {
  const variant = (id: string, voiceId: string) => ({
    id,
    voiceId,
    lines: [{ speaker: 'clerk' as const, text: 'Hej', translationEs: 'Hola' }],
    questions: [
      { id: 'q1', promptEs: '?', options: ['a', 'b'], correctIndex: 0, skill: 'gist' as const },
      { id: 'q2', promptEs: '?', options: ['a', 'b'], correctIndex: 1, skill: 'number' as const },
    ],
  });
  const mission: import('../src/index.ts').Mission = {
    id: 'bakery',
    titleEs: 'Panadería',
    situationEs: '',
    goalEs: '',
    voices: [],
    variants: ['b1', 'p1', 'p2', 'd7', 'd14'].map((id) => variant(id, id.startsWith('p') ? 'F1' : 'F2')),
    schedule: { baseline: ['b1'], practice: ['p1', 'p2', 'd7'], day7: ['d7'], day14: ['d14'] },
  };
  const answer = (createdAt: string, phase: import('../src/index.ts').MissionPhase, variantId: string, questionId: string, correct: boolean, usedTranscript = false): LearningEvent => ({
    ...at(createdAt),
    kind: 'mission_attempt',
    payload: { missionId: 'bakery', variantId, phase, questionId, correct, replays: 0, usedTranscript, durationMs: 20_000 },
  });

  test('starts with the baseline and practice never offers reserved variants', async () => {
    const { getMissionState } = await import('../src/index.ts');
    const fresh = getMissionState(mission, [], NOW, 0);
    expect(fresh.phaseDue).toBe('baseline');
    expect(fresh.pendingCheckVariantIds).toEqual(['b1']);
    expect(fresh.practiceVariantIds).toEqual(['p1', 'p2']);
  });

  test('day 7 opens seven local days after the baseline, then day 14', async () => {
    const { getMissionState } = await import('../src/index.ts');
    const events = [
      answer('2026-12-01T09:00:00Z', 'baseline', 'b1', 'q1', true),
      answer('2026-12-01T09:00:10Z', 'baseline', 'b1', 'q2', false),
      answer('2026-12-03T09:00:00Z', 'practice', 'p1', 'q1', true),
    ];
    const day6 = getMissionState(mission, events, new Date('2026-12-07T12:00:00Z'), 0);
    expect(day6.phaseDue).toBe('practice');
    expect(day6.nextCheckOn).toBe('2026-12-08');
    expect(day6.practiceVariantIds[0]).toBe('p2');
    const day7 = getMissionState(mission, events, new Date('2026-12-08T12:00:00Z'), 0);
    expect(day7.phaseDue).toBe('day7');
    expect(day7.pendingCheckVariantIds).toEqual(['d7']);

    const afterDay7 = [...events, answer('2026-12-08T12:00:00Z', 'day7', 'd7', 'q1', true), answer('2026-12-08T12:00:10Z', 'day7', 'd7', 'q2', true)];
    expect(getMissionState(mission, afterDay7, new Date('2026-12-10T12:00:00Z'), 0)).toMatchObject({ phaseDue: 'practice', nextCheckOn: '2026-12-15' });
    expect(getMissionState(mission, afterDay7, new Date('2026-12-15T12:00:00Z'), 0).phaseDue).toBe('day14');
  });

  test('results count only the first answer, and only when given without the transcript', async () => {
    const { getMissionState } = await import('../src/index.ts');
    const state = getMissionState(mission, [
      answer('2026-12-01T09:00:00Z', 'baseline', 'b1', 'q1', true, true),
      answer('2026-12-01T09:00:10Z', 'baseline', 'b1', 'q2', false),
      answer('2026-12-01T09:00:20Z', 'baseline', 'b1', 'q2', true),
    ], NOW, 0);
    expect(state.results.baseline).toEqual({ attempts: 2, firstTryCorrect: 0 });
  });
});

describe('unit progress across devices (3.1)', () => {
  const save = (createdAt: string, deviceId: string, stepId: string, draft?: string): LearningEvent => ({
    ...at(createdAt, deviceId),
    kind: 'unit_progress_saved',
    payload: { unitId: 'u1', stepId, practiceIdx: 2, practiceResults: { a: true }, sentenceIdx: 3, draft, activeMs: 300_000 },
  });

  test('the latest save wins and completing the unit clears it', () => {
    const state = project([save('2026-12-09T20:00:00Z', 'pc-1', 'practice'), save('2026-12-10T08:00:00Z', 'iphone-1', 'dialogue')]);
    expect(state.unitProgress.get('u1')).toMatchObject({ stepId: 'dialogue', deviceId: 'iphone-1', sentenceIdx: 3, practiceResults: { a: true } });
    const done = project([
      save('2026-12-09T20:00:00Z', 'pc-1', 'practice'),
      { ...at('2026-12-10T09:00:00Z'), kind: 'course_unit_completed', payload: { unitId: 'u1', durationMs: 60_000, outcome: 'completed', timing: 'active' } },
    ]);
    expect(done.unitProgress.has('u1')).toBe(false);
  });

  test('two devices with different drafts keep both', () => {
    const state = project([
      save('2026-12-10T08:00:00Z', 'pc-1', 'production', 'Jeg hedder Ana og jeg bor i'),
      save('2026-12-10T08:01:00Z', 'iphone-1', 'production', 'Jeg bor i Aarhus.'),
    ]);
    const progress = state.unitProgress.get('u1')!;
    expect(progress.draft).toBe('Jeg bor i Aarhus.');
    expect(progress.otherDraft).toMatchObject({ text: 'Jeg hedder Ana og jeg bor i', deviceId: 'pc-1' });
  });

  test('saves from the same device simply replace the draft', () => {
    const state = project([
      save('2026-12-10T08:00:00Z', 'pc-1', 'production', 'Jeg'),
      save('2026-12-10T08:01:00Z', 'pc-1', 'production', 'Jeg hedder Ana.'),
    ]);
    expect(state.unitProgress.get('u1')?.otherDraft).toBeUndefined();
  });
});

describe('one main action on Hoy (3.2)', () => {
  const unit = (id: string, order: number) => ({
    id, moduleId: 'm1', order, code: `1.${order}`, titleEs: `Unidad ${id}`, subtitleEs: '', objectiveEs: `Objetivo ${id}`, cefrBand: 'A0',
    kind: 'lesson', estimatedMinutes: 15, keyNodeIds: [], theoryCards: [], practiceItems: [],
  });
  const pack = {
    course: [{ id: 'm1', order: 1, code: 'M1', titleEs: 'M', subtitleEs: '', cefrBand: 'A0', units: [unit('u1', 1), unit('u2', 2)] }],
    missions: [],
  } as unknown as LanguagePack;
  const halfway: LearningEvent = {
    ...at('2026-12-09T20:00:00Z', 'pc-1'),
    kind: 'unit_progress_saved',
    payload: { unitId: 'u1', stepId: 'dialogue', practiceIdx: 3, activeMs: 9 * 60_000 },
  };

  test('a unit left halfway yesterday comes first, with the minutes left and why', async () => {
    const { recommendTodayAction } = await import('../src/index.ts');
    const events = [halfway];
    const plan = recommendTodayAction({ pack, projection: project(events), events, now: NOW, availableMinutes: 10, context: 'listen', dueCount: 4, sessionMinutes: 18, timeZoneOffsetMinutes: 0 });
    expect(plan.primary).toMatchObject({ kind: 'resume_unit', titleEs: 'Retoma «Unidad u1»', minutes: 6, params: { unitId: 'u1' } });
    expect(plan.primary.reasonEs).toContain('ayer');
    expect(plan.primary.reasonEs).toContain('Diálogo');
    expect(plan.budget).toEqual({ course: 6, review: 1, other: 3, total: 10 });
  });

  test('a large review backlog goes first', async () => {
    const { recommendTodayAction } = await import('../src/index.ts');
    const events = [halfway];
    const plan = recommendTodayAction({ pack, projection: project(events), events, now: NOW, availableMinutes: 20, context: 'listen', dueCount: 40, sessionMinutes: 18, timeZoneOffsetMinutes: 0 });
    expect(plan.primary.kind).toBe('review');
    expect(plan.secondary[0]?.kind).toBe('resume_unit');
  });

  test('without a unit in progress the next unit is proposed; with two minutes, the rescue', async () => {
    const { recommendTodayAction } = await import('../src/index.ts');
    const fresh = recommendTodayAction({ pack, projection: project([]), events: [], now: NOW, availableMinutes: 20, context: 'listen', dueCount: 0, sessionMinutes: 18 });
    expect(fresh.primary).toMatchObject({ kind: 'next_unit', params: { unitId: 'u1' } });
    const rushed = recommendTodayAction({ pack, projection: project([]), events: [], now: NOW, availableMinutes: 2, context: 'listen', dueCount: 3, sessionMinutes: 18 });
    expect(rushed.primary.kind).toBe('rescue');
  });

  test('text-only mode never proposes a listening mission', async () => {
    const { recommendTodayAction } = await import('../src/index.ts');
    const withMission = { ...pack, missions: [{ id: 'm', titleEs: 'Panadería', situationEs: '', goalEs: '', voices: [], variants: [], schedule: { baseline: [], practice: [], day7: [], day14: [] } }] } as unknown as LanguagePack;
    const plan = recommendTodayAction({ pack: withMission, projection: project([]), events: [], now: NOW, availableMinutes: 20, context: 'text_only', dueCount: 0, sessionMinutes: 18 });
    expect([plan.primary, ...plan.secondary].some((action) => action.kind === 'mission' || action.kind === 'mission_check')).toBe(false);
  });
});

describe('optional placement check (4.2)', () => {
  const listen = (id: string) => ({ id, kind: 'listen_choose', promptEs: '', audioText: '', options: [{ label: 'a' }], correctIndex: 0, explanationEs: '' });
  const fill = (id: string) => ({ id, kind: 'fill_choice', promptEs: '', before: '', after: '', translationEs: '', options: ['a'], correctIndex: 0, audioText: '', explanationEs: '' });
  const mod = (id: string, order: number) => ({
    id, order, code: id, titleEs: id, subtitleEs: '', cefrBand: 'A0',
    units: [{ id: `${id}-u`, moduleId: id, order: 1, code: '1', titleEs: '', subtitleEs: '', objectiveEs: '', cefrBand: 'A0', kind: 'lesson', estimatedMinutes: 5, keyNodeIds: [], theoryCards: [], practiceItems: [listen(`${id}-l`), fill(`${id}-f`)] }],
  });
  const pack = { course: [mod('m1', 1), mod('m2', 2), mod('m3', 3)] } as unknown as LanguagePack;

  test('one listening and one reading item per module', async () => {
    const { buildPlacementCheck } = await import('../src/index.ts');
    const items = buildPlacementCheck(pack);
    expect(items.map((entry) => [entry.moduleId, entry.skill])).toEqual([
      ['m1', 'listening'], ['m1', 'reading'], ['m2', 'listening'], ['m2', 'reading'], ['m3', 'listening'], ['m3', 'reading'],
    ]);
  });

  test('only a run of passed modules from the start is offered to skip', async () => {
    const { buildPlacementCheck, placementResult } = await import('../src/index.ts');
    const items = buildPlacementCheck(pack);
    const results = placementResult(pack, items, { 'm1-l': true, 'm1-f': true, 'm2-l': true, 'm2-f': false, 'm3-l': true, 'm3-f': true });
    expect(results.map((r) => r.suggest)).toEqual(['test_out', 'start_here', 'later']);
    expect(placementResult(pack, items, {}).map((r) => r.suggest)).toEqual(['start_here', 'later', 'later']);
  });
});

describe('writing: rewrite from memory and deferred sentence (6.1)', () => {
  const v2Feedback = (correctedText: string, kinds: Array<'word_order' | 'spelling' | 'gender'>) => ({
    correctedText,
    explanation: 'Regla V2.',
    isCorrect: false,
    issues: kinds.map((kind) => ({ kind, original: 'jeg cykler', correction: 'cykler jeg', noteEs: 'El verbo va segundo.' })),
    reinforceNodeIds: [],
    grammarNoteIds: [],
    provider: 'local_heuristic' as const,
  });

  test('a word-order correction schedules a new sentence three days later', async () => {
    const { getWritingFollowUps } = await import('../src/index.ts');
    const submission = { ...at('2026-12-07T10:00:00.000Z'), kind: 'production_submission' as const, payload: { prompt: 'p', responseText: 'I dag jeg cykler.', durationMs: 60_000 } };
    const events: LearningEvent[] = [
      submission,
      { ...at('2026-12-07T10:00:05.000Z'), kind: 'production_feedback', payload: { submissionId: submission.eventId, feedback: v2Feedback('I dag cykler jeg.', ['word_order']) } },
    ];
    const pack = { transferPromptsEs: { word_order: ['Cuenta qué haces mañana empezando por «I morgen».'] } };
    const scheduled = getWritingFollowUps(project(events, new Date('2026-12-09T12:00:00Z')), new Date('2026-12-09T12:00:00Z'), { pack, ...UTC });
    expect(scheduled).toEqual([
      expect.objectContaining({ submissionId: submission.eventId, focusKind: 'word_order', dueOn: '2026-12-10', status: 'scheduled', promptEs: 'Cuenta qué haces mañana empezando por «I morgen».' }),
    ]);
    expect(getWritingFollowUps(project(events), NOW, { pack, ...UTC })[0]!.status).toBe('due');
  });

  test('spelling alone does not schedule a follow-up', async () => {
    const { getWritingFollowUps } = await import('../src/index.ts');
    const submission = { ...at('2026-12-07T10:00:00.000Z'), kind: 'production_submission' as const, payload: { prompt: 'p', responseText: 'Jeg hedder Anna', durationMs: 60_000 } };
    const state = project([
      submission,
      { ...at('2026-12-07T10:00:05.000Z'), kind: 'production_feedback', payload: { submissionId: submission.eventId, feedback: v2Feedback('Jeg hedder Ana.', ['spelling']) } },
    ]);
    expect(getWritingFollowUps(state, NOW, UTC)).toEqual([]);
  });

  test('the follow-up is done, and recurred when the same issue comes back', async () => {
    const { getWritingFollowUps } = await import('../src/index.ts');
    const original = { ...at('2026-12-06T10:00:00.000Z'), kind: 'production_submission' as const, payload: { prompt: 'p', responseText: 'I dag jeg cykler.', durationMs: 60_000 } };
    const answer = {
      ...at('2026-12-10T09:00:00.000Z'),
      kind: 'production_submission' as const,
      payload: { prompt: 'q', responseText: 'I morgen jeg spiser.', durationMs: 60_000, followUpOf: original.eventId, focusKind: 'word_order' as const },
    };
    const base: LearningEvent[] = [
      original,
      { ...at('2026-12-06T10:00:05.000Z'), kind: 'production_feedback', payload: { submissionId: original.eventId, feedback: v2Feedback('I dag cykler jeg.', ['word_order']) } },
      answer,
    ];
    const pending = getWritingFollowUps(project(base), NOW, UTC).find((f) => f.submissionId === original.eventId)!;
    expect(pending).toMatchObject({ status: 'done', answerId: answer.eventId });
    expect(pending.recurred).toBeUndefined();

    const recurred = [
      ...base,
      { ...at('2026-12-10T09:00:05.000Z'), kind: 'production_feedback' as const, payload: { submissionId: answer.eventId, feedback: v2Feedback('I morgen spiser jeg.', ['word_order']) } },
    ];
    const followUps = getWritingFollowUps(project(recurred), NOW, UTC);
    expect(followUps.find((f) => f.submissionId === original.eventId)!.recurred).toBe(true);
    // The recurring answer schedules its own follow-up.
    expect(followUps.find((f) => f.submissionId === answer.eventId)).toMatchObject({ status: 'scheduled', dueOn: '2026-12-13' });
  });

  test('rewrites are projected on their submission and compared loosely', async () => {
    const { matchesCorrection } = await import('../src/index.ts');
    const submission = { ...at('2026-12-10T10:00:00.000Z'), kind: 'production_submission' as const, payload: { prompt: 'p', responseText: 'I dag jeg cykler.', durationMs: 60_000 } };
    const state = project([
      submission,
      { ...at('2026-12-10T10:02:00.000Z'), kind: 'production_rewrite', payload: { submissionId: submission.eventId, text: 'i dag cykler jeg', matchesCorrection: true, hintsUsed: 1, durationMs: 40_000 } },
    ]);
    expect(state.productionSubmissions[0]!.rewrites).toEqual([
      { text: 'i dag cykler jeg', matchesCorrection: true, hintsUsed: 1, createdAt: '2026-12-10T10:02:00.000Z' },
    ]);
    expect(state.activityByDay.get('2026-12-10')!.bySource.writing).toBeGreaterThan(1);
    expect(matchesCorrection('i dag  cykler jeg', 'I dag cykler jeg.')).toBe(true);
    expect(matchesCorrection('I dag jeg cykler.', 'I dag cykler jeg.')).toBe(false);
  });
});

describe('review that explains itself (7.1)', () => {
  const review = (createdAt: string, passed: boolean, extra: Record<string, unknown> = {}) => ({
    ...at(createdAt),
    kind: 'recall_review' as const,
    payload: { nodeId: 'da:hej', skill: 'listening_meaning' as const, passed, latencyMs: 3000, replays: 0, ...extra },
  });

  test('a pass after a hint is graded Hard: a shorter interval than a clean pass', () => {
    const clean = project([review('2026-12-01T10:00:00.000Z', true), review('2026-12-03T10:00:00.000Z', true)]);
    const hinted = project([review('2026-12-01T10:00:00.000Z', true), review('2026-12-03T10:00:00.000Z', true, { hinted: true })]);
    const [cleanCard] = [...clean.cards.values()];
    const [hintedCard] = [...hinted.cards.values()];
    expect(cleanCard!.key).toBe(hintedCard!.key);
    expect(Date.parse(hintedCard!.dueAt)).toBeLessThan(Date.parse(cleanCard!.dueAt));
  });

  test('a suspended card never falls due, and reactivating brings it back', async () => {
    const { getDueCardsSorted, forecastReviewLoad } = await import('../src/index.ts');
    const base: LearningEvent[] = [review('2026-12-01T10:00:00.000Z', false)];
    expect(getDueCardsSorted(project(base), undefined, NOW)).toHaveLength(1);
    const suspend = { ...at('2026-12-02T10:00:00.000Z'), kind: 'card_suspended' as const, payload: { nodeId: 'da:hej', skill: 'listening_meaning' as const, suspended: true } };
    const suspended = project([...base, suspend]);
    expect([...suspended.cards.values()][0]!.suspended).toBe(true);
    expect(getDueCardsSorted(suspended, undefined, NOW)).toHaveLength(0);
    expect(forecastReviewLoad(suspended, NOW, 3, UTC).every((day) => day.count === 0)).toBe(true);
    const resume = { ...at('2026-12-03T10:00:00.000Z'), kind: 'card_suspended' as const, payload: { nodeId: 'da:hej', skill: 'listening_meaning' as const, suspended: false } };
    expect(getDueCardsSorted(project([...base, suspend, resume]), undefined, NOW)).toHaveLength(1);
  });

  test('explainDue says how long ago and the estimated recall against the goal', async () => {
    const { explainDue, DEFAULT_LEARNER_PREFERENCES } = await import('../src/index.ts');
    const state = project([review('2026-12-04T10:00:00.000Z', true)]);
    const card = [...state.cards.values()][0]!;
    const text = explainDue(card, DEFAULT_LEARNER_PREFERENCES, NOW);
    expect(text).toMatch(/^Hace 6 días · recuerdo estimado \d+ % \(tu objetivo es \d+ %\)$/);
  });

  test('forecast counts overdue cards today and the rest on their day', async () => {
    const { forecastReviewLoad } = await import('../src/index.ts');
    const state = project([review('2026-12-01T10:00:00.000Z', false)]);
    const load = forecastReviewLoad(state, NOW, 7, UTC);
    expect(load).toHaveLength(7);
    expect(load[0]).toEqual({ dayKey: '2026-12-10', count: 1, minutes: 1 });
    expect(load[6]!.dayKey).toBe('2026-12-16');
  });

  test('a higher retention goal costs more review minutes', async () => {
    const { simulateRetentionLoad } = await import('../src/index.ts');
    const events: LearningEvent[] = [];
    for (let i = 0; i < 40; i += 1) {
      events.push({ ...at('2026-12-01T10:00:00.000Z'), kind: 'recall_review', payload: { nodeId: `da:w${i}`, skill: 'listening_meaning', passed: true, latencyMs: 2000, replays: 0 } });
    }
    const state = project(events);
    const low = simulateRetentionLoad(state, 0.8, 30, { now: NOW });
    const high = simulateRetentionLoad(state, 0.95, 30, { now: NOW });
    expect(high).toBeGreaterThan(low);
  });

  test('leeches and example sentences', async () => {
    const { isLeech, exampleSentencesFor } = await import('../src/index.ts');
    const card = [...project([review('2026-12-01T10:00:00.000Z', true)]).cards.values()][0]!;
    expect(isLeech(card)).toBe(false);
    expect(isLeech({ ...card, lapses: 4 })).toBe(true);
    const contents = [
      { id: 'c1', sentences: [
        { id: 's1', idx: 0, text: 'Hej, Ana!', translationEs: '¡Hola, Ana!', tokens: [{ surface: 'Hej', nodeId: 'da:hej' }] },
        { id: 's2', idx: 1, text: 'Farvel.', translationEs: 'Adiós.', tokens: [{ surface: 'Farvel', nodeId: 'da:farvel' }] },
      ] },
      { id: 'c2', sentences: [{ id: 's3', idx: 0, text: 'Hej, Ana!', translationEs: '¡Hola, Ana!', tokens: [{ surface: 'Hej', nodeId: 'da:hej' }] }] },
    ] as unknown as ContentItem[];
    expect(exampleSentencesFor('da:hej', contents)).toEqual([{ text: 'Hej, Ana!', translationEs: '¡Hola, Ana!', contentId: 'c1', sentenceId: 's1' }]);
  });
});

describe('connected node inspector and confusables (8.1)', () => {
  test('nodeContext finds earliest lookup sentence, related nodes, and confusables', async () => {
    const { nodeContext, buildConfusableDrill } = await import('../src/index.ts');
    const contents = [
      {
        id: 'c1',
        sentences: [
          {
            id: 's1',
            idx: 0,
            text: 'Jeg drikker en kaffe.',
            translationEs: 'Bebo un café.',
            tokens: [
              { surface: 'Jeg', nodeId: 'da:jeg' },
              { surface: 'drikker', nodeId: 'da:drikke' },
              { surface: 'en', nodeId: 'da:en' },
              { surface: 'kaffe', nodeId: 'da:kaffe' },
              { surface: '.', isPunctuation: true },
            ],
          },
        ],
      },
      {
        id: 'c2',
        sentences: [
          {
            id: 's2',
            idx: 0,
            text: 'Kaffen er varm.',
            translationEs: 'El café está caliente.',
            tokens: [
              { surface: 'Kaffen', nodeId: 'da:kaffe' },
              { surface: 'er', nodeId: 'da:vaere' },
              { surface: 'varm', nodeId: 'da:varm' },
              { surface: '.', isPunctuation: true },
            ],
          },
          {
            id: 's3',
            idx: 1,
            text: 'Jeg køber kage.',
            translationEs: 'Compro pastel.',
            tokens: [
              { surface: 'Jeg', nodeId: 'da:jeg' },
              { surface: 'køber', nodeId: 'da:kobe' },
              { surface: 'kage', nodeId: 'da:kage' },
              { surface: '.', isPunctuation: true },
            ],
          },
        ],
      },
    ] as unknown as ContentItem[];

    const edges = [
      { sourceId: 'da:kaffe', targetId: 'da:kage', relation: 'confuses_with' as const, noteEs: 'kaffe / kage' },
      { sourceId: 'da:kaffebar', targetId: 'da:kaffe', relation: 'compound_of' as const },
    ];

    const events: LearningEvent[] = [
      {
        ...at('2026-12-08T10:00:00.000Z'),
        kind: 'node_lookup',
        payload: { nodeId: 'da:kaffe', contentId: 'c2', sentenceId: 's2', addedToSrs: false },
      },
      {
        ...at('2026-12-09T10:00:00.000Z'),
        kind: 'node_lookup',
        payload: { nodeId: 'da:kaffe', contentId: 'c1', sentenceId: 's1', addedToSrs: false },
      },
    ];

    const ctx = nodeContext('da:kaffe', events, contents, edges);
    expect(ctx.firstSeen).toEqual({
      contentId: 'c2',
      sentenceId: 's2',
      text: 'Kaffen er varm.',
      surface: 'Kaffen',
    });
    expect(ctx.related).toEqual([{ nodeId: 'da:kaffebar', relation: 'compound_of', noteEs: undefined }]);
    expect(ctx.confusables).toEqual(['da:kage']);

    const drill = buildConfusableDrill('da:kaffe', 'da:kage', contents);
    expect(drill.length).toBe(3);
    expect(drill[0]!.answer).toBe('da:kaffe');
    expect(drill[1]!.answer).toBe('da:kage');
    expect(drill[1]!.sentence).toBe('Jeg køber _____.');
    expect(drill[1]!.options).toEqual(['da:kaffe', 'da:kage']);
  });
});

describe('comprehension checks and gist self-reports (9.2)', () => {
  test('projects comprehension_check and gist_self_report per content', () => {
    const state = project([
      {
        ...at('2026-12-10T09:00:00.000Z'),
        kind: 'comprehension_check',
        payload: { contentId: 'da-seed-02-bageren', questionId: 'q-bageren-1', correct: true, stage: 'audio_only' },
      },
      {
        ...at('2026-12-10T09:01:00.000Z'),
        kind: 'gist_self_report',
        payload: { contentId: 'da-seed-02-bageren', understood: true, unaidedPct: 75 },
      },
    ]);
    expect(state.comprehensionChecks.get('da-seed-02-bageren')).toEqual([
      { questionId: 'q-bageren-1', correct: true, stage: 'audio_only', createdAt: '2026-12-10T09:00:00.000Z' },
    ]);
    expect(state.gistReports.get('da-seed-02-bageren')).toEqual({
      understood: true,
      unaidedPct: 75,
      createdAt: '2026-12-10T09:01:00.000Z',
    });
  });
});

describe('collections of saved sentences (11.1)', () => {
  test('projects sentence_saved additions, deduplication and removals', () => {
    const state = project([
      {
        ...at('2026-12-10T09:00:00.000Z'),
        kind: 'sentence_saved',
        payload: { collection: 'Calle', contentId: 'c1', sentenceId: 's1', saved: true },
      },
      {
        ...at('2026-12-10T09:01:00.000Z'),
        kind: 'sentence_saved',
        payload: { collection: 'Calle', contentId: 'c1', sentenceId: 's1', saved: true },
      },
      {
        ...at('2026-12-10T09:02:00.000Z'),
        kind: 'sentence_saved',
        payload: { collection: 'Calle', contentId: 'c1', sentenceId: 's2', saved: true },
      },
      {
        ...at('2026-12-10T09:03:00.000Z'),
        kind: 'sentence_saved',
        payload: { collection: 'Calle', contentId: 'c1', sentenceId: 's1', saved: false },
      },
    ]);
    expect(state.collections.get('Calle')).toEqual([{ contentId: 'c1', sentenceId: 's2' }]);
  });
});

describe('outings and field log follow-up (12.1)', () => {
  test('projects field_log and proposes practicing what was missing in Hoy', async () => {
    const { recommendTodayAction } = await import('../src/index.ts');
    const packWithSituations = {
      id: 'da-DK',
      nodes: [],
      edges: [],
      seedContents: [],
      course: [],
      situations: [{ id: 'bakery', titleEs: 'Panadería', phrases: [{ text: 'Hej', translationEs: 'Hola' }] }],
    } as unknown as LanguagePack;
    const events: LearningEvent[] = [
      {
        ...at('2026-12-09T17:00:00.000Z'),
        kind: 'field_log',
        payload: { situationId: 'bakery', heard: 'precio', missing: 'pedir que lo corten', outcome: 'partial' },
      },
    ];
    const state = project(events);
    expect(state.fieldLogs).toHaveLength(1);
    expect(state.fieldLogs[0]!.missing).toBe('pedir que lo corten');

    const plan = recommendTodayAction({
      pack: packWithSituations,
      projection: state,
      events,
      now: NOW,
      availableMinutes: 15,
      context: 'listen',
      dueCount: 0,
      sessionMinutes: 15,
    });
    expect(plan.primary.kind).toBe('field_followup');
    expect(plan.primary.reasonEs).toContain('pedir que lo corten');
    expect(plan.primary.to).toBe('/outing');
  });
});

describe('exam tasks and evidence folder (13.1)', () => {
  test('projects exam_task_attempt newest first with rubric scores', () => {
    const state = project([
      {
        ...at('2026-12-08T10:00:00.000Z'),
        kind: 'exam_task_attempt',
        payload: { taskId: 'da-exam-pd1-form', responseText: 'Jeg hedder Ana.', rubric: { info: 1, v2: 2, spelling: 2 } },
      },
      {
        ...at('2026-12-10T10:00:00.000Z'),
        kind: 'exam_task_attempt',
        payload: { taskId: 'da-exam-pd1-notice', responseText: 'Lukket lørdag.', rubric: { when_closed: 2 } },
      },
    ]);
    expect(state.examAttempts).toHaveLength(2);
    expect(state.examAttempts[0]!.taskId).toBe('da-exam-pd1-notice');
    expect(state.examAttempts[1]!.rubric).toEqual({ info: 1, v2: 2, spelling: 2 });
  });

  test('projects tutor_observation newest first (13.2)', () => {
    const state = project([
      {
        ...at('2026-12-09T10:00:00.000Z'),
        kind: 'tutor_observation',
        payload: { taskId: 'da-exam-pd1-form', noteEs: 'Cuida V2.', from: 'Mette' },
      },
    ]);
    expect(state.tutorObservations).toHaveLength(1);
    expect(state.tutorObservations[0]).toMatchObject({
      taskId: 'da-exam-pd1-form',
      noteEs: 'Cuida V2.',
      from: 'Mette',
    });
  });
});
