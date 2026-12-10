import type { LanguagePack } from '../contracts/language-pack.ts';
import type { LearnerProjection, LearningEvent } from '../domain/types.ts';
import { toLocalDayKey } from '../srs/engine.ts';
import { findCourseUnit, getCourseProgress } from './course.ts';
import { getMissionState } from './missions.ts';

/** What the learner can do right now, chosen on Hoy for this device. */
export type StudyContext = 'listen' | 'speak' | 'text_only';

export type TodayActionKind =
  | 'resume_unit'
  | 'review'
  | 'mission_check'
  | 'mission'
  | 'next_unit'
  | 'session'
  | 'rescue'
  | 'writing_followup'
  | 'field_followup';

export interface TodayAction {
  kind: TodayActionKind;
  titleEs: string;
  /** Why this, today: one short sentence. */
  reasonEs: string;
  minutes: number;
  /** Route of the app, with its params or search when needed. */
  to: string;
  params?: Record<string, string>;
  search?: Record<string, string>;
}

export interface TodayPlan {
  primary: TodayAction;
  secondary: TodayAction[];
  /** One time budget for course, review and the rest of the day. */
  budget: { course: number; review: number; other: number; total: number };
}

/** Extra candidates from features that live outside the core planner (writing follow-ups, outings…). */
export interface TodayExtraAction extends TodayAction {
  /** Higher goes first among the extras; extras go after a resumable unit and a review backlog. */
  priority: number;
}

export interface TodayInput {
  pack: LanguagePack;
  projection: LearnerProjection;
  events: readonly LearningEvent[];
  now: Date;
  /** Minutes available today (the daily goal or what the learner says they have now). */
  availableMinutes: number;
  context: StudyContext;
  dueCount: number;
  /** Planned minutes of the standard daily session. */
  sessionMinutes: number;
  extras?: TodayExtraAction[];
  timeZoneOffsetMinutes?: number;
}

/** Due cards from which review goes before anything else. */
export const REVIEW_BACKLOG_FIRST = 30;
/** Seconds a review card takes on average, for the time budget. */
export const SECONDS_PER_REVIEW = 15;

const STEP_LABEL: Record<string, string> = {
  theory: 'Entender',
  vocab: 'Palabras',
  practice: 'Practicar',
  dialogue: 'Diálogo',
  production: 'Tu turno',
};

function relativeDay(dayKey: string, todayKey: string): string {
  const days = Math.round((Date.parse(`${todayKey}T00:00:00Z`) - Date.parse(`${dayKey}T00:00:00Z`)) / 86_400_000);
  if (days <= 0) return 'hoy';
  if (days === 1) return 'ayer';
  return `hace ${days} días`;
}

export function reviewMinutes(dueCount: number): number {
  return dueCount > 0 ? Math.max(1, Math.round((dueCount * SECONDS_PER_REVIEW) / 60)) : 0;
}

