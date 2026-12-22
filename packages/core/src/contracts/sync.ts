import { z } from 'zod';
import type {
  ContentItem,
  LearnerPreferences,
  LearningEvent,
  SyncedPreferences,
  WritingFeedback,
} from '../domain/types.ts';

export const SrsSkillSchema = z.enum(['listening_meaning', 'production_cloze', 'dictation']);

export const SyncedPreferencesSchema = z.object({
  dailyMinutes: z.number().int().min(5).max(180),
  maxNewPerDay: z.number().int().min(0).max(50),
  desiredRetentionReceptive: z.number().min(0.7).max(0.97),
  desiredRetentionProductive: z.number().min(0.7).max(0.97),
  explanationLanguage: z.enum(['es', 'en']),
  weeklyGoalUnit: z.enum(['days', 'minutes']),
  weeklyGoalTarget: z.number().int().min(1).max(1500),
  learningGoal: z.enum(['unset', 'live', 'exam', 'travel', 'curious']),
});

export const LearnerPreferencesSchema = SyncedPreferencesSchema.extend({
  knownStabilityDays: z.number().min(1).max(365),
  productionUnlockDays: z.number().min(0).max(365),
  implicitReviewBoostFactor: z.number().min(0).max(1),
  implicitReviewCooldownHours: z.number().min(0).max(168),
});

/** The server accepts at most this many events per push; clients send larger queues in batches. */
export const MAX_PUSH_EVENTS = 500;
/** Default and maximum page size of `GET /api/sync/pull`. */
export const MAX_PULL_EVENTS = 1000;

export const WritingIssueKindSchema = z.enum(['word_order', 'gender', 'inflection', 'spelling', 'vocabulary', 'naturalness', 'other']);

