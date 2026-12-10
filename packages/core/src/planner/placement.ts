import type { LanguagePack } from '../contracts/language-pack.ts';
import { getCourseUnits, pickUnitCheckItems, type ChoicePracticeItem } from './course.ts';

export interface PlacementItem {
  moduleId: string;
  unitId: string;
  /** listening: answer from audio · reading: answer from a written sentence. */
  skill: 'listening' | 'reading';
  item: ChoicePracticeItem;
}

export interface PlacementModuleResult {
  moduleId: string;
  correct: number;
  total: number;
  /** `test_out` only for a run of fully passed modules from the start of the course. */
  suggest: 'test_out' | 'start_here' | 'later';
}

/**
 * A short optional check: one listening and one reading item from the last unit of each module
 * (where the module is hardest), so the learner can skip what they already know.
 */
export function buildPlacementCheck(pack: LanguagePack): PlacementItem[] {
  const modules = [...(pack.course ?? [])].sort((a, b) => a.order - b.order);
  const entries = getCourseUnits(pack);
  const items: PlacementItem[] = [];
  for (const mod of modules) {
    const units = entries.filter((entry) => entry.module.id === mod.id).map((entry) => entry.unit).reverse();
    const pool = units.flatMap((unit) => pickUnitCheckItems(unit, 4).map((item) => ({ unit, item })));
    const listening = pool.find(({ item }) => item.kind === 'listen_choose');
    const reading = pool.find(({ item }) => item.kind === 'fill_choice');
    for (const [found, skill] of [
      [listening, 'listening'],
      [reading, 'reading'],
    ] as const) {
      if (found) items.push({ moduleId: mod.id, unitId: found.unit.id, skill, item: found.item });
    }
  }
  return items;
}

export function placementResult(
  pack: LanguagePack,
  items: readonly PlacementItem[],
  answers: Readonly<Record<string, boolean>>
): PlacementModuleResult[] {
  const modules = [...(pack.course ?? [])].sort((a, b) => a.order - b.order);
  let stillPassing = true;
  let startPlaced = false;
  const results: PlacementModuleResult[] = [];
  for (const mod of modules) {
    const moduleItems = items.filter((entry) => entry.moduleId === mod.id);
    if (moduleItems.length === 0) continue;
    const correct = moduleItems.filter((entry) => answers[entry.item.id]).length;
    const passed = correct === moduleItems.length;
    let suggest: PlacementModuleResult['suggest'];
    if (stillPassing && passed) {
      suggest = 'test_out';
    } else if (!startPlaced) {
      suggest = 'start_here';
      startPlaced = true;
      stillPassing = false;
    } else {
      suggest = 'later';
    }
    results.push({ moduleId: mod.id, correct, total: moduleItems.length, suggest });
  }
  return results;
}
