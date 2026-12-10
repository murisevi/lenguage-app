import type { LearningEvent, Mission, MissionAttemptEvent, MissionPhase, MissionVariant } from '../domain/types.ts';
import { toLocalDayKey } from '../srs/engine.ts';

const MS_PER_DAY = 86_400_000;

export type MissionCheckPhase = Exclude<MissionPhase, 'practice'>;

export interface MissionPhaseResult {
  /** Questions answered in this phase (first answer of each). */
  attempts: number;
  /** Of those, right on the first answer without looking at the transcript. */
  firstTryCorrect: number;
}

export interface MissionState {
  /** Local day of the first baseline answer. */
  startedOn?: string;
  /** What the learner should do next. */
  phaseDue: MissionPhase | 'done';
  /** Day the next check opens, while practising before it. */
  nextCheckOn?: string;
  /** Variants for practice, least practised first. Never includes checked material. */
  practiceVariantIds: string[];
  /** Variants still unanswered in the current check phase. */
  pendingCheckVariantIds: string[];
  results: Record<MissionPhase, MissionPhaseResult>;
}

function addDays(dayKey: string, days: number): string {
  return new Date(Date.parse(`${dayKey}T00:00:00Z`) + days * MS_PER_DAY).toISOString().slice(0, 10);
}

/** Variants of the mission scheduled for checks (baseline, day 7, day 14). */
export function reservedVariantIds(mission: Mission): Set<string> {
  return new Set([...mission.schedule.baseline, ...mission.schedule.day7, ...mission.schedule.day14]);
}

export function missionVariant(mission: Mission, variantId: string): MissionVariant | undefined {
  return mission.variants.find((variant) => variant.id === variantId);
}

export function getMissionState(
  mission: Mission,
  events: readonly LearningEvent[],
  now: Date,
  timeZoneOffsetMinutes?: number
): MissionState {
  const attempts = events
    .filter((event): event is MissionAttemptEvent => event.kind === 'mission_attempt' && event.payload.missionId === mission.id)
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));

  const firstAnswers = new Map<string, MissionAttemptEvent>();
  const practiceCount = new Map<string, number>();
  for (const attempt of attempts) {
    const key = `${attempt.payload.phase}|${attempt.payload.variantId}|${attempt.payload.questionId}`;
    if (!firstAnswers.has(key)) firstAnswers.set(key, attempt);
    if (attempt.payload.phase === 'practice') {
      practiceCount.set(attempt.payload.variantId, (practiceCount.get(attempt.payload.variantId) ?? 0) + 1);
    }
  }

  const results: Record<MissionPhase, MissionPhaseResult> = {
    baseline: { attempts: 0, firstTryCorrect: 0 },
    practice: { attempts: 0, firstTryCorrect: 0 },
    day7: { attempts: 0, firstTryCorrect: 0 },
    day14: { attempts: 0, firstTryCorrect: 0 },
  };
  for (const answer of firstAnswers.values()) {
    const result = results[answer.payload.phase];
    result.attempts += 1;
    if (answer.payload.correct && !answer.payload.usedTranscript) result.firstTryCorrect += 1;
  }

  const variantDone = (phase: MissionPhase, variantId: string) => {
    const variant = missionVariant(mission, variantId);
    return Boolean(variant?.questions.every((q) => firstAnswers.has(`${phase}|${variantId}|${q.id}`)));
  };
  const pendingIn = (phase: MissionCheckPhase) => mission.schedule[phase].filter((id) => !variantDone(phase, id));

  const reserved = reservedVariantIds(mission);
  const practiceVariantIds = mission.schedule.practice
    .filter((id) => !reserved.has(id))
    .sort((a, b) => (practiceCount.get(a) ?? 0) - (practiceCount.get(b) ?? 0));

  const firstBaseline = attempts.find((attempt) => attempt.payload.phase === 'baseline');
  const startedOn = firstBaseline ? toLocalDayKey(Date.parse(firstBaseline.createdAt), timeZoneOffsetMinutes) : undefined;
  const today = toLocalDayKey(now, timeZoneOffsetMinutes);

  let phaseDue: MissionState['phaseDue'];
  let nextCheckOn: string | undefined;
  let pendingCheckVariantIds: string[] = [];
  if (!startedOn || pendingIn('baseline').length > 0) {
    phaseDue = 'baseline';
    pendingCheckVariantIds = pendingIn('baseline');
  } else if (pendingIn('day7').length > 0) {
    nextCheckOn = addDays(startedOn, 7);
    phaseDue = today >= nextCheckOn ? 'day7' : 'practice';
    if (phaseDue === 'day7') pendingCheckVariantIds = pendingIn('day7');
  } else if (pendingIn('day14').length > 0) {
    nextCheckOn = addDays(startedOn, 14);
    phaseDue = today >= nextCheckOn ? 'day14' : 'practice';
    if (phaseDue === 'day14') pendingCheckVariantIds = pendingIn('day14');
  } else {
    phaseDue = 'done';
  }

  return { startedOn, phaseDue, nextCheckOn, practiceVariantIds, pendingCheckVariantIds, results };
}
