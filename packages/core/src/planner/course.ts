import type { LanguagePack } from '../contracts/language-pack.ts';
import type { CourseModule, CourseUnit, GuidedPracticeItem, LearnerProjection } from '../domain/types.ts';

export interface CourseUnitEntry {
  module: CourseModule;
  unit: CourseUnit;
  index: number;
  prevUnit?: CourseUnit;
  nextUnit?: CourseUnit;
}

export interface ModuleProgress {
  moduleId: string;
  /** Units moved past, done or skipped. */
  completed: number;
  /** Of `completed`, units skipped without doing them or passing their check. */
  skipped: number;
  /** Of `completed`, units passed with a high practice score or their check. */
  demonstrated: number;
  total: number;
  isComplete: boolean;
}

export interface CourseProgressSummary {
  completed: number;
  skipped: number;
  demonstrated: number;
  total: number;
  percent: number;
  nextRecommended?: CourseUnitEntry;
  byModule: Map<string, ModuleProgress>;
}

/** Returns all course units in curriculum order with parent module and neighbor links. */
export function getCourseUnits(pack: LanguagePack): CourseUnitEntry[] {
  const modules = [...(pack.course ?? [])].sort((a, b) => a.order - b.order);
  const flat: { module: CourseModule; unit: CourseUnit }[] = [];
  for (const mod of modules) {
    const units = [...mod.units].sort((a, b) => a.order - b.order);
    for (const unit of units) {
      flat.push({ module: mod, unit });
    }
  }
  return flat.map((entry, index) => ({
    module: entry.module,
    unit: entry.unit,
    index,
    prevUnit: index > 0 ? flat[index - 1]!.unit : undefined,
    nextUnit: index + 1 < flat.length ? flat[index + 1]!.unit : undefined,
  }));
}

export function findCourseUnit(pack: LanguagePack, unitId: string): CourseUnitEntry | undefined {
  return getCourseUnits(pack).find((entry) => entry.unit.id === unitId);
}

/** Returns the first unit in curriculum order not yet completed by the learner. */
export function getNextRecommendedUnit(
  pack: LanguagePack,
  projection: Pick<LearnerProjection, 'completedUnitIds'>
): CourseUnitEntry | undefined {
  const entries = getCourseUnits(pack);
  return entries.find((entry) => !projection.completedUnitIds.has(entry.unit.id));
}

export function getCourseProgress(
  pack: LanguagePack,
  projection: Pick<LearnerProjection, 'completedUnitIds'> & Partial<Pick<LearnerProjection, 'unitOutcomes'>>
): CourseProgressSummary {
  const entries = getCourseUnits(pack);
  const byModule = new Map<string, ModuleProgress>();
  let completed = 0;
  let skipped = 0;
  let demonstrated = 0;

  for (const { module: mod, unit } of entries) {
    const isDone = projection.completedUnitIds.has(unit.id);
    const status = projection.unitOutcomes?.get(unit.id);
    if (isDone) completed += 1;
    const prev = byModule.get(mod.id) ?? {
      moduleId: mod.id,
      completed: 0,
      skipped: 0,
      demonstrated: 0,
      total: 0,
      isComplete: false,
    };
    prev.total += 1;
    if (isDone) prev.completed += 1;
    if (isDone && status === 'skipped') {
      prev.skipped += 1;
      skipped += 1;
    }
    if (isDone && status === 'demonstrated') {
      prev.demonstrated += 1;
      demonstrated += 1;
    }
    prev.isComplete = prev.completed >= prev.total;
    byModule.set(mod.id, prev);
  }

  const total = entries.length;
  const percent = total > 0 ? Math.round((completed / total) * 100) : 0;
  const nextRecommended = entries.find((entry) => !projection.completedUnitIds.has(entry.unit.id));

  return {
    completed,
    skipped,
    demonstrated,
    total,
    percent,
    nextRecommended,
    byModule,
  };
}

export function findCourseUnitByDialogueId(
  pack: LanguagePack,
  contentId: string
): CourseUnitEntry | undefined {
  return getCourseUnits(pack).find((entry) => entry.unit.dialogueContentId === contentId);
}

export type ChoicePracticeItem = Extract<GuidedPracticeItem, { kind: 'listen_choose' | 'fill_choice' }>;

/**
 * Items for the «I already know this» check of a unit: up to `count` choice items, taken from the end
 * of the unit (where its exercises are hardest) and alternating kinds when possible.
 */
export function pickUnitCheckItems(unit: CourseUnit, count = 3): ChoicePracticeItem[] {
  const choice = unit.practiceItems.filter(
    (item): item is ChoicePracticeItem => item.kind === 'listen_choose' || item.kind === 'fill_choice'
  );
  const listen = choice.filter((item) => item.kind === 'listen_choose').reverse();
  const fill = choice.filter((item) => item.kind === 'fill_choice').reverse();
  const picked: ChoicePracticeItem[] = [];
  while (picked.length < count && (listen.length > 0 || fill.length > 0)) {
    const fromListen = picked.length % 2 === 0 ? listen.shift() ?? fill.shift() : fill.shift() ?? listen.shift();
    if (fromListen) picked.push(fromListen);
  }
  // Keep curriculum order so the check reads like the unit.
  return picked.sort((a, b) => choice.indexOf(a) - choice.indexOf(b));
}
