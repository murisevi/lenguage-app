import type { LanguagePack } from '../contracts/language-pack.ts';
import type { EventId, LearnerProjection, ProductionSubmissionView, WritingIssueKind } from '../domain/types.ts';
import { toLocalDayKey } from '../srs/engine.ts';

/** Issue kinds worth a new sentence a few days later: they are rules, not one-off words. */
export const FOLLOW_UP_KINDS: readonly WritingIssueKind[] = ['word_order', 'gender', 'inflection'];
/** Days between a correction and the new sentence that practises it again. */
export const FOLLOW_UP_DELAY_DAYS = 3;

const KIND_LABEL_ES: Record<WritingIssueKind, string> = {
  word_order: 'el orden de las palabras',
  gender: 'el género (en/et)',
  inflection: 'las terminaciones',
  spelling: 'la ortografía',
  vocabulary: 'el vocabulario',
  naturalness: 'la naturalidad',
  other: 'un detalle',
};

const FALLBACK_PROMPT_ES: Record<WritingIssueKind, string> = {
  word_order: 'Escribe una frase que empiece por un momento («I dag», «I morgen»…) y siga con el verbo.',
  gender: 'Escribe una frase con dos cosas que tengas cerca, cada una con su artículo.',
  inflection: 'Escribe una frase sobre algo que haces cada día, con el verbo en presente.',
  spelling: 'Escribe una frase nueva con las palabras que se corrigieron.',
  vocabulary: 'Escribe una frase nueva usando la palabra que se corrigió.',
  naturalness: 'Escribe una frase nueva sobre el mismo tema, como la diría alguien de allí.',
  other: 'Escribe una frase nueva sobre el mismo tema.',
};

export function writingIssueLabelEs(kind: WritingIssueKind): string {
  return KIND_LABEL_ES[kind];
}

export interface WritingFollowUp {
  /** Submission whose correction this follow-up practises. */
  submissionId: EventId;
  focusKind: WritingIssueKind;
  promptEs: string;
  /** What the learner wrote and how it was corrected, to remind the rule (not to copy it). */
  originalText: string;
  correctedText: string;
  dueOn: string;
  status: 'due' | 'scheduled' | 'done';
  /** Set once the new sentence has been corrected: true when the same kind of issue came back. */
  recurred?: boolean;
  /** The submission that answered this follow-up. */
  answerId?: EventId;
}

function addDays(dayKey: string, days: number): string {
  return new Date(Date.parse(`${dayKey}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

function hashString(value: string): number {
  let hash = 0;
  for (let i = 0; i < value.length; i += 1) hash = (hash * 31 + value.charCodeAt(i)) | 0;
  return Math.abs(hash);
}

/** First rule issue of a corrected submission, in order of importance. */
export function focusKindOf(submission: ProductionSubmissionView): WritingIssueKind | undefined {
  const kinds = new Set(submission.feedback?.issues.map((issue) => issue.kind) ?? []);
  return FOLLOW_UP_KINDS.find((kind) => kinds.has(kind));
}

/**
 * Deferred writing practice: a correction of word order, gender or endings becomes a new
 * sentence on another topic three days later, and the next correction tells whether the
 * same issue came back. A follow-up that recurred schedules its own follow-up.
 */
export function getWritingFollowUps(
  projection: LearnerProjection,
  now: Date,
  options: { pack?: Pick<LanguagePack, 'transferPromptsEs'>; timeZoneOffsetMinutes?: number } = {}
): WritingFollowUp[] {
  const today = toLocalDayKey(now, options.timeZoneOffsetMinutes);
  const answers = new Map<EventId, ProductionSubmissionView>();
  for (const submission of projection.productionSubmissions) {
    if (!submission.followUpOf) continue;
    const previous = answers.get(submission.followUpOf);
    if (!previous || previous.createdAt < submission.createdAt) answers.set(submission.followUpOf, submission);
  }

  const followUps: WritingFollowUp[] = [];
  for (const submission of projection.productionSubmissions) {
    const focusKind = focusKindOf(submission);
    if (!focusKind || !submission.feedback) continue;
    const dueOn = addDays(toLocalDayKey(new Date(submission.createdAt), options.timeZoneOffsetMinutes), FOLLOW_UP_DELAY_DAYS);
    const prompts = options.pack?.transferPromptsEs?.[focusKind] ?? [];
    const promptEs = prompts.length > 0 ? prompts[hashString(submission.eventId) % prompts.length]! : FALLBACK_PROMPT_ES[focusKind];
    const answer = answers.get(submission.eventId);
    const recurred = answer?.feedback ? answer.feedback.issues.some((issue) => issue.kind === focusKind) : undefined;
    followUps.push({
      submissionId: submission.eventId,
      focusKind,
      promptEs,
      originalText: submission.responseText,
      correctedText: submission.feedback.correctedText,
      dueOn,
      status: answer ? 'done' : today >= dueOn ? 'due' : 'scheduled',
      ...(recurred === undefined ? {} : { recurred }),
      ...(answer ? { answerId: answer.eventId } : {}),
    });
  }
  return followUps.sort((a, b) => a.dueOn.localeCompare(b.dueOn));
}

/** Compares a rewrite with the correction, ignoring case, spacing and final punctuation. */
export function matchesCorrection(text: string, correctedText: string): boolean {
  const normalize = (value: string) =>
    value
      .normalize('NFC')
      .toLocaleLowerCase('da-DK')
      .replace(/[.!?¡¿,;:«»"“”]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  return normalize(text) === normalize(correctedText);
}