export function recommendTodayAction(input: TodayInput): TodayPlan {
  const { pack, projection, events, now, context, dueCount } = input;
  const available = Math.max(1, Math.round(input.availableMinutes));
  const todayKey = toLocalDayKey(now, input.timeZoneOffsetMinutes);
  const candidates: TodayAction[] = [];

  // 1. A unit left halfway in the last week, on this or another device.
  const resumable = [...projection.unitProgress.values()]
    .filter((progress) => !projection.completedUnitIds.has(progress.unitId) && findCourseUnit(pack, progress.unitId))
    .filter((progress) => now.getTime() - Date.parse(progress.updatedAt) <= 7 * 86_400_000)
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))[0];
  let resume: TodayAction | undefined;
  if (resumable) {
    const { unit } = findCourseUnit(pack, resumable.unitId)!;
    const left = Math.max(2, Math.round(unit.estimatedMinutes - resumable.activeMs / 60_000));
    const when = relativeDay(toLocalDayKey(Date.parse(resumable.updatedAt), input.timeZoneOffsetMinutes), todayKey);
    resume = {
      kind: 'resume_unit',
      titleEs: `Retoma «${unit.titleEs}»`,
      reasonEs: `Lo dejaste ${when} en «${STEP_LABEL[resumable.stepId] ?? resumable.stepId}»${resumable.draft ? ', con un borrador a medias' : ''}.`,
      minutes: Math.min(left, available),
      to: '/course/$unitId',
      params: { unitId: unit.id },
    };
  }

  const review: TodayAction | undefined =
    dueCount > 0
      ? {
          kind: 'review',
          titleEs: `Repasa ${dueCount} ${dueCount === 1 ? 'tarjeta' : 'tarjetas'}`,
          reasonEs:
            dueCount >= REVIEW_BACKLOG_FIRST
              ? 'Se están acumulando: repasarlas hoy evita que mañana sean más.'
              : 'Tocan hoy para no olvidarlas.',
          minutes: Math.min(reviewMinutes(dueCount), available),
          to: '/review/pending',
        }
      : undefined;

  // 2. Mission checks open on a given day and use unseen material: do them when due.
  const missionActions: TodayAction[] = [];
  if (context !== 'text_only') {
    for (const mission of pack.missions ?? []) {
      const state = getMissionState(mission, events, now, input.timeZoneOffsetMinutes);
      if (state.phaseDue === 'day7' || state.phaseDue === 'day14') {
        missionActions.push({
          kind: 'mission_check',
          titleEs: `Prueba del día ${state.phaseDue === 'day7' ? 7 : 14}: ${mission.titleEs.toLowerCase()}`,
          reasonEs: 'Hoy se abre la prueba con conversaciones y voces nuevas.',
          minutes: 4,
          to: '/mission/$missionId',
          params: { missionId: mission.id },
        });
      } else if (state.phaseDue === 'baseline' || state.phaseDue === 'practice') {
        missionActions.push({
          kind: 'mission',
          titleEs: `Misión: ${mission.titleEs.toLowerCase()}`,
          reasonEs:
            state.phaseDue === 'baseline'
              ? 'Mide hoy cuánto entiendes y vuelve a medirlo en una y dos semanas.'
              : 'Una conversación corta de práctica antes de la próxima prueba.',
          minutes: state.phaseDue === 'baseline' ? 4 : 2,
          to: '/mission/$missionId',
          params: { missionId: mission.id },
        });
      }
    }
  }

  const next = getCourseProgress(pack, projection).nextRecommended;
  const nextUnit: TodayAction | undefined = next
    ? {
        kind: 'next_unit',
        titleEs: `Unidad ${next.unit.code}: ${next.unit.titleEs}`,
        reasonEs: next.unit.objectiveEs,
        minutes: Math.min(next.unit.estimatedMinutes, available),
        to: '/course/$unitId',
        params: { unitId: next.unit.id },
      }
    : undefined;

  const session: TodayAction =
    available < 5
      ? {
          kind: 'rescue',
          titleEs: 'Rescate de 2 minutos',
          reasonEs: 'Con poco tiempo, lo más urgente mantiene el hábito.',
          minutes: 2,
          to: '/session',
          search: { mode: 'rescue_2min' },
        }
      : {
          kind: 'session',
          titleEs: 'Sesión del día',
          reasonEs: 'Repaso, escucha y producción en un solo recorrido.',
          minutes: Math.min(input.sessionMinutes, available),
          to: '/session',
          search: { mode: 'standard' },
        };

  const extras = [...(input.extras ?? [])].sort((a, b) => b.priority - a.priority);

  // Recent real-life outing where something was missing (not yet resolved since).
  const resolvedSituations = new Set<string>();
  let fieldFollowUp: TodayAction | undefined;
  for (const log of projection.fieldLogs) {
    if (now.getTime() - Date.parse(log.createdAt) > 7 * 86_400_000) break;
    if (log.outcome === 'resolved') {
      resolvedSituations.add(log.situationId);
      continue;
    }
    if (!resolvedSituations.has(log.situationId) && log.missing) {
      const sit = pack.situations?.find((s) => s.id === log.situationId);
      fieldFollowUp = {
        kind: 'field_followup',
        titleEs: `Prepara lo que te faltó en ${sit?.titleEs.toLowerCase() ?? 'tu última salida'}`,
        reasonEs: `Anotaste que te faltó: «${log.missing}».`,
        minutes: Math.min(4, available),
        to: '/outing',
        search: { situation: log.situationId },
      };
      break;
    }
  }

  const backlog = review && dueCount >= REVIEW_BACKLOG_FIRST ? review : undefined;
  const checks = missionActions.filter((action) => action.kind === 'mission_check');

  if (available < 5) {
    candidates.push(session);
    if (resume) candidates.push(resume);
    if (fieldFollowUp) candidates.push(fieldFollowUp);
    if (review) candidates.push(review);
  } else {
    if (backlog) candidates.push(backlog);
    if (resume) candidates.push(resume);
    candidates.push(...checks, ...extras);
    if (fieldFollowUp) candidates.push(fieldFollowUp);
    if (review && !backlog) candidates.push(review);
    if (nextUnit && !resume) candidates.push(nextUnit);
    candidates.push(...missionActions.filter((action) => action.kind === 'mission'));
    candidates.push(session);
  }

  const primary = candidates[0]!;
  const secondary = candidates.slice(1, 4);
  const courseAction = [primary, ...secondary].find((a) => a.kind === 'resume_unit' || a.kind === 'next_unit');
  const course = courseAction ? Math.min(courseAction.minutes, available) : 0;
  const reviewBudget = Math.min(reviewMinutes(dueCount), Math.max(0, available - course));
  return {
    primary,
    secondary,
    budget: { course, review: reviewBudget, other: Math.max(0, available - course - reviewBudget), total: available },
  };
}
