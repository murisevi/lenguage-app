import { z } from 'zod';
import type { ContentItem, WritingFeedback } from '../domain/types.ts';

export const SrsSkillSchema = z.enum(['listening_meaning', 'production_cloze', 'dictation']);

/** The server accepts at most this many events per push; clients send larger queues in batches. */
export const MAX_PUSH_EVENTS = 500;
/** Default and maximum page size of `GET /api/sync/pull`. */
export const MAX_PULL_EVENTS = 1000;

export const WritingIssueSchema = z.object({
  kind: z.enum(['word_order', 'gender', 'inflection', 'spelling', 'vocabulary', 'naturalness', 'other']),
  original: z.string().max(400),
  correction: z.string().max(400),
  noteEs: z.string().max(600),
});

export const FeedbackProviderSchema = z.enum(['gemini', 'anthropic', 'openai', 'local_heuristic']);

export const WritingFeedbackSchema = z.object({
  correctedText: z.string().max(4000),
  naturalAlternative: z.string().max(4000).optional(),
  explanation: z.string().max(2000),
  isCorrect: z.boolean(),
  issues: z.array(WritingIssueSchema).max(12),
  reinforceNodeIds: z.array(z.string().min(1)).max(12),
  grammarNoteIds: z.array(z.string().min(1)).max(12),
  provider: FeedbackProviderSchema,
});

const BaseEventSchema = z.object({
  eventId: z.string().min(8),
  userId: z.string().min(1),
  languageId: z.string().min(2),
  deviceId: z.string().min(2),
  createdAt: z.string().datetime({ offset: true }),
  seqServer: z.number().int().positive().optional(),
});

export const LearningEventSchema = z.discriminatedUnion('kind', [
  BaseEventSchema.extend({
    kind: z.literal('card_enrolled'),
    payload: z.object({
      nodeId: z.string().min(1),
      skill: SrsSkillSchema,
      source: z.enum(['seed', 'lookup', 'auto_unlock', 'import', 'feedback']),
    }),
  }),
  BaseEventSchema.extend({
    kind: z.literal('recall_review'),
    payload: z.object({
      nodeId: z.string().min(1),
      skill: SrsSkillSchema,
      passed: z.boolean(),
      latencyMs: z.number().nonnegative(),
      replays: z.number().int().nonnegative(),
      contentId: z.string().optional(),
      sentenceId: z.string().optional(),
    }),
  }),
  BaseEventSchema.extend({
    kind: z.literal('implicit_exposure'),
    payload: z.object({
      nodeId: z.string().min(1),
      contentId: z.string().min(1),
      sentenceId: z.string().optional(),
      mode: z.enum(['listen', 'read']),
      lookedUp: z.boolean(),
    }),
  }),
  BaseEventSchema.extend({
    kind: z.literal('node_lookup'),
    payload: z.object({
      nodeId: z.string().min(1),
      contentId: z.string().min(1),
      sentenceId: z.string().optional(),
      addedToSrs: z.boolean(),
    }),
  }),
  BaseEventSchema.extend({
    kind: z.literal('node_marked_known'),
    payload: z.object({
      nodeId: z.string().min(1),
      known: z.boolean(),
    }),
  }),
  BaseEventSchema.extend({
    kind: z.literal('perception_trial'),
    payload: z.object({
      contrastId: z.string().min(1),
      pairId: z.string().min(1),
      speakerId: z.string().min(1),
      correct: z.boolean(),
      latencyMs: z.number().nonnegative(),
    }),
  }),
  BaseEventSchema.extend({
    kind: z.literal('dictation_attempt'),
    payload: z.object({
      sentenceId: z.string().min(1),
      mode: z.enum(['gap', 'sentence']),
      correct: z.boolean(),
    }),
  }),
  BaseEventSchema.extend({
    kind: z.literal('content_completed'),
    payload: z.object({
      contentId: z.string().min(1),
      mode: z.enum(['input', 'fluency', 'shadowing']),
      durationMs: z.number().nonnegative(),
    }),
  }),
  BaseEventSchema.extend({
    kind: z.literal('production_submission'),
    payload: z.object({
      contentId: z.string().optional(),
      prompt: z.string().min(1),
      responseText: z.string().min(1),
      durationMs: z.number().nonnegative(),
      feedbackText: z.string().optional(),
    }),
  }),
  BaseEventSchema.extend({
    kind: z.literal('production_feedback'),
    payload: z.object({
      submissionId: z.string().min(8),
      feedback: WritingFeedbackSchema,
    }),
  }),
  BaseEventSchema.extend({
    kind: z.literal('node_annotated'),
    payload: z.object({
      nodeId: z.string().min(1),
      display: z.string().min(1).max(120),
      glossEs: z.string().min(1).max(300),
    }),
  }),
  BaseEventSchema.extend({
    kind: z.literal('external_input'),
    payload: z.object({
      minutes: z.number().positive(),
      modality: z.enum(['listening', 'reading', 'speaking', 'class']),
      sourceLabel: z.string().min(1),
    }),
  }),
]);

export const SyncPushRequestSchema = z.object({
  events: z.array(LearningEventSchema).max(MAX_PUSH_EVENTS),
});

export const SyncPushResponseSchema = z.object({
  accepted: z.number().int().nonnegative(),
  duplicates: z.number().int().nonnegative(),
  latestSeq: z.number().int().nonnegative(),
});

