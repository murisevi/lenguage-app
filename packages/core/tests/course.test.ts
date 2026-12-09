import { describe, expect, test } from 'bun:test';
import {
  findCourseUnit,
  findCourseUnitByDialogueId,
  getCourseProgress,
  getCourseUnits,
  getNextRecommendedUnit,
  LearningEventSchema,
  projectLearnerState,
  type LanguagePack,
  type LearningEvent,
} from '../src/index.ts';

function makeMockPackWithCourse(): LanguagePack {
  return {
    id: 'da-DK',
    name: 'Danés',
    nativeName: 'Dansk',
    bcp47SpeechTag: 'da-DK',
    specialChars: ['æ', 'ø', 'å'],
    speechConfig: { defaultSpeeds: [0.8, 1.0], supportsDualRegister: false },
    theme: {
      name: 'Test',
      background: '#fff',
      surface: '#fff',
      ink: '#000',
      muted: '#555',
      border: '#ddd',
      accentWarm: '#ff0',
      strandColors: { input: '#00f', study: '#0f0', output: '#f00', fluency: '#fa0' },
    },
    nodes: [],
    edges: [],
    grammarNotes: [],
    contrasts: [],
    seedContents: [],
    milestones: [],
    course: [
      {
        id: 'm0',
        order: 0,
        code: 'M0',
        titleEs: 'Bases',
        subtitleEs: 'Sonidos',
        cefrBand: 'A0',
        recommendedFirst: true,
        units: [
          {
            id: 'u0-2',
            moduleId: 'm0',
            order: 2,
            code: '0.2',
            titleEs: 'Letras mudas',
            subtitleEs: 'Reglas',
            objectiveEs: 'Leer bien',
            cefrBand: 'A0',
            kind: 'foundations',
            estimatedMinutes: 6,
            keyNodeIds: [],
            theoryCards: [],
            practiceItems: [],
          },
          {
            id: 'u0-1',
            moduleId: 'm0',
            order: 1,
            code: '0.1',
            titleEs: 'Vocales',
            subtitleEs: 'æ ø å',
            objectiveEs: 'Oír vocales',
            cefrBand: 'A0',
            kind: 'foundations',
            estimatedMinutes: 5,
            keyNodeIds: [],
            theoryCards: [],
            practiceItems: [],
          },
        ],
      },
      {
        id: 'm1',
        order: 1,
        code: 'M1',
        titleEs: 'Primer contacto',
        subtitleEs: 'Presentarse',
        cefrBand: 'A0',
        units: [
          {
            id: 'u1-1',
            moduleId: 'm1',
            order: 1,
            code: '1.1',
            titleEs: 'Presentarte',
            subtitleEs: 'Presente -r',
            objectiveEs: 'Decir tu nombre',
            cefrBand: 'A0',
            kind: 'lesson',
            estimatedMinutes: 12,
            keyNodeIds: [],
            theoryCards: [],
            practiceItems: [],
            dialogueContentId: 'dlg-1',
          },
          {
            id: 'u1-2',
            moduleId: 'm1',
            order: 2,
            code: '1.2',
            titleEs: 'Preguntar y negar',
            subtitleEs: 'ikke',
            objectiveEs: 'Hacer preguntas',
            cefrBand: 'A0',
            kind: 'lesson',
            estimatedMinutes: 12,
            keyNodeIds: [],
            theoryCards: [],
            practiceItems: [],
            dialogueContentId: 'dlg-2',
          },
        ],
      },
    ],
    normalizeAnswer: (s) => s.trim().toLowerCase(),
    checkTypedAnswer: (a, b) => ({
      isExact: a === b,
      isAccepted: a.toLowerCase() === b.toLowerCase(),
      usedFallbackDigraph: false,
      distance: a === b ? 0 : 1,
    }),
    explainOrthography: () => [],
    tokenizeSentence: () => [],
    tokenizeImportedText: () => ({
      id: 'imp',
      languageId: 'da-DK',
      sourceType: 'imported_article',
      title: 'imp',
      subtitleEs: '',
      levelBand: 'A1',
      estimatedMinutes: 1,
      sentences: [],
    }),
  };
}

