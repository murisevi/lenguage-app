import {
  getWritingFollowUps,
  writingIssueLabelEs,
  type LanguagePack,
  type LearnerProjection,
  type TodayExtraAction,
} from '@lenguage/core';

/** Minutes a deferred writing sentence usually takes. */
const WRITING_FOLLOW_UP_MINUTES = 3;

/** Extra candidates for Hoy coming from features outside the core planner. */
export function buildTodayExtras(
  pack: LanguagePack,
  projection: LearnerProjection,
  now: Date,
  timeZoneOffsetMinutes?: number
): TodayExtraAction[] {
  const extras: TodayExtraAction[] = [];
  const due = getWritingFollowUps(projection, now, { pack, timeZoneOffsetMinutes }).filter((entry) => entry.status === 'due');
  const first = due[0];
  if (first) {
    extras.push({
      kind: 'writing_followup',
      titleEs: 'Una frase nueva para fijar una corrección',
      reasonEs: `Hace unos días se corrigió ${writingIssueLabelEs(first.focusKind)}; usarlo otra vez en otra frase ayuda a que se quede.`,
      minutes: WRITING_FOLLOW_UP_MINUTES,
      to: '/write',
      search: { followUp: first.submissionId },
      priority: 50,
    });
  }
  return extras;
}
