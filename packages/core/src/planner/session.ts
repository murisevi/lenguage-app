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
import { getCardRetrievability } from '../srs/engine.ts';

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
  /** % of tokens either known or actively learning (useful for A0/A1 scaffolding) */
  familiarPct: number;
  unknownNodeIds: NodeId[];
  band: 'fluency' | 'optimal' | 'stretch' | 'scaffold';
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

  let totalLexicalTokens = 0;
  let knownTokens = 0;
  let learningTokens = 0;
  let unknownTokens = 0;
  const unknownSet = new Set<NodeId>();

  for (const sentence of content.sentences) {
    for (const token of sentence.tokens) {
      if (token.isPunctuation || !token.nodeId) continue;
      totalLexicalTokens += 1;

      if (isNodeKnown(token.nodeId)) {
        knownTokens += 1;
      } else if (projection.nodes.get(token.nodeId)?.status === 'learning') {
        learningTokens += 1;
      } else {
        unknownTokens += 1;
        unknownSet.add(token.nodeId);
      }
    }
  }

  const knownPct =
    totalLexicalTokens > 0 ? Math.round((knownTokens / totalLexicalTokens) * 100) : 100;
  const familiarPct =
    totalLexicalTokens > 0
      ? Math.round(((knownTokens + learningTokens) / totalLexicalTokens) * 100)
      : 100;

  let band: ContentCoverageReport['band'];
  if (knownPct >= 99) {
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
}

