export type LanguageId = string; // e.g. 'da-DK', 'de-DE', 'ja-JP'
export type UserId = string;
export type DeviceId = string;
export type NodeId = string;
export type ContentId = string;
export type EventId = string;

export type KnowledgeNodeKind = 'lemma' | 'mwe' | 'grammar' | 'contrast';
export type CefrBand = 'A0' | 'A1' | 'A2' | 'B1' | 'B2' | 'C1';
export type LearnerStage = 'A0' | 'A1' | 'A2_B1' | 'B2_PLUS';
export type Strand = 'input' | 'study' | 'output' | 'fluency';

export type SrsSkill = 'listening_meaning' | 'production_cloze' | 'dictation';

export interface OrthographyHint {
  symbol: string;
  noteEs: string;
}

export interface KnowledgeNode {
  id: NodeId;
  languageId: LanguageId;
  kind: KnowledgeNodeKind;
  /** Stable external authority key, e.g. COR.29645 for Danish lemmas */
  canonicalKey: string;
  display: string;
  audioUrl?: string;
  /** Inflected/surface variants matched deterministically by the tokenizer */
  surfaceForms?: string[];
  ipa?: string;
  glossEs: string;
  glossEn?: string;
  partOfSpeech?: string;
  gender?: string;
  frequencyRank?: number;
  cefrBand?: CefrBand;
  orthographyHints?: OrthographyHint[];
  grammarNoteId?: string;
  exampleSentence?: string;
  exampleTranslationEs?: string;
}

export type NodeEdgeRelation =
  | 'inflection_of'
  | 'compound_of'
  | 'contains'
  | 'confuses_with'
  | 'requires';

export interface NodeEdge {
  sourceId: NodeId;
  targetId: NodeId;
  relation: NodeEdgeRelation;
  noteEs?: string;
}

export interface GrammarNote {
  id: string;
  languageId: LanguageId;
  titleEs: string;
  summaryEs: string;
  examples: { target: string; translationEs: string; highlight?: string }[];
  cefrBand: CefrBand;
}

export interface ContentToken {
  surface: string;
  nodeId?: NodeId;
  mweIds?: NodeId[];
  isPunctuation?: boolean;
  /** Proper names and figures are shown and clickable but excluded from lexical coverage. */
  isNonLexical?: boolean;
  startMs?: number;
  endMs?: number;
}

export interface ContentSentence {
  id: string;
  idx: number;
  text: string;
  translationEs: string;
  audioUrl?: string;
  slowAudioUrl?: string;
  /** Sentence boundaries inside the content-level recording (imported audio). */
  startMs?: number;
  endMs?: number;
  tokens: ContentToken[];
}

/** How the sentence boundaries of an imported recording were obtained. */
export type SentenceTimingSource = 'estimated' | 'tapped' | 'aligned';

export type ContentSourceType =
  | 'seed_dialogue'
  | 'graded_story'
  | 'imported_article'
  | 'imported_podcast';

export interface ContentItem {
  id: ContentId;
  languageId: LanguageId;
  sourceType: ContentSourceType;
  title: string;
  subtitleEs: string;
  levelBand: CefrBand;
  estimatedMinutes: number;
  /** Nodes introduced by this unit during A0/A1 scaffolding */
  seedNodeIds?: NodeId[];
  sentences: ContentSentence[];
  reflectionPromptEs?: string;
  sourceUrl?: string;
  createdAt?: string;
  /** Last edit of an imported item; the newest copy wins when devices sync. */
  updatedAt?: string;
  /** One recording for the whole item (imported podcast), stored as synced media. */
  audioMediaId?: string;
  audioMimeType?: string;
  durationMs?: number;
  timingSource?: SentenceTimingSource;
}

export interface MinimalPairWord {
  text: string;
  ipa: string;
  glossEs: string;
  nodeId?: NodeId;
  audioUrl?: string;
}

export interface MinimalPairSpeakerClip {
  speakerId: string;
  speakerName: string;
  isNative: boolean;
  audioUrlA?: string;
  audioUrlB?: string;
}

export interface MinimalPairItem {
  id: string;
  contrastId: string;
  wordA: MinimalPairWord;
  wordB: MinimalPairWord;
  speakers: MinimalPairSpeakerClip[];
}

