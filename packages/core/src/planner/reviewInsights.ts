import { fsrs, generatorParameters, Rating } from 'ts-fsrs';
import type { LanguagePack } from '../contracts/language-pack.ts';
import type { ContentItem, LearnerPreferences, LearnerProjection, NodeId, SrsCardState } from '../domain/types.ts';
import { getCardRetrievability, toFsrsCard, toLocalDayKey } from '../srs/engine.ts';
import { reviewableNodeFilter } from './session.ts';
import { reviewMinutes, SECONDS_PER_REVIEW } from './today.ts';

const MS_PER_DAY = 86_400_000;
/** Lapses from which a card is a «leech»: it keeps failing and needs another approach. */
export const LEECH_LAPSES = 4;

const percent = (value: number) => `${Math.round(value * 100)} %`;

function daysAgoEs(days: number): string {
  if (days < 1) return 'Hoy';
  if (days < 2) return 'Ayer';
  return `Hace ${Math.floor(days)} días`;
}

/** One line on why a card is shown now: time since the last review and estimated recall vs the goal. */
export function explainDue(card: SrsCardState, prefs: LearnerPreferences, now: Date): string {
  if (card.suspended) return 'Suspendida: no aparece en el repaso hasta que la reactives.';
  if (card.reps === 0 || !card.lastReviewAt) return 'Tarjeta nueva: es la primera vez que la repasas.';
  const target = card.skill === 'listening_meaning' ? prefs.desiredRetentionReceptive : prefs.desiredRetentionProductive;
  const recall = getCardRetrievability(card, prefs, now);
  const days = Math.max(0, (now.getTime() - Date.parse(card.lastReviewAt)) / MS_PER_DAY);
  return `${daysAgoEs(days)} · recuerdo estimado ${percent(recall)} (tu objetivo es ${percent(target)})`;
}

export function isLeech(card: SrsCardState): boolean {
  return card.lapses >= LEECH_LAPSES;
}

function eligibleCards(projection: LearnerProjection, pack?: Pick<LanguagePack, 'nodes'>): SrsCardState[] {
  const canReview = pack ? reviewableNodeFilter(pack) : () => true;
  return [...projection.cards.values()].filter(
    (card) => !card.suspended && !projection.nodes.get(card.nodeId)?.explicitKnownOverride && canReview(card.nodeId)
  );
}

export interface ReviewLoadDay {
  dayKey: string;
  count: number;
  minutes: number;
}

/** Cards falling due each day from today (overdue ones count today), with the minutes they take. */
export function forecastReviewLoad(
  projection: LearnerProjection,
  now: Date,
  days: number,
  options: { pack?: Pick<LanguagePack, 'nodes'>; timeZoneOffsetMinutes?: number } = {}
): ReviewLoadDay[] {
  const today = toLocalDayKey(now, options.timeZoneOffsetMinutes);
  const keys = Array.from({ length: days }, (_, index) =>
    new Date(Date.parse(`${today}T00:00:00Z`) + index * MS_PER_DAY).toISOString().slice(0, 10)
  );
  const counts = new Map(keys.map((key) => [key, 0]));
  for (const card of eligibleCards(projection, options.pack)) {
    const dueMs = Date.parse(card.dueAt);
    const key = dueMs <= now.getTime() ? today : toLocalDayKey(dueMs, options.timeZoneOffsetMinutes);
    if (counts.has(key)) counts.set(key, counts.get(key)! + 1);
  }
  return keys.map((dayKey) => {
    const count = counts.get(dayKey)!;
    return { dayKey, count, minutes: reviewMinutes(count) };
  });
}

/**
 * Average review minutes per day over the next `days` if every card were scheduled for
 * `retention`. Assumes every review passes, so it compares goals rather than predicting lapses.
 */
export function simulateRetentionLoad(
  projection: LearnerProjection,
  retention: number,
  days: number,
  options: { now?: Date; pack?: Pick<LanguagePack, 'nodes'> } = {}
): number {
  const now = options.now ?? new Date();
  const horizonMs = now.getTime() + days * MS_PER_DAY;
  const scheduler = fsrs(generatorParameters({ request_retention: retention, enable_short_term: true, enable_fuzz: false }));
  let reviews = 0;
  for (const state of eligibleCards(projection, options.pack)) {
    if (state.reps === 0) continue;
    let card = toFsrsCard(state);
    // Re-schedule the last interval for this goal: the real due date was set for the learner's own goal.
    if (state.lastReviewAt) {
      const interval = scheduler.next_interval(state.stability, 0);
      card = { ...card, due: new Date(Date.parse(state.lastReviewAt) + interval * MS_PER_DAY) };
    }
    let at = Math.max(card.due.getTime(), now.getTime());
    for (let guard = 0; at <= horizonMs && guard < 400; guard += 1) {
      reviews += 1;
      const next = scheduler.next(card, new Date(at), Rating.Good).card;
      card = next;
      at = Math.max(next.due.getTime(), at + 60_000);
    }
  }
  return Math.round(((reviews * SECONDS_PER_REVIEW) / 60 / days) * 10) / 10;
}

export interface ExampleSentence {
  text: string;
  translationEs: string;
  contentId: string;
  sentenceId: string;
}

/** Every sentence of the given contents where the word appears, without repeated texts. */
export function exampleSentencesFor(nodeId: NodeId, contents: readonly ContentItem[]): ExampleSentence[] {
  const seen = new Set<string>();
  const examples: ExampleSentence[] = [];
  for (const content of contents) {
    for (const sentence of content.sentences) {
      if (!sentence.tokens.some((token) => token.nodeId === nodeId || token.mweIds?.includes(nodeId))) continue;
      if (seen.has(sentence.text)) continue;
      seen.add(sentence.text);
      examples.push({ text: sentence.text, translationEs: sentence.translationEs, contentId: content.id, sentenceId: sentence.id });
    }
  }
  return examples;
}
