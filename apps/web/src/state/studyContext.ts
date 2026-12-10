import type { StudyContext } from '@lenguage/core';

const CONTEXT_KEY = 'klang.studyContext';
const MINUTES_KEY = 'klang.availableMinutes';

/** What the learner can do right now on this device (headphones, speaking aloud, text only). */
export function readStudyContext(): StudyContext {
  try {
    const value = localStorage.getItem(CONTEXT_KEY);
    return value === 'speak' || value === 'text_only' ? value : 'listen';
  } catch {
    return 'listen';
  }
}

export function saveStudyContext(context: StudyContext): void {
  try {
    localStorage.setItem(CONTEXT_KEY, context);
  } catch {
    // Private mode: the choice lasts for this visit only.
  }
}

/** Minutes the learner said they have today; resets every day. */
export function readAvailableMinutes(todayKey: string): number | null {
  try {
    const raw = localStorage.getItem(MINUTES_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { day?: string; minutes?: number };
    return parsed.day === todayKey && typeof parsed.minutes === 'number' ? parsed.minutes : null;
  } catch {
    return null;
  }
}

export function saveAvailableMinutes(todayKey: string, minutes: number): void {
  try {
    localStorage.setItem(MINUTES_KEY, JSON.stringify({ day: todayKey, minutes }));
  } catch {
    // Ignore: falls back to the daily goal.
  }
}