export interface PhonologicalContrast {
  id: string;
  languageId: LanguageId;
  title: string;
  symbol: string;
  descriptionEs: string;
  articulationTipEs: string;
  pairs: MinimalPairItem[];
}

// ============================================================================
// Event Sourcing: Immutable Append-Only Learning Events
// ============================================================================

export interface BaseLearningEvent {
  eventId: EventId;
  userId: UserId;
  languageId: LanguageId;
  deviceId: DeviceId;
  createdAt: string; // ISO-8601 UTC
  seqServer?: number;
}

export type CardEnrollmentSource = 'seed' | 'lookup' | 'auto_unlock' | 'import' | 'feedback';

export interface CardEnrolledEvent extends BaseLearningEvent {
  kind: 'card_enrolled';
  payload: {
    nodeId: NodeId;
    skill: SrsSkill;
    source: CardEnrollmentSource;
  };
}

export interface RecallReviewEvent extends BaseLearningEvent {
  kind: 'recall_review';
  payload: {
    nodeId: NodeId;
    skill: SrsSkill;
    passed: boolean;
    latencyMs: number;
    replays: number;
    contentId?: ContentId;
    sentenceId?: string;
  };
}

export interface ImplicitExposureEvent extends BaseLearningEvent {
  kind: 'implicit_exposure';
  payload: {
    nodeId: NodeId;
    contentId: ContentId;
    sentenceId?: string;
    mode: 'listen' | 'read';
    lookedUp: boolean;
  };
}

export interface NodeLookupEvent extends BaseLearningEvent {
  kind: 'node_lookup';
  payload: {
    nodeId: NodeId;
    contentId: ContentId;
    sentenceId?: string;
    /** Inspecting a word NEVER auto-penalizes; user explicitly chooses whether to enroll */
    addedToSrs: boolean;
  };
}

export interface NodeMarkedKnownEvent extends BaseLearningEvent {
  kind: 'node_marked_known';
  payload: {
    nodeId: NodeId;
    known: boolean;
  };
}

export interface PerceptionTrialEvent extends BaseLearningEvent {
  kind: 'perception_trial';
  payload: {
    contrastId: string;
    pairId: string;
    speakerId: string;
    correct: boolean;
    latencyMs: number;
  };
}

export interface ContentCompletedEvent extends BaseLearningEvent {
  kind: 'content_completed';
  payload: {
    contentId: ContentId;
    mode: 'input' | 'fluency' | 'shadowing';
    durationMs: number;
  };
}

export interface DictationAttemptEvent extends BaseLearningEvent {
  kind: 'dictation_attempt';
  payload: { sentenceId: string; mode: 'gap' | 'sentence'; correct: boolean };
}

export interface ProductionSubmissionEvent extends BaseLearningEvent {
  kind: 'production_submission';
  payload: {
    contentId?: ContentId;
    prompt: string;
    responseText: string;
    durationMs: number;
    /** Plain-text feedback stored by clients before structured feedback existed. */
    feedbackText?: string;
  };
}

export type WritingIssueKind =
  | 'word_order'
  | 'gender'
  | 'inflection'
  | 'spelling'
  | 'vocabulary'
  | 'naturalness'
  | 'other';

export interface WritingIssue {
  kind: WritingIssueKind;
  original: string;
  correction: string;
  noteEs: string;
}

export type FeedbackProvider = 'gemini' | 'anthropic' | 'openai' | 'local_heuristic';

export interface WritingFeedback {
  correctedText: string;
  naturalAlternative?: string;
  /** Short explanation in the learner's explanation language. */
  explanation: string;
  isCorrect: boolean;
  issues: WritingIssue[];
  /** Pack nodes involved in the corrections, offered for explicit reinforcement. */
  reinforceNodeIds: NodeId[];
  grammarNoteIds: string[];
  provider: FeedbackProvider;
}

/** Feedback arrives as its own event so a submission written offline can be corrected later. */
export interface ProductionFeedbackEvent extends BaseLearningEvent {
  kind: 'production_feedback';
  payload: {
    submissionId: EventId;
    feedback: WritingFeedback;
  };
}