export const WritingIssueSchema = z.object({
  kind: WritingIssueKindSchema,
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
      hinted: z.boolean().optional(),
    }),
  }),
  BaseEventSchema.extend({
    kind: z.literal('card_suspended'),
    payload: z.object({
      nodeId: z.string().min(1),
      skill: SrsSkillSchema,
      suspended: z.boolean(),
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
      durationMs: z.number().nonnegative().optional(),
    }),
  }),
  BaseEventSchema.extend({
    kind: z.literal('number_drill_attempt'),
    payload: z.object({
      modeId: z.string().min(1).max(80),
      correct: z.boolean(),
      durationMs: z.number().nonnegative(),
      speed: z.number().min(0.5).max(2).optional(),
    }),
  }),
  BaseEventSchema.extend({
    kind: z.literal('preferences_updated'),
    payload: z.object({
      preferences: SyncedPreferencesSchema.partial(),
    }),
  }),
  BaseEventSchema.extend({
    kind: z.literal('session_completed'),
    payload: z.object({
      mode: z.enum(['standard', 'rescue_2min']),
      durationMs: z.number().nonnegative(),
      plannedMinutes: z.number().nonnegative(),
      blocksDone: z.number().int().nonnegative(),
      blocksPlanned: z.number().int().nonnegative(),
    }),
  }),
  BaseEventSchema.extend({
    kind: z.literal('content_completed'),
    payload: z.object({
      contentId: z.string().min(1),
      mode: z.enum(['input', 'fluency', 'shadowing']),
      durationMs: z.number().nonnegative(),
      unitId: z.string().min(1).max(120).optional(),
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
      followUpOf: z.string().min(8).optional(),
      focusKind: WritingIssueKindSchema.optional(),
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
  BaseEventSchema.extend({
    kind: z.literal('course_unit_completed'),
    payload: z.object({
      unitId: z.string().min(1).max(120),
      durationMs: z.number().nonnegative(),
      outcome: z.enum(['completed', 'skipped', 'tested_out']),
      practiceScore: z.number().min(0).max(1).optional(),
      timing: z.literal('active').optional(),
    }),
  }),
  BaseEventSchema.extend({
    kind: z.literal('mission_attempt'),
    payload: z.object({
      missionId: z.string().min(1).max(120),
      variantId: z.string().min(1).max(120),
      phase: z.enum(['baseline', 'practice', 'day7', 'day14']),
      questionId: z.string().min(1).max(120),
      correct: z.boolean(),
      replays: z.number().int().nonnegative(),
      usedTranscript: z.boolean(),
      durationMs: z.number().nonnegative(),
    }),
  }),
  BaseEventSchema.extend({
    kind: z.literal('unit_progress_saved'),
    payload: z.object({
      unitId: z.string().min(1).max(120),
      stepId: z.string().min(1).max(40),
      practiceIdx: z.number().int().nonnegative(),
      practiceResults: z.record(z.string(), z.boolean()).optional(),
      sentenceIdx: z.number().int().nonnegative().optional(),
      heardSentences: z.array(z.number().int().nonnegative()).max(5000).optional(),
      dialogueMs: z.number().nonnegative().optional(),
      draft: z.string().max(2000).optional(),
      activeMs: z.number().nonnegative(),
    }),
  }),
  BaseEventSchema.extend({
    kind: z.literal('production_rewrite'),
    payload: z.object({
      submissionId: z.string().min(8),
      text: z.string().min(1).max(2000),
      matchesCorrection: z.boolean(),
      hintsUsed: z.number().int().min(0).max(3),
      durationMs: z.number().nonnegative().optional(),
    }),
  }),
  BaseEventSchema.extend({
    kind: z.literal('comprehension_check'),
    payload: z.object({
      contentId: z.string().min(1).max(120),
      questionId: z.string().min(1).max(120),
      correct: z.boolean(),
      stage: z.enum(['audio_only', 'second_listen', 'with_text']),
    }),
  }),
  BaseEventSchema.extend({
    kind: z.literal('gist_self_report'),
    payload: z.object({
      contentId: z.string().min(1).max(120),
      understood: z.boolean(),
      unaidedPct: z.number().min(0).max(100),
    }),
  }),
  BaseEventSchema.extend({
    kind: z.literal('sentence_saved'),
    payload: z.object({
      collection: z.string().min(1).max(80),
      contentId: z.string().min(1).max(120),
      sentenceId: z.string().min(1).max(160),
      saved: z.boolean(),
    }),
  }),
  BaseEventSchema.extend({
    kind: z.literal('field_log'),
    payload: z.object({
      situationId: z.string().min(1).max(120),
      heard: z.string().max(600).optional(),
      missing: z.string().max(600).optional(),
      outcome: z.enum(['resolved', 'partial', 'not_resolved']),
    }),
  }),
  BaseEventSchema.extend({
    kind: z.literal('exam_task_attempt'),
    payload: z.object({
      taskId: z.string().min(1).max(120),
      responseText: z.string().max(4000).optional(),
      rubric: z.record(z.string(), z.union([z.literal(0), z.literal(1), z.literal(2)])),
    }),
  }),
  BaseEventSchema.extend({
    kind: z.literal('tutor_observation'),
    payload: z.object({
      taskId: z.string().min(1).max(120),
      noteEs: z.string().min(1).max(2000),
      from: z.string().min(1).max(120),
    }),
  }),
  BaseEventSchema.extend({
    kind: z.literal('content_issue_reported'),
    payload: z.object({
      contentId: z.string().min(1).max(120),
      sentenceId: z.string().max(160).optional(),
      kind: z.enum(['audio_mismatch', 'translation', 'other']),
      note: z.string().max(600).optional(),
    }),
  }),
]);

export const SyncPushRequestSchema = z.object({
  events: z.array(LearningEventSchema).max(MAX_PUSH_EVENTS),
});

export const SyncPushRejectedEventSchema = z.object({
  eventId: z.string(),
  reason: z.string(),
});

export const SyncPushResponseSchema = z.object({
  accepted: z.number().int().nonnegative(),
  duplicates: z.number().int().nonnegative(),
  latestSeq: z.number().int().nonnegative(),
  rejected: z.array(SyncPushRejectedEventSchema).optional(),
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
  inferredLemma: z.boolean().optional(),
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
  reductionNoteEs: z.string().max(400).optional(),
  essentialNodeIds: z.array(z.string()).optional(),
  tokens: z.array(ContentTokenSchema),
});

const GistQuestionSchema = z.object({
  id: z.string().min(1).max(120),
  promptEs: z.string().min(1).max(400),
  options: z.array(z.string().min(1).max(240)).min(2).max(6),
  correctIndex: z.number().int().nonnegative(),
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
  gistQuestions: z.array(GistQuestionSchema).max(20).optional(),
  seriesId: z.string().max(120).optional(),
  episodeNumber: z.number().int().positive().optional(),
  sourceUrl: z.string().max(2000).optional(),
  createdAt: z.string().optional(),
  updatedAt: z.string().optional(),
  audioMediaId: z.string().max(120).optional(),
  audioMimeType: z.string().max(120).optional(),
  durationMs: z.number().nonnegative().optional(),
  timingSource: z.enum(['estimated', 'tapped', 'aligned', 'subtitles']).optional(),
});

export const SaveImportedContentRequestSchema = z.object({
  content: ContentItemSchema,
  /** The learner restored this text from a backup: it comes back even if it was deleted before. */
  restore: z.boolean().optional(),
});

/** A deleted imported text, kept so every other device removes its copy too. */
export const DeletedContentSchema = z.object({
  contentId: z.string().min(1).max(120),
  deletedAt: z.string().datetime({ offset: true }),
});
export type DeletedContent = z.infer<typeof DeletedContentSchema>;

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

export const TranslateRequestSchema = z.object({
  languageId: z.string().min(2),
  targetLanguage: z.enum(['es', 'en']).default('es'),
  sentences: z.array(z.string().min(1).max(1000)).min(1).max(100),
});

export const TranslateResponseSchema = z.object({
  translations: z.array(z.string().max(1500)),
  provider: FeedbackProviderSchema,
});

export type SyncPushRequest = z.infer<typeof SyncPushRequestSchema>;
export type SyncPushRejectedEvent = z.infer<typeof SyncPushRejectedEventSchema>;
export type SyncPushResponse = z.infer<typeof SyncPushResponseSchema>;
export type SyncPullResponse = z.infer<typeof SyncPullResponseSchema>;
export type WritingFeedbackRequest = z.input<typeof WritingFeedbackRequestSchema>;
export type ParsedWritingFeedbackRequest = z.infer<typeof WritingFeedbackRequestSchema>;
export type WritingFeedbackResponse = WritingFeedback;
export type TutorExplainRequest = z.input<typeof TutorExplainRequestSchema>;
export type ParsedTutorExplainRequest = z.infer<typeof TutorExplainRequestSchema>;
export type TutorExplanation = z.infer<typeof TutorExplanationSchema>;
export type TranslateRequest = z.input<typeof TranslateRequestSchema>;
export type ParsedTranslateRequest = z.infer<typeof TranslateRequestSchema>;
export type TranslateResponse = z.infer<typeof TranslateResponseSchema>;
export type ImportUrlRequest = z.infer<typeof ImportUrlRequestSchema>;
export type ImportUrlResponse = z.infer<typeof ImportUrlResponseSchema>;

// Compile-time guards: the Zod schemas must stay in step with the domain interfaces.
type Assert<T extends true> = T;
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
export type _WritingFeedbackInSync = Assert<Same<z.infer<typeof WritingFeedbackSchema>, WritingFeedback>>;
export type _ContentItemFits = Assert<z.infer<typeof ContentItemSchema> extends ContentItem ? true : false>;
export type _LearningEventInSync = Assert<Same<z.infer<typeof LearningEventSchema>, LearningEvent>>;
export type _SyncedPreferencesInSync = Assert<Same<z.infer<typeof SyncedPreferencesSchema>, SyncedPreferences>>;
export type _LearnerPreferencesInSync = Assert<Same<z.infer<typeof LearnerPreferencesSchema>, LearnerPreferences>>;