export const SyncPullResponseSchema = z.object({
  events: z.array(LearningEventSchema),
  /** Cursor for the next pull: the last returned event when `hasMore`, otherwise the newest event. */
  latestSeq: z.number().int().nonnegative(),
  hasMore: z.boolean().optional(),
});

// ============================================================================
// Imported content
// ============================================================================

const ContentTokenSchema = z.object({
  surface: z.string(),
  nodeId: z.string().optional(),
  mweIds: z.array(z.string()).optional(),
  isPunctuation: z.boolean().optional(),
  isNonLexical: z.boolean().optional(),
  startMs: z.number().nonnegative().optional(),
  endMs: z.number().nonnegative().optional(),
});

const ContentSentenceSchema = z.object({
  id: z.string().min(1),
  idx: z.number().int().nonnegative(),
  text: z.string(),
  translationEs: z.string(),
  audioUrl: z.string().optional(),
  slowAudioUrl: z.string().optional(),
  startMs: z.number().nonnegative().optional(),
  endMs: z.number().nonnegative().optional(),
  tokens: z.array(ContentTokenSchema),
});

export const ContentItemSchema = z.object({
  id: z.string().min(1).max(120),
  languageId: z.string().min(2),
  sourceType: z.enum(['seed_dialogue', 'graded_story', 'imported_article', 'imported_podcast']),
  title: z.string().min(1).max(300),
  subtitleEs: z.string().max(300),
  levelBand: z.enum(['A0', 'A1', 'A2', 'B1', 'B2', 'C1']),
  estimatedMinutes: z.number().nonnegative(),
  seedNodeIds: z.array(z.string()).optional(),
  sentences: z.array(ContentSentenceSchema).max(5000),
  reflectionPromptEs: z.string().optional(),
  sourceUrl: z.string().max(2000).optional(),
  createdAt: z.string().optional(),
  updatedAt: z.string().optional(),
  audioMediaId: z.string().max(120).optional(),
  audioMimeType: z.string().max(120).optional(),
  durationMs: z.number().nonnegative().optional(),
  timingSource: z.enum(['estimated', 'tapped', 'aligned']).optional(),
});

export const SaveImportedContentRequestSchema = z.object({ content: ContentItemSchema });

export const ImportUrlRequestSchema = z.object({
  url: z.string().url().max(2000),
});

export const ImportUrlResponseSchema = z.object({
  url: z.string(),
  title: z.string(),
  siteName: z.string().optional(),
  text: z.string(),
  paragraphs: z.number().int().nonnegative(),
});

/** Media ids are generated by clients; keep them URL- and filename-safe. */
export const MediaIdSchema = z.string().regex(/^[A-Za-z0-9_-]{8,120}$/);
export const MAX_MEDIA_BYTES = 40 * 1024 * 1024;

// ============================================================================
// Writing feedback and contextual tutor
// ============================================================================

export const WritingFeedbackRequestSchema = z.object({
  languageId: z.string().min(2),
  explanationLanguage: z.enum(['es', 'en']).default('es'),
  prompt: z.string().min(1).max(1000),
  contextText: z.string().max(6000).optional(),
  learnerResponse: z.string().min(1).max(2000),
});

/** Kept for clients that still call the original `/api/ai/feedback` route. */
export const WritingFeedbackResponseSchema = WritingFeedbackSchema;

export const TutorExplainRequestSchema = z.object({
  languageId: z.string().min(2),
  explanationLanguage: z.enum(['es', 'en']).default('es'),
  sentence: z.string().min(1).max(1000),
  translationEs: z.string().max(1000).optional(),
  focus: z.string().min(1).max(200),
  focusNodeId: z.string().max(200).optional(),
  question: z.string().max(500).optional(),
});

export const TutorExplanationSchema = z.object({
  focus: z.string(),
  structure: z.string().max(200).optional(),
  explanation: z.string().max(2500),
  grammarNoteIds: z.array(z.string()).max(8),
  examples: z.array(z.object({ target: z.string(), translationEs: z.string() })).max(4),
  provider: FeedbackProviderSchema,
});

export type SyncPushRequest = z.infer<typeof SyncPushRequestSchema>;
export type SyncPushResponse = z.infer<typeof SyncPushResponseSchema>;
export type SyncPullResponse = z.infer<typeof SyncPullResponseSchema>;
export type WritingFeedbackRequest = z.input<typeof WritingFeedbackRequestSchema>;
export type ParsedWritingFeedbackRequest = z.infer<typeof WritingFeedbackRequestSchema>;
export type WritingFeedbackResponse = WritingFeedback;
export type TutorExplainRequest = z.input<typeof TutorExplainRequestSchema>;
export type ParsedTutorExplainRequest = z.infer<typeof TutorExplainRequestSchema>;
export type TutorExplanation = z.infer<typeof TutorExplanationSchema>;
export type ImportUrlRequest = z.infer<typeof ImportUrlRequestSchema>;
export type ImportUrlResponse = z.infer<typeof ImportUrlResponseSchema>;

// Compile-time guards: the Zod schemas must stay in step with the domain interfaces.
type Assert<T extends true> = T;
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
export type _WritingFeedbackInSync = Assert<Same<z.infer<typeof WritingFeedbackSchema>, WritingFeedback>>;
export type _ContentItemFits = Assert<z.infer<typeof ContentItemSchema> extends ContentItem ? true : false>;
