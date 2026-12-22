import type { LearningEvent } from '@lenguage/core';

/** Sentences the learner wrote (or a correction that quotes them), wherever an event carries them. */
export function hasLearnerText(event: LearningEvent): boolean {
  switch (event.kind) {
    case 'production_submission':
    case 'production_feedback':
    case 'production_rewrite':
      return true;
    case 'unit_progress_saved':
      return Boolean(event.payload.draft);
    case 'field_log':
      return Boolean(event.payload.heard || event.payload.missing);
    case 'exam_task_attempt':
      return Boolean(event.payload.responseText);
    case 'content_issue_reported':
      return Boolean(event.payload.note);
    default:
      return false;
  }
}

/**
 * What may leave the device of an event written in «Solo local»: the event without the learner's text,
 * or `null` when nothing is left without it.
 */
export function withoutLearnerText(event: LearningEvent): LearningEvent | null {
  switch (event.kind) {
    case 'production_submission':
    case 'production_feedback':
    case 'production_rewrite':
      return null;
    case 'unit_progress_saved':
      return { ...event, payload: { ...event.payload, draft: undefined } };
    case 'field_log':
      return { ...event, payload: { ...event.payload, heard: undefined, missing: undefined } };
    case 'exam_task_attempt':
      return { ...event, payload: { ...event.payload, responseText: undefined } };
    case 'content_issue_reported':
      return { ...event, payload: { ...event.payload, note: undefined } };
    default:
      return event;
  }
}
