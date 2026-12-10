import type {
  ContentId,
  ContentItem,
  ContentSentence,
  KnowledgeNode,
  LearningEvent,
  NodeEdge,
  NodeEdgeRelation,
  NodeId,
} from '../domain/types.ts';

export interface FirstSeenSentence {
  contentId: ContentId;
  sentenceId: string;
  text: string;
  surface: string;
}

export interface RelatedNodeRef {
  nodeId: NodeId;
  relation: NodeEdgeRelation;
  noteEs?: string;
}

export interface NodeContextView {
  firstSeen?: FirstSeenSentence;
  related: RelatedNodeRef[];
  confusables: NodeId[];
}

export interface ConfusableDrillItem {
  sentence: string;
  fullSentence: string;
  translationEs: string;
  contentId: ContentId;
  sentenceId: string;
  answer: NodeId;
  options: NodeId[];
}

function tokenMatchesNode(token: { nodeId?: NodeId; mweIds?: NodeId[] }, nodeId: NodeId): boolean {
  return token.nodeId === nodeId || Boolean(token.mweIds?.includes(nodeId));
}

function findSurfaceInSentence(sentence: ContentSentence, nodeId: NodeId): string | undefined {
  const matched = sentence.tokens.filter((t) => tokenMatchesNode(t, nodeId));
  if (matched.length === 0) return undefined;
  return matched.map((t) => t.surface).join(' ');
}

/**
 * Computes the origin sentence where the learner first encountered `nodeId`,
 * plus its related and confusable nodes from the language pack graph.
 */
export function nodeContext(
  nodeId: NodeId,
  events: readonly LearningEvent[],
  contents: readonly ContentItem[],
  edges: readonly NodeEdge[]
): NodeContextView {
  const contentById = new Map<ContentId, ContentItem>(contents.map((c) => [c.id, c]));

  // 1. Find earliest encounter from learner events (chronological order).
  const sorted = [...events].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  let firstSeen: FirstSeenSentence | undefined;

  for (const event of sorted) {
    if (event.kind === 'node_lookup' && event.payload.nodeId === nodeId && event.payload.contentId) {
      const content = contentById.get(event.payload.contentId);
      if (!content) continue;
      const sentence = event.payload.sentenceId
        ? content.sentences.find((s) => s.id === event.payload.sentenceId)
        : content.sentences.find((s) => s.tokens.some((t) => tokenMatchesNode(t, nodeId)));
      if (!sentence) continue;
      const surface = findSurfaceInSentence(sentence, nodeId) ?? sentence.text;
      firstSeen = {
        contentId: content.id,
        sentenceId: sentence.id,
        text: sentence.text,
        surface,
      };
      break;
    }
    if (event.kind === 'implicit_exposure' && event.payload.nodeId === nodeId) {
      const content = contentById.get(event.payload.contentId);
      if (!content) continue;
      const sentence = event.payload.sentenceId
        ? content.sentences.find((s) => s.id === event.payload.sentenceId)
        : content.sentences.find((s) => s.tokens.some((t) => tokenMatchesNode(t, nodeId)));
      if (!sentence) continue;
      const surface = findSurfaceInSentence(sentence, nodeId) ?? sentence.text;
      firstSeen = {
        contentId: content.id,
        sentenceId: sentence.id,
        text: sentence.text,
        surface,
      };
      break;
    }
  }

  // Fallback to the first sentence in the library/course if no event recorded it yet.
  if (!firstSeen) {
    outer: for (const content of contents) {
      for (const sentence of content.sentences) {
        const surface = findSurfaceInSentence(sentence, nodeId);
        if (surface) {
          firstSeen = {
            contentId: content.id,
            sentenceId: sentence.id,
            text: sentence.text,
            surface,
          };
          break outer;
        }
      }
    }
  }

  // 2. Partition graph edges into related vs confusable nodes.
  const related: RelatedNodeRef[] = [];
  const relatedSeen = new Set<string>();
  const confusables: NodeId[] = [];
  const confusableSeen = new Set<NodeId>();

  for (const edge of edges) {
    if (edge.sourceId !== nodeId && edge.targetId !== nodeId) continue;
    const otherId = edge.sourceId === nodeId ? edge.targetId : edge.sourceId;
    if (edge.relation === 'confuses_with') {
      if (!confusableSeen.has(otherId)) {
        confusableSeen.add(otherId);
        confusables.push(otherId);
      }
    } else {
      const key = `${otherId}|${edge.relation}`;
      if (!relatedSeen.has(key)) {
        relatedSeen.add(key);
        related.push({ nodeId: otherId, relation: edge.relation, noteEs: edge.noteEs });
      }
    }
  }

  return { firstSeen, related, confusables };
}

