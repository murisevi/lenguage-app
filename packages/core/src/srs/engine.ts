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
  type ActivitySource,
  SYNCED_PREFERENCE_KEYS,
  type CardKey,
  type ContentId,
  type ContrastStats,
  type DayActivity,
  type LearnerPreferences,
  type LearnerProjection,
  type LearnerStage,
  type LearningEvent,
  type MasteryLevelCounts,
  type NodeId,
  type NodeProgress,
  type ProductionSubmissionView,
  type SrsCardState,
  type SrsSkill,
  type Strand,
  type SyncedPreferences,
  type UnitStatus,
  type WritingFeedback,
} from '../domain/types.ts';

const UNIT_STATUS_RANK: Record<UnitStatus, number> = { skipped: 0, practiced: 1, demonstrated: 2 };
/** Practice score from which a completed unit counts as demonstrated. */
export const DEMONSTRATED_PRACTICE_SCORE = 0.8;
/** Legacy unit events overlapped activity credited this long before the unit started. */
const UNIT_OVERLAP_SLACK_MS = 5_000;

const MS_PER_MINUTE = 60_000;
const MS_PER_HOUR = 3_600_000;
const MS_PER_DAY = 86_400_000;
const LEARNED_STABILITY_DAYS = 7;

export interface ProjectLearnerOptions {
  /**
   * Offset from UTC in minutes, matching `Date.prototype.getTimezoneOffset()`
   * (e.g. `-60` for UTC+1 / CET, `-120` for UTC+2 / CEST). Defaults to `now.getTimezoneOffset()`.
   */
  timeZoneOffsetMinutes?: number;
}

export function makeCardKey(nodeId: NodeId, skill: SrsSkill): CardKey {
  return `${nodeId}::${skill}`;
}

function dayNumToKey(dayNum: number): string {
  const date = new Date(dayNum * MS_PER_DAY);
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Converts a timestamp into a local calendar day key (`YYYY-MM-DD`). */
export function toLocalDayKey(
  dateOrMs: Date | number,
  timeZoneOffsetMinutes?: number
): string {
  const ms = typeof dateOrMs === 'number' ? dateOrMs : dateOrMs.getTime();
  const offsetMinutes =
    timeZoneOffsetMinutes ?? (typeof dateOrMs === 'number' ? new Date(ms).getTimezoneOffset() : dateOrMs.getTimezoneOffset());
  const dayNum = Math.floor((ms - offsetMinutes * MS_PER_MINUTE) / MS_PER_DAY);
  return dayNumToKey(dayNum);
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

export function toFsrsCard(state: SrsCardState): Card {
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
      neededLookup: false,
      receptiveStability: 0,
      productiveStability: 0,
    };
    nodes.set(nodeId, np);
  }
  return np;
}

interface CardTimeCache {
  dueMs: number;
  lastReviewMs: number;
  lastImplicitMs: number;
}

/**
 * Pure, deterministic Event Sourcing projection.
 * Replays an append-only list of LearningEvents to produce the full learner model,
 * FSRS-6 card states, implicit review boosts, strand balances, local day activity, and stage.
 */
