import type { LanguagePack } from '../contracts/language-pack.ts';
import {
  DEFAULT_LEARNER_PREFERENCES,
  type ContrastStats,
  type ContentItem,
  type LearnerPreferences,
  type LearnerProjection,
  type LearnerStage,
  type NodeEdge,
  type NodeId,
  type PhonologicalContrast,
  type SrsCardState,
  type Strand,
} from '../domain/types.ts';
import { createSchedulerForSkill, makeCardKey, toLocalDayKey } from '../srs/engine.ts';
import { isLearnerDefinedNodeId } from '../utils/id.ts';

const MS_PER_DAY = 86_400_000;

/**
 * Proficiency-adaptive Paul Nation Four Strands weights.
 * Solves the A0 impossibility of spending 50% of time on free output & 100%-known fluency.
 */
export const STAGE_STRAND_WEIGHTS: Record<LearnerStage, Record<Strand, number>> = {
  A0: { input: 0.35, study: 0.45, output: 0.1, fluency: 0.1 },
  A1: { input: 0.35, study: 0.35, output: 0.15, fluency: 0.15 },
  A2_B1: { input: 0.25, study: 0.25, output: 0.25, fluency: 0.25 },
  B2_PLUS: { input: 0.3, study: 0.1, output: 0.3, fluency: 0.3 },
};

export function getWeeklyStrandTargets(
  stage: LearnerStage,
  dailyMinutes: number
): Record<Strand, number> {
  const weeklyTotal = dailyMinutes * 7;
  const weights = STAGE_STRAND_WEIGHTS[stage];
  return {
    input: Math.round(weeklyTotal * weights.input),
    study: Math.round(weeklyTotal * weights.study),
    output: Math.round(weeklyTotal * weights.output),
    fluency: Math.round(weeklyTotal * weights.fluency),
  };
}

export interface ContentCoverageReport {
  contentId: string;
  totalLexicalTokens: number;
  knownTokens: number;
  learningTokens: number;
  unknownTokens: number;
  /** Strict % of tokens with status === 'known' (or transparent known compounds) */
  knownPct: number;
  /** % of tokens known, in review or read before without looking them up (useful for A0/A1 scaffolding) */
  familiarPct: number;
  unknownNodeIds: NodeId[];
  /** Figures such as prices or clock times (left out of the lexical count). */
  figureTokens: number;
  /** `unassessable`: no word of the text can be measured (only figures, names or symbols). */
  band: 'fluency' | 'optimal' | 'stretch' | 'scaffold' | 'unassessable';
}

export function computeContentCoverage(
  content: ContentItem,
  projection: LearnerProjection,
  edges: readonly NodeEdge[] = []
): ContentCoverageReport {
  // Pre-index compound_of edges: compoundNodeId -> componentNodeIds[]
  const compoundParts = new Map<NodeId, NodeId[]>();
  for (const edge of edges) {
    if (edge.relation === 'compound_of') {
      const list = compoundParts.get(edge.sourceId) ?? [];
      list.push(edge.targetId);
      compoundParts.set(edge.sourceId, list);
    }
  }

  const isNodeKnown = (nodeId: NodeId): boolean => {
    const np = projection.nodes.get(nodeId);
    if (np?.status === 'known') return true;
    // Transparent compound bonus: if all component parts are known, treat as known
    const parts = compoundParts.get(nodeId);
    if (parts && parts.length >= 2) {
      return parts.every((partId) => projection.nodes.get(partId)?.status === 'known');
    }
    return false;
  };

  // Met before and understood without help, or already in review: looking a word up does not make it familiar.
  const isNodeFamiliar = (nodeId: NodeId): boolean => {
    const np = projection.nodes.get(nodeId);
    if (np?.status !== 'learning') return false;
    return (
      !np.neededLookup ||
      projection.cards.has(makeCardKey(nodeId, 'listening_meaning')) ||
      projection.cards.has(makeCardKey(nodeId, 'production_cloze'))
    );
  };

  let totalLexicalTokens = 0;
  let knownTokens = 0;
  let learningTokens = 0;
  let unknownTokens = 0;
  let figureTokens = 0;
  const unknownSet = new Set<NodeId>();

  for (const sentence of content.sentences) {
    for (const token of sentence.tokens) {
      if (!token.isPunctuation && /\p{N}/u.test(token.surface)) figureTokens += 1;
      if (token.isPunctuation || !token.nodeId) continue;
      totalLexicalTokens += 1;

      if (isNodeKnown(token.nodeId)) {
        knownTokens += 1;
      } else if (isNodeFamiliar(token.nodeId)) {
        learningTokens += 1;
      } else {
        unknownTokens += 1;
        unknownSet.add(token.nodeId);
      }
    }
  }

  const knownPct =
    totalLexicalTokens > 0 ? Math.round((knownTokens / totalLexicalTokens) * 100) : 0;
  const familiarPct =
    totalLexicalTokens > 0
      ? Math.round(((knownTokens + learningTokens) / totalLexicalTokens) * 100)
      : 0;

  let band: ContentCoverageReport['band'];
  if (totalLexicalTokens === 0) {
    band = 'unassessable';
  } else if (knownPct >= 99) {
    band = 'fluency';
  } else if (knownPct >= 95) {
    band = 'optimal';
  } else if (content.sourceType === 'seed_dialogue' && projection.stage === 'A0') {
    band = 'scaffold';
  } else if (familiarPct >= 88) {
    band = 'optimal';
  } else {
    band = 'stretch';
  }

  return {
    contentId: content.id,
    totalLexicalTokens,
    knownTokens,
    learningTokens,
    unknownTokens,
    knownPct,
    familiarPct,
    unknownNodeIds: [...unknownSet],
    figureTokens,
    band,
  };
}

