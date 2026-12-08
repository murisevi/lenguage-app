import {
  createEmptyCard,
  fsrs,
  generatorParameters,
  Rating,
  State,
  type Card,
  type FSRS,
} from 'ts-fsrs';
import {
  DEFAULT_LEARNER_PREFERENCES,
  type CardKey,
  type ContrastStats,
  type LearnerPreferences,
  type LearnerProjection,
  type LearnerStage,
  type LearningEvent,
  type NodeId,
  type NodeProgress,
  type SrsCardState,
  type SrsSkill,
  type Strand,
  type WritingFeedback,
} from '../domain/types.ts';

const MS_PER_HOUR = 3_600_000;
const MS_PER_DAY = 86_400_000;

export function makeCardKey(nodeId: NodeId, skill: SrsSkill): CardKey {
  return `${nodeId}::${skill}`;
}

export function createSchedulerForSkill(skill: SrsSkill, prefs: LearnerPreferences): FSRS {
  const requestRetention =
    skill === 'listening_meaning'
      ? prefs.desiredRetentionReceptive
      : prefs.desiredRetentionProductive;

  return fsrs(
    generatorParameters({
      request_retention: requestRetention,
      enable_short_term: true,
      enable_fuzz: false, // Deterministic across replays and devices
    })
  );
}

function toFsrsCard(state: SrsCardState): Card {
  return {
    due: new Date(state.dueAt),
    stability: state.stability,
    difficulty: state.difficulty,
    elapsed_days: state.elapsedDays,
    scheduled_days: state.scheduledDays,
    reps: state.reps,
    lapses: state.lapses,
    learning_steps: state.learningSteps,
    state: state.state as State,
    last_review: state.lastReviewAt ? new Date(state.lastReviewAt) : undefined,
  };
}

function fromFsrsCard(
  nodeId: NodeId,
  skill: SrsSkill,
  card: Card,
  prev?: SrsCardState
): SrsCardState {
  return {
    key: makeCardKey(nodeId, skill),
    nodeId,
    skill,
    dueAt: card.due.toISOString(),
    stability: card.stability,
    difficulty: card.difficulty,
    elapsedDays: card.elapsed_days,
    scheduledDays: card.scheduled_days,
    reps: card.reps,
    lapses: card.lapses,
    learningSteps: card.learning_steps,
    state: card.state,
    lastReviewAt: card.last_review ? card.last_review.toISOString() : prev?.lastReviewAt,
    lastImplicitAt: prev?.lastImplicitAt,
    implicitBoosts: prev?.implicitBoosts ?? 0,
  };
}

export function createInitialCardState(
  nodeId: NodeId,
  skill: SrsSkill,
  at: Date
): SrsCardState {
  const empty = createEmptyCard(at);
  return fromFsrsCard(nodeId, skill, empty);
}

export function getCardRetrievability(
  cardState: SrsCardState,
  prefs: LearnerPreferences = DEFAULT_LEARNER_PREFERENCES,
  now: Date = new Date()
): number {
  if (cardState.reps === 0 || cardState.stability <= 0 || !cardState.lastReviewAt) {
    return 0;
  }
  const scheduler = createSchedulerForSkill(cardState.skill, prefs);
  const elapsedDays = Math.max(0, (now.getTime() - Date.parse(cardState.lastReviewAt)) / MS_PER_DAY);
  const r = scheduler.forgetting_curve(elapsedDays, cardState.stability);
  return Number.isFinite(r) ? r : 0;
}

export function computeLearnerStage(knownCount: number): LearnerStage {
  if (knownCount < 300) return 'A0';
  if (knownCount < 1000) return 'A1';
  if (knownCount < 3000) return 'A2_B1';
  return 'B2_PLUS';
}

function getOrCreateNodeProgress(
  nodes: Map<NodeId, NodeProgress>,
  nodeId: NodeId
): NodeProgress {
  let np = nodes.get(nodeId);
  if (!np) {
    np = {
      nodeId,
      status: 'unseen',
      explicitKnownOverride: false,
      exposures: 0,
      lookups: 0,
      receptiveStability: 0,
      productiveStability: 0,
    };
    nodes.set(nodeId, np);
  }
  return np;
}