export interface DailySessionPlan {
  mode: 'standard' | 'rescue_2min';
  stage: LearnerStage;
  totalMinutes: number;
  dueCount: number;
  isReviewBacklogged: boolean;
  laggingStrand: Strand;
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

export function getDueCardsSorted(
  projection: LearnerProjection,
  prefs: LearnerPreferences = DEFAULT_LEARNER_PREFERENCES,
  now: Date = new Date()
): SrsCardState[] {
  const nowMs = now.getTime();
  const due: SrsCardState[] = [];
  for (const card of projection.cards.values()) {
    if (Date.parse(card.dueAt) <= nowMs) {
      due.push(card);
    }
  }
  // Most at-risk (lowest retrievability / oldest due) come first
  return due.sort((a, b) => {
    const rA = getCardRetrievability(a, prefs, now);
    const rB = getCardRetrievability(b, prefs, now);
    if (rA !== rB) return rA - rB;
    return Date.parse(a.dueAt) - Date.parse(b.dueAt);
  });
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
  prefs = DEFAULT_LEARNER_PREFERENCES,
  now = new Date(),
  mode = 'standard',
}: PlanSessionInput): DailySessionPlan {
  const allDue = getDueCardsSorted(projection, prefs, now);
  const weeklyTargets = getWeeklyStrandTargets(projection.stage, prefs.dailyMinutes);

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

  // 2-minute rescue mode: top 8 most urgent cards (or 1 quick contrast if zero cards yet)
  if (mode === 'rescue_2min') {
    const rescueCards = allDue.slice(0, 8);
    const blocks: SessionBlock[] =
      rescueCards.length > 0
        ? [
            {
              id: 'rescue-review',
              kind: 'review',
              strand: 'study',
              titleEs: 'Rescate rápido',
              subtitleEs: `${rescueCards.length} tarjetas prioritarias`,
              targetMinutes: 2,
              dueCards: rescueCards,
            },
          ]
        : [
            {
              id: 'rescue-ear',
              kind: 'perception',
              strand: 'study',
              titleEs: 'Oído rápido',
              subtitleEs: 'Pares mínimos · 2 min',
              targetMinutes: 2,
              contrastIds: prioritizeContrasts(pack.contrasts, projection.contrasts).slice(0, 1).map((c) => c.id),
            },
          ];

    return {
      mode: 'rescue_2min',
      stage: projection.stage,
      totalMinutes: 2,
      dueCount: allDue.length,
      isReviewBacklogged: allDue.length > 25,
      laggingStrand,
      blocks,
    };
  }

  const weights = STAGE_STRAND_WEIGHTS[projection.stage];
  const totalMin = prefs.dailyMinutes;

  // Apply gentle +1 min nudge to the lagging strand
  const rawMinutes: Record<Strand, number> = {
    input: Math.max(2, Math.round(totalMin * weights.input)),
    study: Math.max(3, Math.round(totalMin * weights.study)),
    output: Math.max(2, Math.round(totalMin * weights.output)),
    fluency: Math.max(2, Math.round(totalMin * weights.fluency)),
  };
  rawMinutes[laggingStrand] += 1;

  const isReviewBacklogged = allDue.length > Math.max(20, prefs.maxNewPerDay * 3);
  const maxSessionCards = Math.max(8, Math.round(rawMinutes.study * 2.5));
  const sessionReviewCards = allDue.slice(0, maxSessionCards);

  // Select best next content for Input block
  const allContents = [...pack.seedContents, ...importedContents];
  const unread = allContents.filter((c) => !projection.completedContentIds.has(c.id));
  const completed = allContents.filter((c) => projection.completedContentIds.has(c.id));

  let nextInputContent: ContentItem | undefined;
  if (projection.stage === 'A0') {
    // Cold-start bootstrapper: follow ordered seed dialogues first!
    nextInputContent =
      unread.find((c) => c.sourceType === 'seed_dialogue') ?? unread[0] ?? allContents[0];
  } else {
    // Pick unread content closest to 95–98% coverage sweet spot
    const ranked = unread
      .map((item) => ({
        item,
        cov: computeContentCoverage(item, projection, pack.edges),
      }))
      .sort((a, b) => {
        const distA = Math.abs(a.cov.knownPct - 96.5);
        const distB = Math.abs(b.cov.knownPct - 96.5);
        return distA - distB;
      });
    nextInputContent = ranked[0]?.item ?? allContents[0];
  }

  // Pick a completed content (or the current seed dialogue in A0) for Fluency / Shadowing
  const fluencyContent = completed[completed.length - 1] ?? nextInputContent;
  const focusContrasts = prioritizeContrasts(pack.contrasts, projection.contrasts).slice(0, 2);

  const blocks: SessionBlock[] = [];

  // 1. Ear / HVPT block
  const earMinutes = Math.max(2, Math.min(4, Math.round(rawMinutes.study * 0.4)));
  const reviewMinutes = Math.max(2, rawMinutes.study - earMinutes);

  if (focusContrasts.length > 0) {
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

  // 2. Active recall SRS review block (only if there are due cards)
  if (sessionReviewCards.length > 0) {
    blocks.push({
      id: 'block-review',
      kind: 'review',
      strand: 'study',
      titleEs: 'Repaso activo',
      subtitleEs: isReviewBacklogged
        ? `${sessionReviewCards.length} de ${allDue.length} vencidas (tope activo)`
        : `${sessionReviewCards.length} tarjetas vencidas`,
      targetMinutes: reviewMinutes,
      dueCards: sessionReviewCards,
    });
  }

  // 3. Input block (Seed dialogue in A0 / graded or imported story in A1+)
  if (nextInputContent && !isReviewBacklogged) {
    const cov = computeContentCoverage(nextInputContent, projection, pack.edges);
    const covLabel =
      cov.band === 'scaffold'
        ? `Arranque A0 · ${nextInputContent.seedNodeIds?.length ?? 0} nodos`
        : `${cov.knownPct} % conocidas`;
    blocks.push({
      id: 'block-input',
      kind: 'input',
      strand: 'input',
      titleEs:
        nextInputContent.sourceType === 'seed_dialogue' ? 'Diálogo semilla' : 'Historia nueva',
      subtitleEs: `${nextInputContent.title} · ${covLabel}`,
      targetMinutes: rawMinutes.input,
      contentId: nextInputContent.id,
    });
  }

  // 4. Production block (cloze / guided writing with immediate feedback)
  if (nextInputContent) {
    blocks.push({
      id: 'block-production',
      kind: 'production',
      strand: 'output',
      titleEs: 'Producir',
      subtitleEs:
        projection.stage === 'A0'
          ? 'Hueco con audio y frase guiada'
          : 'Dictado y respuesta breve',
      targetMinutes: rawMinutes.output,
      contentId: nextInputContent.id,
    });
  }

  // 5. Fluency / Shadowing block
  if (fluencyContent) {
    blocks.push({
      id: 'block-fluency',
      kind: 'fluency',
      strand: 'fluency',
      titleEs: 'Fluidez',
      subtitleEs: `Shadowing · ${fluencyContent.title}`,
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
    blocks,
  };
}