export type SessionBlockKind =
  | 'perception'
  | 'review'
  | 'input'
  | 'production'
  | 'fluency';

export interface SessionBlock {
  id: string;
  kind: SessionBlockKind;
  strand: Strand;
  titleEs: string;
  subtitleEs: string;
  targetMinutes: number;
  contrastIds?: string[];
  dueCards?: SrsCardState[];
  contentId?: string;
  /** New words to enroll from this block, capped by the learner's remaining daily quota. */
  suggestedNewNodeIds?: NodeId[];
}

export interface DailySessionPlan {
  mode: 'standard' | 'rescue_2min';
  stage: LearnerStage;
  totalMinutes: number;
  dueCount: number;
  isReviewBacklogged: boolean;
  laggingStrand: Strand;
  /** How many new words can still be enrolled today under `maxNewPerDay`. */
  remainingNewQuota: number;
  /** True when every available seed and imported content has been completed at least once. */
  allContentCompleted: boolean;
  /** True when the learner already finished a standard session on `projection.todayKey`. */
  doneToday: boolean;
  blocks: SessionBlock[];
}

export interface PlanSessionInput {
  projection: LearnerProjection;
  pack: LanguagePack;
  importedContents?: readonly ContentItem[];
  prefs?: LearnerPreferences;
  now?: Date;
  mode?: 'standard' | 'rescue_2min';
}

/** True when a contrast has at least one native speaker recording for both words of a pair. */
export function hasPlayableTrials(contrast: PhonologicalContrast): boolean {
  return contrast.pairs.some((pair) =>
    pair.speakers.some(
      (speaker) => speaker.isNative && Boolean(speaker.audioUrlA) && Boolean(speaker.audioUrlB)
    )
  );
}

/**
 * Whether a card's word can still be shown: it is in the pack, or the learner defined it from an
 * imported text. Cards left behind by words removed from the pack cannot be reviewed.
 */
export function reviewableNodeFilter(pack: Pick<LanguagePack, 'nodes'>): (nodeId: string) => boolean {
  const packNodeIds = new Set(pack.nodes.map((node) => node.id));
  return (nodeId) => packNodeIds.has(nodeId) || isLearnerDefinedNodeId(nodeId);
}

/**
 * The first local day after `now` with scheduled cards, and how many cards fall due that day.
 * Cards the learner marked as known, and cards whose word left the pack, are left out.
 */
export function getNextReviewForecast(
  projection: LearnerProjection,
  pack: Pick<LanguagePack, 'nodes'>,
  now: Date,
  timeZoneOffsetMinutes?: number
): { dayKey: string; count: number } | null {
  const nowMs = now.getTime();
  const canReview = reviewableNodeFilter(pack);
  let earliestMs = Infinity;
  const countByDay = new Map<string, number>();
  for (const card of projection.cards.values()) {
    if (card.suspended || projection.nodes.get(card.nodeId)?.explicitKnownOverride || !canReview(card.nodeId)) continue;
    const dueMs = Date.parse(card.dueAt);
    if (!(dueMs > nowMs)) continue;
    earliestMs = Math.min(earliestMs, dueMs);
    const dayKey = toLocalDayKey(dueMs, timeZoneOffsetMinutes);
    countByDay.set(dayKey, (countByDay.get(dayKey) ?? 0) + 1);
  }
  if (earliestMs === Infinity) return null;
  const dayKey = toLocalDayKey(earliestMs, timeZoneOffsetMinutes);
  return { dayKey, count: countByDay.get(dayKey) ?? 0 };
}

