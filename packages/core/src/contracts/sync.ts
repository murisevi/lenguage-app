import { z } from 'zod';

export const SrsSkillSchema = z.enum(['listening_meaning', 'production_cloze', 'dictation']);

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
      source: z.enum(['seed', 'lookup', 'auto_unlock', 'import']),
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
    kind: z.literal('external_input'),
    payload: z.object({
      minutes: z.number().positive(),
      modality: z.enum(['listening', 'reading', 'speaking', 'class']),
      sourceLabel: z.string().min(1),
    }),
  }),
]);

export const SyncPushRequestSchema = z.object({
  events: z.array(LearningEventSchema).max(500),
});

export const SyncPushResponseSchema = z.object({
  accepted: z.number().int().nonnegative(),
  duplicates: z.number().int().nonnegative(),
  latestSeq: z.number().int().nonnegative(),
});

export const SyncPullResponseSchema = z.object({
  events: z.array(LearningEventSchema),
  latestSeq: z.number().int().nonnegative(),
});

export const WritingFeedbackRequestSchema = z.object({
  languageId: z.string().min(2),
  explanationLanguage: z.enum(['es', 'en']).default('es'),
  prompt: z.string().min(1),
  contextText: z.string().optional(),
  learnerResponse: z.string().min(1).max(2000),
});

export const WritingFeedbackResponseSchema = z.object({
  correctedText: z.string(),
  naturalAlternative: z.string().optional(),
  explanation: z.string(),
  provider: z.enum(['gemini', 'anthropic', 'openai', 'local_heuristic']),
});

export type SyncPushRequest = z.infer<typeof SyncPushRequestSchema>;
export type SyncPushResponse = z.infer<typeof SyncPushResponseSchema>;
export type SyncPullResponse = z.infer<typeof SyncPullResponseSchema>;
export type WritingFeedbackRequest = z.infer<typeof WritingFeedbackRequestSchema>;
export type WritingFeedbackResponse = z.infer<typeof WritingFeedbackResponseSchema>;