export function projectLearnerState(
  events: readonly LearningEvent[],
  prefs: LearnerPreferences = DEFAULT_LEARNER_PREFERENCES,
  now: Date = new Date(),
  options: ProjectLearnerOptions = {}
): LearnerProjection {
  // Single pass to parse timestamps and detect whether sorting is needed (avoids O(N log N) Date.parse calls).
  const ordered = new Array<{ event: LearningEvent; ms: number }>(events.length);
  let isSorted = true;
  let prevMs = -Infinity;
  let prevId = '';
  for (let i = 0; i < events.length; i++) {
    const event = events[i]!;
    const ms = Date.parse(event.createdAt);
    ordered[i] = { event, ms };
    if (ms < prevMs || (ms === prevMs && event.eventId < prevId)) {
      isSorted = false;
    }
    prevMs = ms;
    prevId = event.eventId;
  }

  if (!isSorted) {
    ordered.sort((a, b) => {
      const diff = a.ms - b.ms;
      if (diff !== 0) return diff;
      return a.event.eventId < b.event.eventId ? -1 : a.event.eventId > b.event.eventId ? 1 : 0;
    });
  }

  // Overlay synced preferences chronologically (latest value per field wins) so every device
  // projects the exact same FSRS schedule regardless of stale local defaults.
  const syncedPreferences: Partial<SyncedPreferences> = {};
  for (let i = 0; i < ordered.length; i++) {
    const event = ordered[i]!.event;
    if (event.kind === 'preferences_updated') {
      const patch = event.payload.preferences;
      for (const key of SYNCED_PREFERENCE_KEYS) {
        const value = patch[key];
        if (value !== undefined) {
          (syncedPreferences as Record<string, unknown>)[key] = value;
        }
      }
    }
  }
  const effectivePreferences: LearnerPreferences = { ...prefs, ...syncedPreferences };

  const receptiveScheduler = createSchedulerForSkill('listening_meaning', effectivePreferences);
  const productiveScheduler = createSchedulerForSkill('production_cloze', effectivePreferences);
  const getScheduler = (skill: SrsSkill) =>
    skill === 'listening_meaning' ? receptiveScheduler : productiveScheduler;

  const cards = new Map<CardKey, SrsCardState>();
  const cardTimes = new Map<CardKey, CardTimeCache>();
  const lastReviewDayByCard = new Map<CardKey, number>();
  const nodes = new Map<NodeId, NodeProgress>();
  const contrasts = new Map<string, ContrastStats>();
  const completedContentIds = new Set<ContentId>();
  const contentLastCompletedAt = new Map<ContentId, string>();
  const completedUnitIds = new Set<string>();
  const unitOutcomes = new Map<string, UnitStatus>();
  /** Minutes credited per device, in time order, to remove overlaps from legacy unit events. */
  const creditLogByDevice = new Map<string, { ms: number; minutes: number }[]>();
  const unitLastCompletedAt = new Map<string, string>();
  const weeklyMinutesByStrand: Record<Strand, number> = {
    input: 0,
    study: 0,
    output: 0,
    fluency: 0,
  };
  const productionSubmissions: LearnerProjection['productionSubmissions'] = [];
  const suspendedByKey = new Map<CardKey, boolean>();
  const rewritesBySubmission = new Map<string, ProductionSubmissionView['rewrites']>();
  const feedbackBySubmission = new Map<string, WritingFeedback>();
  const customNodes: LearnerProjection['customNodes'] = new Map();
  const unitProgress: LearnerProjection['unitProgress'] = new Map();
  const comprehensionChecks: LearnerProjection['comprehensionChecks'] = new Map();
  const gistReports: LearnerProjection['gistReports'] = new Map();
  const collections: LearnerProjection['collections'] = new Map();
  const fieldLogs: LearnerProjection['fieldLogs'] = [];
  const examAttempts: LearnerProjection['examAttempts'] = [];
  const tutorObservations: LearnerProjection['tutorObservations'] = [];
  const reportedIssues: LearnerProjection['reportedIssues'] = [];

  const offsetMinutes = options.timeZoneOffsetMinutes ?? now.getTimezoneOffset();
  const offsetMs = offsetMinutes * MS_PER_MINUTE;
  const nowMs = now.getTime();
  const todayDayNum = Math.floor((nowMs - offsetMs) / MS_PER_DAY);
  const dayKeyCache = new Map<number, string>();
  const getDayKey = (dayNum: number): string => {
    let key = dayKeyCache.get(dayNum);
    if (!key) {
      key = dayNumToKey(dayNum);
      dayKeyCache.set(dayNum, key);
    }
    return key;
  };
  const todayKey = getDayKey(todayDayNum);

  const activityByDayNum = new Map<number, DayActivity>();
  const getOrCreateDayActivity = (dayNum: number): DayActivity => {
    let entry = activityByDayNum.get(dayNum);
    if (!entry) {
      entry = {
        dayKey: getDayKey(dayNum),
        minutes: 0,
        sessionsCompleted: 0,
        standardSessionsCompleted: 0,
        sessionMinutes: 0,
        rescueSessionsCompleted: 0,
        bySource: { course: 0, review: 0, practice: 0, writing: 0, external: 0 },
      };
      activityByDayNum.set(dayNum, entry);
    }
    return entry;
  };

  let monthlyMinutesInApp = 0;
  let monthlyMinutesExternal = 0;
  let totalReviews = 0;
  let passedReviews = 0;
  let retentionSampleSize = 0;
  let retentionPassed = 0;
  let newEnrolledToday = 0;

  const sevenDaysAgoMs = nowMs - 7 * MS_PER_DAY;
  const thirtyDaysAgoMs = nowMs - 30 * MS_PER_DAY;
  const futureCutoffMs = nowMs + MS_PER_HOUR;
  const cooldownMs = effectivePreferences.implicitReviewCooldownHours * MS_PER_HOUR;

  const creditMinutes = (
    eventMs: number,
    dayNum: number,
    strand: Strand,
    minutes: number,
    source: ActivitySource,
    deviceId?: string
  ) => {
    if (minutes <= 0) return;
    const isExternal = source === 'external';
    const day = getOrCreateDayActivity(dayNum);
    day.minutes += minutes;
    day.bySource[source] += minutes;
    if (deviceId) {
      let log = creditLogByDevice.get(deviceId);
      if (!log) {
        log = [];
        creditLogByDevice.set(deviceId, log);
      }
      log.push({ ms: eventMs, minutes });
    }
    if (eventMs >= sevenDaysAgoMs && eventMs <= futureCutoffMs) {
      weeklyMinutesByStrand[strand] += minutes;
    }
    if (eventMs >= thirtyDaysAgoMs && eventMs <= futureCutoffMs) {
      if (isExternal) {
        monthlyMinutesExternal += minutes;
      } else {
        monthlyMinutesInApp += minutes;
      }
    }
  };

  const setCardWithTimes = (key: CardKey, card: SrsCardState, dueMs: number, lastReviewMs: number, lastImplicitMs: number) => {
    cards.set(key, card);
    cardTimes.set(key, { dueMs, lastReviewMs, lastImplicitMs });
  };

  for (let i = 0; i < ordered.length; i++) {
    const { event, ms: eventMs } = ordered[i]!;
    const dayNum = Math.floor((eventMs - offsetMs) / MS_PER_DAY);

    switch (event.kind) {
      case 'card_enrolled': {
        const { nodeId, skill } = event.payload;
        const key = makeCardKey(nodeId, skill);
        getOrCreateNodeProgress(nodes, nodeId);
        if (!cards.has(key)) {
          const initial = createInitialCardState(nodeId, skill, new Date(eventMs));
          setCardWithTimes(key, initial, eventMs, 0, 0);
          if (skill === 'listening_meaning' && dayNum === todayDayNum) {
            newEnrolledToday += 1;
          }
        }
        break;
      }

      case 'recall_review': {
        const { nodeId, skill, passed, latencyMs, hinted } = event.payload;
        const key = makeCardKey(nodeId, skill);
        getOrCreateNodeProgress(nodes, nodeId);

        const eventDate = new Date(eventMs);
        const existing = cards.get(key) ?? createInitialCardState(nodeId, skill, eventDate);
        const existingTimes = cardTimes.get(key);
        const scheduler = getScheduler(skill);
        // Binary Pass/Fail grading (Again vs Good); a pass after a hint counts as Hard.
        const rating = passed ? (hinted ? Rating.Hard : Rating.Good) : Rating.Again;
        const nextResult = scheduler.next(toFsrsCard(existing), eventDate, rating);
        const updated = fromFsrsCard(nodeId, skill, nextResult.card, existing);
        setCardWithTimes(
          key,
          updated,
          nextResult.card.due.getTime(),
          nextResult.card.last_review ? nextResult.card.last_review.getTime() : (existingTimes?.lastReviewMs ?? 0),
          existingTimes?.lastImplicitMs ?? 0
        );

        totalReviews += 1;
        if (passed) passedReviews += 1;

        // Exclude initial reviews and same-day re-reviews so observed retention is not inflated.
        const prevReviewDay = lastReviewDayByCard.get(key);
        if (prevReviewDay !== undefined && dayNum > prevReviewDay) {
          retentionSampleSize += 1;
          if (passed) retentionPassed += 1;
        }
        lastReviewDayByCard.set(key, dayNum);

        const reviewMin = Math.min(Math.max(latencyMs / MS_PER_MINUTE, 0.15), 2.0);
        creditMinutes(
          eventMs,
          dayNum,
          skill === 'listening_meaning' ? 'study' : 'output',
          reviewMin,
          'review'
        );

        // Automatically unlock production card once receptive stability reaches threshold
        if (
          skill === 'listening_meaning' &&
          updated.stability >= effectivePreferences.productionUnlockDays
        ) {
          const prodKey = makeCardKey(nodeId, 'production_cloze');
          if (!cards.has(prodKey)) {
            const prodCard = createInitialCardState(nodeId, 'production_cloze', eventDate);
            setCardWithTimes(prodKey, prodCard, eventMs, 0, 0);
          }
        }
        break;
      }

      case 'implicit_exposure': {
        const { nodeId, lookedUp } = event.payload;
        const np = getOrCreateNodeProgress(nodes, nodeId);
        np.exposures += 1;
        np.neededLookup = lookedUp;

        // Implicit review: comprehending a word in context without looking it up gives
        // a conservative fractional stability boost if the card is in the sweet spot.
        if (!lookedUp) {
          const key = makeCardKey(nodeId, 'listening_meaning');
          const existing = cards.get(key);
          if (existing && existing.reps >= 1 && existing.stability > 0) {
            const times = cardTimes.get(key);
            const lastReviewMs = times?.lastReviewMs ?? (existing.lastReviewAt ? Date.parse(existing.lastReviewAt) : 0);
            const lastImplicitMs = times?.lastImplicitMs ?? (existing.lastImplicitAt ? Date.parse(existing.lastImplicitAt) : 0);
            const lastTouchMs = lastReviewMs > lastImplicitMs ? lastReviewMs : lastImplicitMs;

            if (lastReviewMs > 0 && eventMs - lastTouchMs >= cooldownMs) {
              const elapsedDays = Math.max(0, (eventMs - lastReviewMs) / MS_PER_DAY);
              const r = receptiveScheduler.forgetting_curve(elapsedDays, existing.stability);
              if (r >= 0.45 && r <= 0.96) {
                const hypotheticalGood = receptiveScheduler.next(
                  toFsrsCard(existing),
                  new Date(eventMs),
                  Rating.Good
                ).card;
                const stabilityDelta = Math.max(
                  0,
                  hypotheticalGood.stability - existing.stability
                );
                const boostedStability =
                  existing.stability + stabilityDelta * effectivePreferences.implicitReviewBoostFactor;

                // Extend due date proportionally to stability gain
                const ratio = boostedStability / existing.stability;
                const dueMs = times?.dueMs ?? Date.parse(existing.dueAt);
                const currentIntervalMs = Math.max(dueMs - lastReviewMs, MS_PER_DAY);
                const newDueMs = Math.max(
                  dueMs,
                  eventMs + currentIntervalMs * Math.min(ratio, 1.5)
                );

                setCardWithTimes(
                  key,
                  {
                    ...existing,
                    stability: Number(boostedStability.toFixed(4)),
                    dueAt: new Date(newDueMs).toISOString(),
                    lastImplicitAt: event.createdAt,
                    implicitBoosts: existing.implicitBoosts + 1,
                  },
                  newDueMs,
                  lastReviewMs,
                  eventMs
                );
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
        np.neededLookup = true;
        // Inspecting a word NEVER auto-penalizes; enrollment only happens when explicitly requested
        if (addedToSrs) {
          const key = makeCardKey(nodeId, 'listening_meaning');
          if (!cards.has(key)) {
            const initial = createInitialCardState(nodeId, 'listening_meaning', new Date(eventMs));
            setCardWithTimes(key, initial, eventMs, 0, 0);
            if (dayNum === todayDayNum) {
              newEnrolledToday += 1;
            }
          }
        }
        break;
      }

      case 'card_suspended': {
        const { nodeId, skill, suspended } = event.payload;
        suspendedByKey.set(makeCardKey(nodeId, skill), suspended);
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
        const trialMin = Math.min(Math.max(latencyMs / MS_PER_MINUTE, 0.1), 1.0);
        creditMinutes(eventMs, dayNum, 'study', trialMin, 'practice');
        break;
      }

      case 'dictation_attempt': {
        const { durationMs } = event.payload;
        if (durationMs !== undefined && durationMs > 0) {
          const mins = Math.min(Math.max(durationMs / MS_PER_MINUTE, 0.1), 5);
          creditMinutes(eventMs, dayNum, 'study', mins, 'practice');
        }
        break;
      }

      case 'number_drill_attempt': {
        const { durationMs } = event.payload;
        if (durationMs > 0) {
          const mins = Math.min(Math.max(durationMs / MS_PER_MINUTE, 0.05), 5);
          creditMinutes(eventMs, dayNum, 'study', mins, 'practice');
        }
        break;
      }

      case 'session_completed': {
        const { mode, durationMs, blocksDone, blocksPlanned } = event.payload;
        // Every block skipped: nothing was studied, so it is neither a session nor a day of the streak.
        if (blocksDone === 0 && blocksPlanned > 0) break;
        const day = getOrCreateDayActivity(dayNum);
        day.sessionsCompleted += 1;
        if (mode === 'standard') {
          day.standardSessionsCompleted += 1;
        } else {
          day.rescueSessionsCompleted += 1;
        }
        day.sessionMinutes += Math.min(Math.max(durationMs / MS_PER_MINUTE, 0), 180);
        break;
      }

      case 'preferences_updated': {
        // Already aggregated into `effectivePreferences` above.
        break;
      }

      case 'content_completed': {
        const { contentId, mode, durationMs, unitId } = event.payload;
        completedContentIds.add(contentId);
        contentLastCompletedAt.set(contentId, event.createdAt);
        const strand: Strand = mode === 'input' ? 'input' : 'fluency';
        const mins = Math.min(Math.max(durationMs / MS_PER_MINUTE, 0.5), 90);
        creditMinutes(eventMs, dayNum, strand, mins, unitId ? 'course' : 'practice', event.deviceId);
        break;
      }

      case 'production_submission': {
        const { contentId, prompt, responseText, durationMs, feedbackText, followUpOf, focusKind } = event.payload;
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
          ...(followUpOf ? { followUpOf } : {}),
          ...(focusKind ? { focusKind } : {}),
          rewrites: [],
        });
        const mins = Math.min(Math.max(durationMs / MS_PER_MINUTE, 0.5), 45);
        creditMinutes(eventMs, dayNum, 'output', mins, 'writing', event.deviceId);
        break;
      }

      case 'production_feedback': {
        // Later corrections replace earlier ones (events are sorted by time).
        feedbackBySubmission.set(event.payload.submissionId, event.payload.feedback);
        break;
      }

      case 'production_rewrite': {
        const { submissionId, text, matchesCorrection, hintsUsed, durationMs } = event.payload;
        const list = rewritesBySubmission.get(submissionId) ?? [];
        list.push({ text, matchesCorrection, hintsUsed, createdAt: event.createdAt });
        rewritesBySubmission.set(submissionId, list);
        if (durationMs) {
          const mins = Math.min(Math.max(durationMs / MS_PER_MINUTE, 0.2), 15);
          creditMinutes(eventMs, dayNum, 'output', mins, 'writing', event.deviceId);
        }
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
        creditMinutes(eventMs, dayNum, strand, minutes, 'external');
        break;
      }

      case 'unit_progress_saved': {
        const { unitId, stepId, practiceIdx, practiceResults, sentenceIdx, heardSentences, dialogueMs, draft, activeMs } =
          event.payload;
        const previous = unitProgress.get(unitId);
        let otherDraft = previous?.otherDraft;
        const text = draft?.trim() ? draft : undefined;
        if (previous?.draft?.trim() && previous.deviceId !== event.deviceId && previous.draft !== text) {
          otherDraft = { text: previous.draft, deviceId: previous.deviceId, updatedAt: previous.updatedAt };
        }
        if (otherDraft && (otherDraft.text === text || otherDraft.deviceId === event.deviceId)) otherDraft = undefined;
        unitProgress.set(unitId, {
          unitId,
          stepId,
          practiceIdx,
          practiceResults: practiceResults ?? {},
          sentenceIdx,
          heardSentences,
          dialogueMs,
          draft: text,
          activeMs,
          updatedAt: event.createdAt,
          deviceId: event.deviceId,
          otherDraft,
        });
        break;
      }

      case 'mission_attempt': {
        const mins = Math.min(Math.max(event.payload.durationMs / MS_PER_MINUTE, 0.1), 5);
        creditMinutes(eventMs, dayNum, 'input', mins, 'practice');
        break;
      }

      case 'comprehension_check': {
        const { contentId, questionId, correct, stage } = event.payload;
        const list = comprehensionChecks.get(contentId) ?? [];
        list.push({ questionId, correct, stage, createdAt: event.createdAt });
        comprehensionChecks.set(contentId, list);
        break;
      }

      case 'gist_self_report': {
        const { contentId, understood, unaidedPct } = event.payload;
        gistReports.set(contentId, { understood, unaidedPct, createdAt: event.createdAt });
        break;
      }

      case 'sentence_saved': {
        const { collection, contentId, sentenceId, saved } = event.payload;
        const current = collections.get(collection) ?? [];
        const existingIdx = current.findIndex(
          (entry) => entry.contentId === contentId && entry.sentenceId === sentenceId
        );
        if (saved) {
          if (existingIdx < 0) {
            current.push({ contentId, sentenceId });
            collections.set(collection, current);
          }
        } else if (existingIdx >= 0) {
          current.splice(existingIdx, 1);
          if (current.length === 0) collections.delete(collection);
          else collections.set(collection, current);
        }
        break;
      }

      case 'field_log': {
        const { situationId, heard, missing, outcome } = event.payload;
        fieldLogs.push({
          eventId: event.eventId,
          situationId,
          ...(heard?.trim() ? { heard: heard.trim() } : {}),
          ...(missing?.trim() ? { missing: missing.trim() } : {}),
          outcome,
          createdAt: event.createdAt,
        });
        break;
      }

      case 'exam_task_attempt': {
        const { taskId, responseText, rubric } = event.payload;
        examAttempts.push({
          eventId: event.eventId,
          taskId,
          ...(responseText?.trim() ? { responseText: responseText.trim() } : {}),
          rubric,
          createdAt: event.createdAt,
        });
        break;
      }

      case 'tutor_observation': {
        const { taskId, noteEs, from } = event.payload;
        tutorObservations.push({
          eventId: event.eventId,
          taskId,
          noteEs: noteEs.trim(),
          from: from.trim(),
          createdAt: event.createdAt,
        });
        break;
      }

      case 'content_issue_reported': {
        const { contentId, sentenceId, kind, note } = event.payload;
        reportedIssues.push({
          eventId: event.eventId,
          contentId,
          ...(sentenceId ? { sentenceId } : {}),
          kind,
          ...(note?.trim() ? { note: note.trim() } : {}),
          createdAt: event.createdAt,
        });
        break;
      }

      case 'course_unit_completed': {
        const { unitId, durationMs, outcome, practiceScore, timing } = event.payload;
        completedUnitIds.add(unitId);
        unitProgress.delete(unitId);
        unitLastCompletedAt.set(unitId, event.createdAt);
        const status: UnitStatus =
          outcome === 'skipped'
            ? 'skipped'
            : outcome === 'tested_out' || (practiceScore ?? 0) >= DEMONSTRATED_PRACTICE_SCORE
              ? 'demonstrated'
              : 'practiced';
        const previous = unitOutcomes.get(unitId);
        if (!previous || UNIT_STATUS_RANK[status] > UNIT_STATUS_RANK[previous]) {
          unitOutcomes.set(unitId, status);
        }
        if (outcome !== 'skipped' && durationMs > 0) {
          let mins = Math.min(Math.max(durationMs / MS_PER_MINUTE, timing === 'active' ? 0 : 0.5), 90);
          if (timing !== 'active') {
            // Older clients sent the whole elapsed time of the unit and also credited its dialogue
            // and writing separately: remove what the same device already credited in that span.
            const from = eventMs - durationMs - UNIT_OVERLAP_SLACK_MS;
            const log = creditLogByDevice.get(event.deviceId) ?? [];
            let overlap = 0;
            for (let j = log.length - 1; j >= 0 && log[j]!.ms >= from; j--) {
              if (log[j]!.ms <= eventMs) overlap += log[j]!.minutes;
            }
            mins = Math.max(0, mins - overlap);
          }
          creditMinutes(eventMs, dayNum, 'study', mins, 'course');
        }
        break;
      }
    }
  }

  for (const [key, suspended] of suspendedByKey) {
    const card = cards.get(key);
    if (card && suspended) cards.set(key, { ...card, suspended: true });
  }

  for (const submission of productionSubmissions) {
    const feedback = feedbackBySubmission.get(submission.eventId);
    if (feedback) {
      submission.feedback = feedback;
      submission.status = 'ready';
    }
    submission.rewrites = rewritesBySubmission.get(submission.eventId) ?? [];
  }

  // Finalize node mastery statuses and level counts from cards + overrides
  let knownCount = 0;
  let learningCount = 0;
  const levelCounts: MasteryLevelCounts = {
    seen: 0,
    learning: 0,
    learned: 0,
    known: 0,
  };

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

    if (np.explicitKnownOverride || np.receptiveStability >= effectivePreferences.knownStabilityDays) {
      np.status = 'known';
      knownCount += 1;
      levelCounts.known += 1;
    } else if (hasCard || np.exposures > 0) {
      np.status = 'learning';
      learningCount += 1;
      const maxStability = Math.max(np.receptiveStability, np.productiveStability);
      if (maxStability >= LEARNED_STABILITY_DAYS) {
        levelCounts.learned += 1;
      } else if (hasCard) {
        levelCounts.learning += 1;
      } else {
        levelCounts.seen += 1;
      }
    } else {
      np.status = 'unseen';
      if (np.lookups > 0) {
        levelCounts.seen += 1;
      }
    }
  }

  // Consecutive days up to today or yesterday with a completed standard session
  const hasStandardSession = (dayNum: number) =>
    (activityByDayNum.get(dayNum)?.standardSessionsCompleted ?? 0) > 0;
  let streakDays = 0;
  let cursorDay: number | null = hasStandardSession(todayDayNum)
    ? todayDayNum
    : hasStandardSession(todayDayNum - 1)
      ? todayDayNum - 1
      : null;
  while (cursorDay !== null && hasStandardSession(cursorDay)) {
    streakDays += 1;
    cursorDay -= 1;
  }

  // Round strand and daily minutes cleanly for display
  for (const s of ['input', 'study', 'output', 'fluency'] as const) {
    weeklyMinutesByStrand[s] = Math.round(weeklyMinutesByStrand[s] * 10) / 10;
  }
  const round1 = (value: number) => Math.round(value * 10) / 10;

  const activityByDay = new Map<string, DayActivity>();
  for (const entry of activityByDayNum.values()) {
    activityByDay.set(entry.dayKey, {
      ...entry,
      minutes: round1(entry.minutes),
      sessionMinutes: round1(entry.sessionMinutes),
      bySource: {
        course: round1(entry.bySource.course),
        review: round1(entry.bySource.review),
        practice: round1(entry.bySource.practice),
        writing: round1(entry.bySource.writing),
        external: round1(entry.bySource.external),
      },
    });
  }

  return {
    cards,
    nodes,
    contrasts,
    completedContentIds,
    completedUnitIds,
    unitOutcomes,
    unitLastCompletedAt,
    weeklyMinutesByStrand,
    monthlyMinutesInApp: Math.round(monthlyMinutesInApp * 10) / 10,
    monthlyMinutesExternal: Math.round(monthlyMinutesExternal * 10) / 10,
    totalReviews,
    passedReviews,
    observedRetention: retentionSampleSize > 0 ? retentionPassed / retentionSampleSize : null,
    retentionSampleSize,
    knownCount,
    learningCount,
    stage: computeLearnerStage(knownCount),
    newEnrolledToday,
    levelCounts,
    contentLastCompletedAt,
    todayKey,
    activityByDay,
    streakDays,
    preferences: effectivePreferences,
    syncedPreferences,
    productionSubmissions: productionSubmissions.reverse(),
    customNodes,
    unitProgress,
    comprehensionChecks,
    gistReports,
    collections,
    fieldLogs: fieldLogs.reverse(),
    examAttempts: examAttempts.reverse(),
    tutorObservations: tutorObservations.reverse(),
    reportedIssues: reportedIssues.reverse(),
  };
}