function makeUnitCompletedEvent(
  eventId: string,
  unitId: string,
  outcome: 'completed' | 'skipped',
  durationMs: number,
  createdAt = '2026-12-08T10:00:00.000Z'
): LearningEvent {
  return {
    eventId,
    userId: 'u1',
    languageId: 'da-DK',
    deviceId: 'dev-1',
    createdAt,
    kind: 'course_unit_completed',
    payload: {
      unitId,
      outcome,
      durationMs,
      practiceScore: outcome === 'completed' ? 0.8 : undefined,
    },
  };
}

describe('core · guided course projection & curriculum helpers', () => {
  test('validates course_unit_completed via LearningEventSchema and projects state accurately', () => {
    const completedEv = makeUnitCompletedEvent('ev-course-0001', 'u0-1', 'completed', 360_000);
    const skippedEv = makeUnitCompletedEvent('ev-course-0002', 'u0-2', 'skipped', 0, '2026-12-08T10:10:00.000Z');

    expect(LearningEventSchema.safeParse(completedEv).success).toBe(true);
    expect(LearningEventSchema.safeParse(skippedEv).success).toBe(true);

    const proj = projectLearnerState([completedEv, skippedEv], undefined, new Date('2026-12-08T12:00:00.000Z'));
    expect(proj.completedUnitIds.has('u0-1')).toBe(true);
    expect(proj.completedUnitIds.has('u0-2')).toBe(true);
    expect(proj.unitLastCompletedAt.get('u0-1')).toBe('2026-12-08T10:00:00.000Z');
    // Only completed unit credits study minutes (6 min), skipped credits 0
    expect(proj.weeklyMinutesByStrand.study).toBeCloseTo(6, 1);
  });

  test('orders units cleanly, preserves neighbor links, and advances nextRecommended even out of order', () => {
    const pack = makeMockPackWithCourse();
    const allUnits = getCourseUnits(pack);
    expect(allUnits.map((e) => e.unit.id)).toEqual(['u0-1', 'u0-2', 'u1-1', 'u1-2']);
    expect(allUnits[0]!.prevUnit).toBeUndefined();
    expect(allUnits[0]!.nextUnit?.id).toBe('u0-2');

    const emptyProj = projectLearnerState([], undefined, new Date('2026-12-08T12:00:00.000Z'));
    expect(getNextRecommendedUnit(pack, emptyProj)?.unit.id).toBe('u0-1');

    // Completing u1-1 out of order keeps u0-1 as nextRecommended
    const outOfOrderProj = projectLearnerState(
      [makeUnitCompletedEvent('ev-course-0003', 'u1-1', 'completed', 600_000)],
      undefined,
      new Date('2026-12-08T12:00:00.000Z')
    );
    const progress = getCourseProgress(pack, outOfOrderProj);
    expect(progress.completed).toBe(1);
    expect(progress.total).toBe(4);
    expect(progress.percent).toBe(25);
    expect(progress.nextRecommended?.unit.id).toBe('u0-1');
    expect(progress.byModule.get('m1')?.completed).toBe(1);

    // Completing M0 moves nextRecommended past already-completed u1-1 straight to u1-2
    const mod0DoneProj = projectLearnerState(
      [
        makeUnitCompletedEvent('ev-course-0003', 'u1-1', 'completed', 600_000),
        makeUnitCompletedEvent('ev-course-0004', 'u0-1', 'completed', 300_000),
        makeUnitCompletedEvent('ev-course-0005', 'u0-2', 'completed', 300_000),
      ],
      undefined,
      new Date('2026-12-08T12:00:00.000Z')
    );
    expect(getNextRecommendedUnit(pack, mod0DoneProj)?.unit.id).toBe('u1-2');

    expect(findCourseUnit(pack, 'u1-2')?.module.id).toBe('m1');
    expect(findCourseUnitByDialogueId(pack, 'dlg-2')?.unit.id).toBe('u1-2');
  });
});