export function getDueCardsSorted(
  projection: LearnerProjection,
  prefs?: LearnerPreferences,
  now: Date = new Date()
): SrsCardState[] {
  const effectivePrefs = prefs ?? projection.preferences ?? DEFAULT_LEARNER_PREFERENCES;
  const nowMs = now.getTime();
  const receptiveScheduler = createSchedulerForSkill('listening_meaning', effectivePrefs);
  const productiveScheduler = createSchedulerForSkill('production_cloze', effectivePrefs);

  const due: { card: SrsCardState; r: number; dueMs: number }[] = [];
  for (const card of projection.cards.values()) {
    // Nodes explicitly marked known by the learner, and suspended cards, are excluded from review.
    if (card.suspended || projection.nodes.get(card.nodeId)?.explicitKnownOverride) continue;
    const dueMs = Date.parse(card.dueAt);
    if (dueMs <= nowMs) {
      let r = 0;
      if (card.reps > 0 && card.stability > 0 && card.lastReviewAt) {
        const scheduler =
          card.skill === 'listening_meaning' ? receptiveScheduler : productiveScheduler;
        const elapsedDays = Math.max(0, (nowMs - Date.parse(card.lastReviewAt)) / MS_PER_DAY);
        const value = scheduler.forgetting_curve(elapsedDays, card.stability);
        r = Number.isFinite(value) ? value : 0;
      }
      due.push({ card, r, dueMs });
    }
  }

  // Most at-risk (lowest retrievability / oldest due) come first
  due.sort((a, b) => {
    if (a.r !== b.r) return a.r - b.r;
    return a.dueMs - b.dueMs;
  });
  return due.map((entry) => entry.card);
}

export function prioritizeContrasts(
  contrasts: readonly PhonologicalContrast[],
  stats: ReadonlyMap<string, ContrastStats>,
): PhonologicalContrast[] {
  return [...contrasts].sort((a, b) => {
    const statA = stats.get(a.id);
    const statB = stats.get(b.id);
    return (statA?.accuracy ?? -1) - (statB?.accuracy ?? -1)
      || (statB?.averageLatencyMs ?? 0) - (statA?.averageLatencyMs ?? 0);
  });
}

