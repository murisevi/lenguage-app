import type { LanguagePack } from '../contracts/language-pack.ts';
import type { CourseModule, CourseUnit, LearnerProjection } from '../domain/types.ts';

export interface CourseUnitEntry {
  module: CourseModule;
  unit: CourseUnit;
  index: number;
  prevUnit?: CourseUnit;
  nextUnit?: CourseUnit;
}

export interface ModuleProgress {
  moduleId: string;
  completed: number;
  total: number;
  isComplete: boolean;
}

export interface CourseProgressSummary {
  completed: number;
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
  projection: Pick<LearnerProjection, 'completedUnitIds'>
): CourseProgressSummary {
  const entries = getCourseUnits(pack);
  const byModule = new Map<string, ModuleProgress>();
  let completed = 0;

  for (const { module: mod, unit } of entries) {
    const isDone = projection.completedUnitIds.has(unit.id);
    if (isDone) completed += 1;
    const prev = byModule.get(mod.id) ?? {
      moduleId: mod.id,
      completed: 0,
      total: 0,
      isComplete: false,
    };
    prev.total += 1;
    if (isDone) prev.completed += 1;
    prev.isComplete = prev.completed >= prev.total;
    byModule.set(mod.id, prev);
  }

  const total = entries.length;
  const percent = total > 0 ? Math.round((completed / total) * 100) : 0;
  const nextRecommended = entries.find((entry) => !projection.completedUnitIds.has(entry.unit.id));

  return {
    completed,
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