function maskTargetInSentence(sentence: ContentSentence, targetNodeId: NodeId): string {
  const parts: string[] = [];
  let inMask = false;
  for (let i = 0; i < sentence.tokens.length; i += 1) {
    const token = sentence.tokens[i]!;
    const prev = i > 0 ? sentence.tokens[i - 1] : undefined;
    const matches = tokenMatchesNode(token, targetNodeId);
    const needsSpace =
      parts.length > 0 &&
      !token.isPunctuation &&
      prev?.surface !== '(' &&
      prev?.surface !== '«' &&
      prev?.surface !== '"';
    if (matches) {
      if (!inMask) {
        if (needsSpace) parts.push(' ');
        parts.push('_____');
        inMask = true;
      }
    } else {
      inMask = false;
      if (needsSpace) parts.push(' ');
      parts.push(token.surface);
    }
  }
  return parts.join('');
}

function maskSurfaceInText(text: string, node: KnowledgeNode): string | null {
  const candidates = [...(node.surfaceForms ?? []), node.display]
    .map((s) => s.trim())
    .filter(Boolean)
    .sort((x, y) => y.length - x.length);
  for (const form of candidates) {
    const escaped = form.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, 'iu');
    if (re.test(text)) {
      return text.replace(re, '_____');
    }
  }
  return null;
}

/**
 * Builds a minimal fill-in-the-blank drill distinguishing two confusable words `a` and `b`
 * from real sentences in `contents`, falling back to `node.exampleSentence` when provided.
 */
export function buildConfusableDrill(
  a: NodeId,
  b: NodeId,
  contents: readonly ContentItem[],
  nodes?: readonly KnowledgeNode[]
): ConfusableDrillItem[] {
  const seenTexts = new Set<string>();
  const itemsA: ConfusableDrillItem[] = [];
  const itemsB: ConfusableDrillItem[] = [];

  for (const content of contents) {
    for (const sentence of content.sentences) {
      if (seenTexts.has(sentence.text)) continue;
      const hasA = sentence.tokens.some((t) => tokenMatchesNode(t, a));
      const hasB = sentence.tokens.some((t) => tokenMatchesNode(t, b));
      if (hasA === hasB) continue; // neither or both
      seenTexts.add(sentence.text);
      const answer = hasA ? a : b;
      const masked = maskTargetInSentence(sentence, answer);
      const item: ConfusableDrillItem = {
        sentence: masked,
        fullSentence: sentence.text,
        translationEs: sentence.translationEs,
        contentId: content.id,
        sentenceId: sentence.id,
        answer,
        options: [a, b],
      };
      if (hasA) itemsA.push(item);
      else itemsB.push(item);
    }
  }

  if (nodes) {
    for (const [targetId, bucket] of [[a, itemsA], [b, itemsB]] as const) {
      if (bucket.length > 0) continue;
      const node = nodes.find((n) => n.id === targetId);
      if (!node?.exampleSentence || seenTexts.has(node.exampleSentence)) continue;
      const masked = maskSurfaceInText(node.exampleSentence, node);
      if (!masked) continue;
      seenTexts.add(node.exampleSentence);
      bucket.push({
        sentence: masked,
        fullSentence: node.exampleSentence,
        translationEs: node.exampleTranslationEs ?? node.glossEs,
        contentId: `example:${node.id}`,
        sentenceId: `example:${node.id}`,
        answer: targetId,
        options: [a, b],
      });
    }
  }

  // Interleave items from A and B so the learner contrasts both.
  const result: ConfusableDrillItem[] = [];
  const max = Math.max(itemsA.length, itemsB.length);
  for (let i = 0; i < max; i += 1) {
    if (i < itemsA.length) result.push(itemsA[i]!);
    if (i < itemsB.length) result.push(itemsB[i]!);
  }
  return result;
}