export function planDailySession({
  projection,
  pack,
  importedContents = [],
  prefs,
  now = new Date(),
  mode = 'standard',
}: PlanSessionInput): DailySessionPlan {
  const effectivePrefs = prefs ?? projection.preferences ?? DEFAULT_LEARNER_PREFERENCES;
  // Count and queue only cards the review screen can show, so «N pendientes» matches the round.
  const canReview = reviewableNodeFilter(pack);
  const allDue = getDueCardsSorted(projection, effectivePrefs, now).filter((card) => canReview(card.nodeId));
  const weeklyTargets = getWeeklyStrandTargets(projection.stage, effectivePrefs.dailyMinutes);
  const remainingNewQuota = Math.max(0, effectivePrefs.maxNewPerDay - projection.newEnrolledToday);
  const doneToday =
    (projection.activityByDay.get(projection.todayKey)?.standardSessionsCompleted ?? 0) > 0;

  // Identify most lagging strand by completion ratio
  const strands: Strand[] = ['input', 'study', 'output', 'fluency'];
  let laggingStrand: Strand = 'input';
  let lowestRatio = Infinity;
  for (const strand of strands) {
    const target = Math.max(weeklyTargets[strand], 1);
    const ratio = projection.weeklyMinutesByStrand[strand] / target;
    if (ratio < lowestRatio) {
      lowestRatio = ratio;
      laggingStrand = strand;
    }
  }

  // Filter contrasts to those that actually have recorded playable trials (never emit an empty perception block).
  const playableContrasts = pack.contrasts.filter(hasPlayableTrials);

  // Content pools: unread vs completed, plus rotation and recency ordering
  const allContents = [...pack.seedContents, ...importedContents];
  const unread = allContents.filter((c) => !projection.completedContentIds.has(c.id));
  const completed = allContents.filter((c) => projection.completedContentIds.has(c.id));
  const allContentCompleted = allContents.length > 0 && unread.length === 0;

  const completedIndex = new Map<string, number>(completed.map((c, idx) => [c.id, idx]));
  const completedByOldest = [...completed].sort((a, b) => {
    const timeA = projection.contentLastCompletedAt.get(a.id);
    const timeB = projection.contentLastCompletedAt.get(b.id);
    const msA = timeA ? Date.parse(timeA) : 0;
    const msB = timeB ? Date.parse(timeB) : 0;
    if (msA !== msB) return msA - msB;
    return (completedIndex.get(a.id) ?? 0) - (completedIndex.get(b.id) ?? 0);
  });
  const completedByNewest = [...completed].sort((a, b) => {
    const timeA = projection.contentLastCompletedAt.get(a.id);
    const timeB = projection.contentLastCompletedAt.get(b.id);
    const msA = timeA ? Date.parse(timeA) : -Infinity;
    const msB = timeB ? Date.parse(timeB) : -Infinity;
    if (msA !== msB) return msB - msA;
    return (completedIndex.get(b.id) ?? 0) - (completedIndex.get(a.id) ?? 0);
  });

  const mostRecentlyCompleted = completedByNewest[0];

  let nextInputContent: ContentItem | undefined;
  if (unread.length === 0) {
    // Everything has been completed at least once: rotate starting with the oldest completion.
    nextInputContent = completedByOldest[0] ?? allContents[0];
  } else if (projection.stage === 'A0') {
    // Cold-start bootstrapper: follow ordered seed dialogues first!
    nextInputContent = unread.find((c) => c.sourceType === 'seed_dialogue') ?? unread[0];
  } else {
    // Pick unread content closest to 95–98% coverage sweet spot
    const ranked = unread
      .map((item) => ({
        item,
        cov: computeContentCoverage(item, projection, pack.edges),
      }))
      .filter(({ cov }) => cov.band !== 'unassessable')
      .sort((a, b) => {
        const distA = Math.abs(a.cov.knownPct - 96.5);
        const distB = Math.abs(b.cov.knownPct - 96.5);
        return distA - distB;
      });
    nextInputContent = ranked[0]?.item;
  }

  // Fluency picks the most recently completed content (falling back to nextInputContent on cold start).
  const fluencyContent = mostRecentlyCompleted ?? nextInputContent;

  // 2-minute rescue mode: top 8 most urgent cards, else 1 playable contrast, else quick fluency reading
  if (mode === 'rescue_2min') {
    const rescueCards = allDue.slice(0, 8);
    const rescueContrasts = prioritizeContrasts(playableContrasts, projection.contrasts).slice(0, 1);
    const blocks: SessionBlock[] = [];

    if (rescueCards.length > 0) {
      blocks.push({
        id: 'rescue-review',
        kind: 'review',
        strand: 'study',
        titleEs: 'Rescate rápido',
        subtitleEs: `${rescueCards.length} tarjetas prioritarias`,
        targetMinutes: 2,
        dueCards: rescueCards,
      });
    } else if (rescueContrasts.length > 0) {
      blocks.push({
        id: 'rescue-ear',
        kind: 'perception',
        strand: 'study',
        titleEs: 'Oído rápido',
        subtitleEs: 'Pares mínimos · 2 min',
        targetMinutes: 2,
        contrastIds: rescueContrasts.map((c) => c.id),
      });
    } else if (fluencyContent) {
      blocks.push({
        id: 'rescue-fluency',
        kind: 'fluency',
        strand: 'fluency',
        titleEs: 'Lectura rápida',
        subtitleEs: `Lectura en voz alta · ${fluencyContent.title}`,
        targetMinutes: 2,
        contentId: fluencyContent.id,
      });
    }

    return {
      mode: 'rescue_2min',
      stage: projection.stage,
      totalMinutes: blocks.reduce((acc, b) => acc + b.targetMinutes, 0),
      dueCount: allDue.length,
      isReviewBacklogged: allDue.length > 25,
      laggingStrand,
      remainingNewQuota,
      allContentCompleted,
      doneToday,
      blocks,
    };
  }

  const weights = STAGE_STRAND_WEIGHTS[projection.stage];
  const totalMin = effectivePrefs.dailyMinutes;

  // Apply gentle +1 min nudge to the lagging strand
  const rawMinutes: Record<Strand, number> = {
    input: Math.max(2, Math.round(totalMin * weights.input)),
    study: Math.max(3, Math.round(totalMin * weights.study)),
    output: Math.max(2, Math.round(totalMin * weights.output)),
    fluency: Math.max(2, Math.round(totalMin * weights.fluency)),
  };
  rawMinutes[laggingStrand] += 1;

  const isReviewBacklogged = allDue.length > Math.max(20, effectivePrefs.maxNewPerDay * 3);
  const maxSessionCards = Math.max(8, Math.round(rawMinutes.study * 2.5));
  const sessionReviewCards = allDue.slice(0, maxSessionCards);

  const focusContrasts = prioritizeContrasts(playableContrasts, projection.contrasts).slice(0, 2);
  const blocks: SessionBlock[] = [];

  // 1. Ear / HVPT block (omitted cleanly when there are no playable recordings)
  const hasPerception = focusContrasts.length > 0;
  const earMinutes = hasPerception
    ? Math.max(2, Math.min(4, Math.round(rawMinutes.study * 0.4)))
    : 0;
  const reviewMinutes = hasPerception
    ? Math.max(2, rawMinutes.study - earMinutes)
    : rawMinutes.study;

  if (hasPerception) {
    blocks.push({
      id: 'block-perception',
      kind: 'perception',
      strand: 'study',
      titleEs: 'Oído',
      subtitleEs: focusContrasts.map((c) => c.title).join(' · '),
      targetMinutes: earMinutes,
      contrastIds: focusContrasts.map((c) => c.id),
    });
  }

  // 2. Active recall review block (only if there are due cards)
  if (sessionReviewCards.length > 0) {
    blocks.push({
      id: 'block-review',
      kind: 'review',
      strand: 'study',
      titleEs: 'Repaso activo',
      subtitleEs: isReviewBacklogged
        ? `${sessionReviewCards.length} de ${allDue.length} pendientes (tope activo)`
        : `${sessionReviewCards.length} tarjetas pendientes`,
      targetMinutes: reviewMinutes,
      dueCards: sessionReviewCards,
    });
  }

  // 3. Comprehend / Input block (Seed dialogue in A0 / graded or imported story in A1+)
  if (nextInputContent && !isReviewBacklogged) {
    const cov = computeContentCoverage(nextInputContent, projection, pack.edges);
    const candidateNewNodeIds = (nextInputContent.seedNodeIds ?? []).filter((nodeId) => {
      const np = projection.nodes.get(nodeId);
      if (np?.explicitKnownOverride || np?.status === 'known') return false;
      return !projection.cards.has(makeCardKey(nodeId, 'listening_meaning'));
    });
    const suggestedNewNodeIds = candidateNewNodeIds.slice(0, remainingNewQuota);

    let covLabel: string;
    if (allContentCompleted) {
      covLabel = `Relectura · ${cov.knownPct} % conocidas`;
    } else if (cov.band === 'scaffold') {
      covLabel =
        suggestedNewNodeIds.length > 0
          ? `Arranque A0 · ${suggestedNewNodeIds.length} ${suggestedNewNodeIds.length === 1 ? 'palabra nueva' : 'palabras nuevas'}`
          : 'Arranque A0 · escucha guiada';
    } else {
      covLabel = `${cov.knownPct} % conocidas`;
    }

    blocks.push({
      id: 'block-input',
      kind: 'input',
      strand: 'input',
      titleEs: allContentCompleted
        ? 'Relectura'
        : nextInputContent.sourceType === 'seed_dialogue'
          ? 'Comprender'
          : 'Historia nueva',
      subtitleEs: `${nextInputContent.title} · ${covLabel}`,
      targetMinutes: rawMinutes.input,
      contentId: nextInputContent.id,
      suggestedNewNodeIds,
    });
  }

  // 4. Production block (free guided writing with immediate correction)
  // When Comprehend is skipped due to review backlog, produce on an already-completed text.
  const productionContent = isReviewBacklogged ? mostRecentlyCompleted : nextInputContent;
  if (productionContent) {
    blocks.push({
      id: 'block-production',
      kind: 'production',
      strand: 'output',
      titleEs: 'Producir',
      subtitleEs:
        projection.stage === 'A0'
          ? 'Escritura guiada con corrección'
          : 'Respuesta breve con corrección',
      targetMinutes: rawMinutes.output,
      contentId: productionContent.id,
    });
  }

  // 5. Fluency / Read-aloud block
  if (fluencyContent) {
    blocks.push({
      id: 'block-fluency',
      kind: 'fluency',
      strand: 'fluency',
      titleEs: 'Fluidez',
      subtitleEs: `Lectura en voz alta · ${fluencyContent.title}`,
      targetMinutes: rawMinutes.fluency,
      contentId: fluencyContent.id,
    });
  }

  const plannedTotal = blocks.reduce((acc, b) => acc + b.targetMinutes, 0);

  return {
    mode: 'standard',
    stage: projection.stage,
    totalMinutes: plannedTotal,
    dueCount: allDue.length,
    isReviewBacklogged,
    laggingStrand,
    remainingNewQuota,
    allContentCompleted,
    doneToday,
    blocks,
  };
}