/** Learner-provided meaning for a word outside the pack lexicon (imported texts). */
export interface NodeAnnotatedEvent extends BaseLearningEvent {
  kind: 'node_annotated';
  payload: {
    nodeId: NodeId;
    display: string;
    glossEs: string;
  };
}

export interface ExternalInputEvent extends BaseLearningEvent {
  kind: 'external_input';
  payload: {
    minutes: number;
    modality: 'listening' | 'reading' | 'speaking' | 'class';
    sourceLabel: string;
  };
}

export type LearningEvent =
  | CardEnrolledEvent
  | RecallReviewEvent
  | ImplicitExposureEvent
  | NodeLookupEvent
  | NodeMarkedKnownEvent
  | PerceptionTrialEvent
  | DictationAttemptEvent
  | ContentCompletedEvent
  | ProductionSubmissionEvent
  | ProductionFeedbackEvent
  | NodeAnnotatedEvent
  | ExternalInputEvent;

// ============================================================================
// Learner Preferences & Projections
// ============================================================================

export interface LearnerPreferences {
  dailyMinutes: number;
  desiredRetentionReceptive: number;
  desiredRetentionProductive: number;
  maxNewPerDay: number;
  knownStabilityDays: number;
  productionUnlockDays: number;
  implicitReviewBoostFactor: number;
  implicitReviewCooldownHours: number;
  explanationLanguage: 'es' | 'en';
}

export const DEFAULT_LEARNER_PREFERENCES: LearnerPreferences = {
  dailyMinutes: 20,
  desiredRetentionReceptive: 0.85,
  desiredRetentionProductive: 0.9,
  maxNewPerDay: 8,
  knownStabilityDays: 21,
  productionUnlockDays: 5,
  implicitReviewBoostFactor: 0.3,
  implicitReviewCooldownHours: 4,
  explanationLanguage: 'es',
};

export type CardKey = `${NodeId}::${SrsSkill}`;

export interface SrsCardState {
  key: CardKey;
  nodeId: NodeId;
  skill: SrsSkill;
  dueAt: string;
  stability: number;
  difficulty: number;
  elapsedDays: number;
  scheduledDays: number;
  reps: number;
  lapses: number;
  learningSteps: number;
  /** FSRS state: 0=New, 1=Learning, 2=Review, 3=Relearning */
  state: number;
  lastReviewAt?: string;
  lastImplicitAt?: string;
  implicitBoosts: number;
}

export type NodeMasteryStatus = 'unseen' | 'learning' | 'known';

export interface NodeProgress {
  nodeId: NodeId;
  status: NodeMasteryStatus;
  explicitKnownOverride: boolean;
  exposures: number;
  lookups: number;
  receptiveStability: number;
  productiveStability: number;
}

export interface ContrastStats {
  contrastId: string;
  attempts: number;
  correct: number;
  accuracy: number;
  averageLatencyMs?: number;
  lastAttemptAt?: string;
}

export interface LearnerProjection {
  cards: Map<CardKey, SrsCardState>;
  nodes: Map<NodeId, NodeProgress>;
  contrasts: Map<string, ContrastStats>;
  completedContentIds: Set<ContentId>;
  weeklyMinutesByStrand: Record<Strand, number>;
  monthlyMinutesInApp: number;
  monthlyMinutesExternal: number;
  totalReviews: number;
  passedReviews: number;
  observedRetention: number | null;
  knownCount: number;
  learningCount: number;
  stage: LearnerStage;
  newEnrolledToday: number;
  /** Newest first. */
  productionSubmissions: ProductionSubmissionView[];
  /** Learner glosses for words outside the pack lexicon, latest annotation wins. */
  customNodes: Map<NodeId, { display: string; glossEs: string }>;
}

export interface ProductionSubmissionView {
  eventId: EventId;
  createdAt: string;
  deviceId: DeviceId;
  contentId?: ContentId;
  prompt: string;
  responseText: string;
  durationMs: number;
  feedbackText?: string;
  feedback?: WritingFeedback;
  /** `pending` means it still needs a correction (written offline or the request failed). */
  status: 'pending' | 'ready';
}