function isSameUtcDay(a: Date, b: Date): boolean {
  return (
    a.getUTCFullYear() === b.getUTCFullYear() &&
    a.getUTCMonth() === b.getUTCMonth() &&
    a.getUTCDate() === b.getUTCDate()
  );
}

/**
 * Pure, deterministic Event Sourcing projection.
 * Replays an append-only list of LearningEvents to produce the full learner model,
 * FSRS-6 card states, implicit review boosts, strand balances, and stage.
 */
export function projectLearnerState(
  events: readonly LearningEvent[],
  prefs: LearnerPreferences = DEFAULT_LEARNER_PREFERENCES,
  now: Date = new Date()
): LearnerProjection {
  const sorted = [...events].sort((a, b) => {
    const timeDiff = Date.parse(a.createdAt) - Date.parse(b.createdAt);
    if (timeDiff !== 0) return timeDiff;
    return a.eventId.localeCompare(b.eventId);
  });

  const receptiveScheduler = createSchedulerForSkill('listening_meaning', prefs);
  const productiveScheduler = createSchedulerForSkill('production_cloze', prefs);
  const getScheduler = (skill: SrsSkill) =>
    skill === 'listening_meaning' ? receptiveScheduler : productiveScheduler;

  const cards = new Map<CardKey, SrsCardState>();
  const nodes = new Map<NodeId, NodeProgress>();
  const contrasts = new Map<string, ContrastStats>();
  const completedContentIds = new Set<string>();
  const weeklyMinutesByStrand: Record<Strand, number> = {
    input: 0,
    study: 0,
    output: 0,
    fluency: 0,
  };
  const productionSubmissions: LearnerProjection['productionSubmissions'] = [];
  const feedbackBySubmission = new Map<string, WritingFeedback>();
  const customNodes: LearnerProjection['customNodes'] = new Map();

  let monthlyMinutesInApp = 0;
  let monthlyMinutesExternal = 0;
  let totalReviews = 0;
  let passedReviews = 0;
  let newEnrolledToday = 0;

  const sevenDaysAgoMs = now.getTime() - 7 * MS_PER_DAY;
  const thirtyDaysAgoMs = now.getTime() - 30 * MS_PER_DAY;

  const creditMinutes = (eventMs: number, strand: Strand, minutes: number, isExternal = false) => {
    if (minutes <= 0) return;
    if (eventMs >= sevenDaysAgoMs && eventMs <= now.getTime() + MS_PER_HOUR) {
      weeklyMinutesByStrand[strand] += minutes;
    }
    if (eventMs >= thirtyDaysAgoMs && eventMs <= now.getTime() + MS_PER_HOUR) {
      if (isExternal) {
        monthlyMinutesExternal += minutes;
      } else {
        monthlyMinutesInApp += minutes;
      }
    }
  };

  for (const event of sorted) {
    const eventDate = new Date(event.createdAt);
    const eventMs = eventDate.getTime();

    switch (event.kind) {
      case 'card_enrolled': {
        const { nodeId, skill } = event.payload;
        const key = makeCardKey(nodeId, skill);
        getOrCreateNodeProgress(nodes, nodeId);
        if (!cards.has(key)) {
          cards.set(key, createInitialCardState(nodeId, skill, eventDate));
          if (skill === 'listening_meaning' && isSameUtcDay(eventDate, now)) {
            newEnrolledToday += 1;
          }
        }
        break;
      }

      case 'recall_review': {
        const { nodeId, skill, passed, latencyMs } = event.payload;
        const key = makeCardKey(nodeId, skill);
        getOrCreateNodeProgress(nodes, nodeId);

        const existing = cards.get(key) ?? createInitialCardState(nodeId, skill, eventDate);
        const scheduler = getScheduler(skill);
        // Clean binary Pass/Fail grading (Again vs Good) for optimal FSRS calibration
        const rating = passed ? Rating.Good : Rating.Again;
        const nextResult = scheduler.next(toFsrsCard(existing), eventDate, rating);
        const updated = fromFsrsCard(nodeId, skill, nextResult.card, existing);
        cards.set(key, updated);

        totalReviews += 1;
        if (passed) passedReviews += 1;

        const reviewMin = Math.min(Math.max(latencyMs / 60_000, 0.15), 2.0);
        creditMinutes(
          eventMs,
          skill === 'listening_meaning' ? 'study' : 'output',
          reviewMin
        );

        // Automatically unlock production card once receptive stability reaches threshold
        if (
          skill === 'listening_meaning' &&
          updated.stability >= prefs.productionUnlockDays
        ) {
          const prodKey = makeCardKey(nodeId, 'production_cloze');
          if (!cards.has(prodKey)) {
            cards.set(prodKey, createInitialCardState(nodeId, 'production_cloze', eventDate));
          }
        }
        break;
      }

      case 'implicit_exposure': {
        const { nodeId, lookedUp } = event.payload;
        const np = getOrCreateNodeProgress(nodes, nodeId);
        np.exposures += 1;

        // Implicit review: comprehending a word in context without looking it up gives
        // a conservative fractional stability boost if the card is in the sweet spot.
        if (!lookedUp) {
          const key = makeCardKey(nodeId, 'listening_meaning');
          const existing = cards.get(key);
          if (existing && existing.reps >= 1 && existing.stability > 0) {
            const cooldownMs = prefs.implicitReviewCooldownHours * MS_PER_HOUR;
            const lastTouchMs = Math.max(
              existing.lastReviewAt ? Date.parse(existing.lastReviewAt) : 0,
              existing.lastImplicitAt ? Date.parse(existing.lastImplicitAt) : 0
            );

            if (eventMs - lastTouchMs >= cooldownMs && existing.lastReviewAt) {
              const elapsedDays = Math.max(
                0,
                (eventMs - Date.parse(existing.lastReviewAt)) / MS_PER_DAY
              );
              const r = receptiveScheduler.forgetting_curve(elapsedDays, existing.stability);
              if (r >= 0.45 && r <= 0.96) {
                const hypotheticalGood = receptiveScheduler.next(
                  toFsrsCard(existing),
                  eventDate,
                  Rating.Good
                ).card;
                const stabilityDelta = Math.max(
                  0,
                  hypotheticalGood.stability - existing.stability
                );
                const boostedStability =
                  existing.stability + stabilityDelta * prefs.implicitReviewBoostFactor;

                // Extend due date proportionally to stability gain
                const ratio = boostedStability / existing.stability;
                const currentIntervalMs = Math.max(
                  Date.parse(existing.dueAt) - (existing.lastReviewAt ? Date.parse(existing.lastReviewAt) : eventMs),
                  MS_PER_DAY
                );
                const newDueMs = Math.max(
                  Date.parse(existing.dueAt),
                  eventMs + currentIntervalMs * Math.min(ratio, 1.5)
                );

                cards.set(key, {
                  ...existing,
                  stability: Number(boostedStability.toFixed(4)),
                  dueAt: new Date(newDueMs).toISOString(),
                  lastImplicitAt: event.createdAt,
                  implicitBoosts: existing.implicitBoosts + 1,
                });
              }
            }
          }
        }
        break;
      }

      case 'node_lookup': {
        const { nodeId, addedToSrs } = event.payload;
        const np = getOrCreateNodeProgress(nodes, nodeId);
        np.lookups += 1;
        // Inspecting a word NEVER auto-penalizes; enrollment only happens when explicitly requested
        if (addedToSrs) {
          const key = makeCardKey(nodeId, 'listening_meaning');
          if (!cards.has(key)) {
            cards.set(key, createInitialCardState(nodeId, 'listening_meaning', eventDate));
            if (isSameUtcDay(eventDate, now)) {
              newEnrolledToday += 1;
            }
          }
        }
        break;
      }

      case 'node_marked_known': {
        const { nodeId, known } = event.payload;
        const np = getOrCreateNodeProgress(nodes, nodeId);
        np.explicitKnownOverride = known;
        break;
      }

      case 'perception_trial': {
        const { contrastId, correct, latencyMs } = event.payload;
        const prev = contrasts.get(contrastId) ?? {
          contrastId,
          attempts: 0,
          correct: 0,
          accuracy: 0,
        };
        const attempts = prev.attempts + 1;
        const nextCorrect = prev.correct + (correct ? 1 : 0);
        contrasts.set(contrastId, {
          contrastId,
          attempts,
          correct: nextCorrect,
          accuracy: nextCorrect / attempts,
          averageLatencyMs: ((prev.averageLatencyMs ?? 0) * prev.attempts + latencyMs) / attempts,
          lastAttemptAt: event.createdAt,
        });
        const trialMin = Math.min(Math.max(latencyMs / 60_000, 0.1), 1.0);
        creditMinutes(eventMs, 'study', trialMin);
        break;
      }

      case 'content_completed': {
        const { contentId, mode, durationMs } = event.payload;
        completedContentIds.add(contentId);
        const strand: Strand = mode === 'input' ? 'input' : 'fluency';
        const mins = Math.min(Math.max(durationMs / 60_000, 0.5), 90);
        creditMinutes(eventMs, strand, mins);
        break;
      }

      case 'production_submission': {
        const { contentId, prompt, responseText, durationMs, feedbackText } = event.payload;
        productionSubmissions.push({
          eventId: event.eventId,
          createdAt: event.createdAt,
          deviceId: event.deviceId,
          contentId,
          prompt,
          responseText,
          durationMs,
          feedbackText,
          status: feedbackText ? 'ready' : 'pending',
        });
        const mins = Math.min(Math.max(durationMs / 60_000, 0.5), 45);
        creditMinutes(eventMs, 'output', mins);
        break;
      }

      case 'production_feedback': {
        // Later corrections replace earlier ones (events are sorted by time).
        feedbackBySubmission.set(event.payload.submissionId, event.payload.feedback);
        break;
      }

      case 'node_annotated': {
        const { nodeId, display, glossEs } = event.payload;
        getOrCreateNodeProgress(nodes, nodeId);
        customNodes.set(nodeId, { display, glossEs });
        break;
      }

      case 'external_input': {
        const { minutes, modality } = event.payload;
        const strand: Strand =
          modality === 'speaking'
            ? 'output'
            : modality === 'class'
              ? 'study'
              : 'input';
        creditMinutes(eventMs, strand, minutes, true);
        break;
      }
    }
  }

  for (const submission of productionSubmissions) {
    const feedback = feedbackBySubmission.get(submission.eventId);
    if (feedback) {
      submission.feedback = feedback;
      submission.status = 'ready';
    }
  }

  // Finalize node mastery statuses from cards + overrides
  let knownCount = 0;
  let learningCount = 0;

  for (const card of cards.values()) {
    const np = getOrCreateNodeProgress(nodes, card.nodeId);
    if (card.skill === 'listening_meaning') {
      np.receptiveStability = card.stability;
    } else if (card.skill === 'production_cloze') {
      np.productiveStability = card.stability;
    }
  }

  for (const np of nodes.values()) {
    const hasCard =
      cards.has(makeCardKey(np.nodeId, 'listening_meaning')) ||
      cards.has(makeCardKey(np.nodeId, 'production_cloze'));

    if (np.explicitKnownOverride || np.receptiveStability >= prefs.knownStabilityDays) {
      np.status = 'known';
      knownCount += 1;
    } else if (hasCard || np.exposures > 0) {
      np.status = 'learning';
      learningCount += 1;
    } else {
      np.status = 'unseen';
    }
  }

  // Round strand minutes cleanly for display
  for (const s of ['input', 'study', 'output', 'fluency'] as const) {
    weeklyMinutesByStrand[s] = Math.round(weeklyMinutesByStrand[s] * 10) / 10;
  }

  return {
    cards,
    nodes,
    contrasts,
    completedContentIds,
    weeklyMinutesByStrand,
    monthlyMinutesInApp: Math.round(monthlyMinutesInApp * 10) / 10,
    monthlyMinutesExternal: Math.round(monthlyMinutesExternal * 10) / 10,
    totalReviews,
    passedReviews,
    observedRetention: totalReviews > 0 ? passedReviews / totalReviews : null,
    knownCount,
    learningCount,
    stage: computeLearnerStage(knownCount),
    newEnrolledToday,
    productionSubmissions: productionSubmissions.reverse(),
    customNodes,
  };
}
