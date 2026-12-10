import type { ActivitySource, DayActivity, LearnerProjection } from '../domain/types.ts';

const MS_PER_DAY = 86_400_000;

export type WeeklyGoalUnit = 'days' | 'minutes';

export interface WeeklyGoal {
  unit: WeeklyGoalUnit;
  target: number;
}

export const DEFAULT_WEEKLY_GOAL: WeeklyGoal = { unit: 'days', target: 5 };

/** A day counts towards a goal in days with this many minutes, or with any completed session. */
export const ACTIVE_DAY_MINUTES = 5;

export interface WeeklyGoalProgress {
  unit: WeeklyGoalUnit;
  /** Target for this week, halved in a light week. */
  target: number;
  activeDays: number;
  minutes: number;
  /** Minutes of the week by where they came from. */
  bySource: Record<ActivitySource, number>;
  standardSessions: number;
  rescueSessions: number;
  met: boolean;
  /** The first week back after a break gets half the usual target. */
  lightWeek: boolean;
  /** Local day keys of the week, Monday first. */
  dayKeys: string[];
}

function dayKeyToNum(dayKey: string): number {
  return Math.floor(Date.parse(`${dayKey}T00:00:00Z`) / MS_PER_DAY);
}

function dayNumToKey(dayNum: number): string {
  return new Date(dayNum * MS_PER_DAY).toISOString().slice(0, 10);
}

/** Local day keys from Monday to Sunday of the week that contains `todayKey`. */
export function weekDayKeys(todayKey: string): string[] {
  const today = dayKeyToNum(todayKey);
  // 1970-01-01 was a Thursday: day 0 → weekday index 3 when Monday is 0.
  const mondayOffset = (((today + 3) % 7) + 7) % 7;
  const monday = today - mondayOffset;
  return Array.from({ length: 7 }, (_, i) => dayNumToKey(monday + i));
}

export function isActiveDay(day: DayActivity | undefined): boolean {
  if (!day) return false;
  return day.minutes >= ACTIVE_DAY_MINUTES || day.sessionsCompleted > 0;
}

/**
 * A light week follows a break: none of the 4 days before this Monday was active, while some earlier
 * day was. Coming back should not start with a goal that already feels lost.
 */
export function isLightWeek(projection: Pick<LearnerProjection, 'activityByDay' | 'todayKey'>): boolean {
  const monday = dayKeyToNum(weekDayKeys(projection.todayKey)[0]!);
  for (let d = monday - 4; d < monday; d++) {
    if (isActiveDay(projection.activityByDay.get(dayNumToKey(d)))) return false;
  }
  for (const [key, day] of projection.activityByDay) {
    if (dayKeyToNum(key) < monday - 4 && isActiveDay(day)) return true;
  }
  return false;
}

export function getWeeklyGoalProgress(
  projection: Pick<LearnerProjection, 'activityByDay' | 'todayKey'>,
  goal: WeeklyGoal = DEFAULT_WEEKLY_GOAL
): WeeklyGoalProgress {
  const dayKeys = weekDayKeys(projection.todayKey);
  const bySource: Record<ActivitySource, number> = { course: 0, review: 0, practice: 0, writing: 0, external: 0 };
  let activeDays = 0;
  let minutes = 0;
  let standardSessions = 0;
  let rescueSessions = 0;
  for (const key of dayKeys) {
    const day = projection.activityByDay.get(key);
    if (!day) continue;
    if (isActiveDay(day)) activeDays += 1;
    minutes += day.minutes;
    standardSessions += day.standardSessionsCompleted;
    rescueSessions += day.rescueSessionsCompleted ?? 0;
    for (const source of Object.keys(bySource) as ActivitySource[]) {
      bySource[source] += day.bySource?.[source] ?? 0;
    }
  }
  const lightWeek = isLightWeek(projection);
  const target = lightWeek ? Math.max(1, Math.ceil(goal.target / 2)) : goal.target;
  const round1 = (value: number) => Math.round(value * 10) / 10;
  for (const source of Object.keys(bySource) as ActivitySource[]) bySource[source] = round1(bySource[source]);
  minutes = round1(minutes);
  return {
    unit: goal.unit,
    target,
    activeDays,
    minutes,
    bySource,
    standardSessions,
    rescueSessions,
    met: goal.unit === 'days' ? activeDays >= target : minutes >= target,
    lightWeek,
    dayKeys,
  };
}
