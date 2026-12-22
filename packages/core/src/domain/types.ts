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
  /** Short explanations keyed by the lowercase form the learner encounters. */
  formNotesEs?: Record<string, string>;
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
  /** True when `nodeId` was inferred via morphological lemmatization rather than exact surface match. */
  inferredLemma?: boolean;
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
  /** Short note on how spoken Danish reduces or links words in this sentence. */
  reductionNoteEs?: string;
  /** Essential words needed to follow the storyline in graded stories. */
  essentialNodeIds?: NodeId[];
  tokens: ContentToken[];
}

export interface GistQuestion {
  id: string;
  promptEs: string;
  options: string[];
  correctIndex: number;
}

/** How the sentence boundaries of an imported recording were obtained. */
export type SentenceTimingSource = 'estimated' | 'tapped' | 'aligned' | 'subtitles';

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
  /** Whole-message comprehension questions that cannot be answered from a single isolated word. */
  gistQuestions?: GistQuestion[];
  /** Groups episodes of a continuous miniseries in Library and Reader. */
  seriesId?: string;
  episodeNumber?: number;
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
  /** Clips held out for unseen-material measurement; never offered during normal practice. */
  reservedForTest?: boolean;
  /** True once a native speaker has verified the recording. */
  reviewed?: boolean;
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
// Guided Course Curriculum (Modules -> Units -> Theory, Guided Drills, Dialogue)
// ============================================================================

export interface TheoryExample {
  target: string;
  translationEs: string;
  highlight?: string;
  ipa?: string;
  noteEs?: string;
  audioUrl?: string;
}

export interface TheoryCard {
  id: string;
  titleEs: string;
  badgeEs?: string;
  bodyEs: string;
  pointsEs?: { label: string; detailEs: string }[];
  examples: TheoryExample[];
  tipEs?: string;
}

export type GuidedPracticeItem =
  | {
      id: string;
      kind: 'listen_choose';
      promptEs: string;
      audioText: string;
      audioUrl?: string;
      cueEs?: string;
      options: { label: string; sublabelEs?: string }[];
      correctIndex: number;
      explanationEs: string;
    }
  | {
      id: string;
      kind: 'build_sentence';
      promptEs: string;
      translationEs: string;
      tokens: string[];
      anchorPrefix?: string[];
      audioText: string;
      audioUrl?: string;
      explanationEs: string;
    }
  | {
      id: string;
      kind: 'fill_choice';
      promptEs: string;
      before: string;
      after: string;
      translationEs: string;
      options: string[];
      correctIndex: number;
      audioText: string;
      audioUrl?: string;
      explanationEs: string;
    };

export interface ProductionScaffold {
  promptEs: string;
  placeholderEs: string;
  starterFrames: string[];
  wordBank: string[];
}

export interface CourseUnit {
  id: string;
  moduleId: string;
  order: number;
  code: string;
  titleEs: string;
  subtitleEs: string;
  objectiveEs: string;
  cefrBand: CefrBand;
  kind: 'foundations' | 'lesson';
  estimatedMinutes: number;
  grammarNoteIds?: string[];
  contrastIds?: string[];
  keyNodeIds: NodeId[];
  vocabularyExtras?: TheoryExample[];
  theoryCards: TheoryCard[];
  practiceItems: GuidedPracticeItem[];
  dialogueContentId?: ContentId;
  production?: ProductionScaffold;
}

export interface CourseModule {
  id: string;
  order: number;
  code: string;
  titleEs: string;
  subtitleEs: string;
  cefrBand: CefrBand;
  recommendedFirst?: boolean;
  units: CourseUnit[];
}

// ============================================================================
// Missions: a real-life situation practised during a week, checked with unseen material
// ============================================================================

export interface MissionVoice {
  id: string;
  labelEs: string;
  /** Synthetic voices stand in until human recordings are available. */
  kind: 'synthetic' | 'human';
  credit?: string;
}

export interface MissionLine {
  speaker: 'clerk' | 'customer';
  text: string;
  translationEs: string;
  audioUrl?: string;
  /** Voice of this line; defaults to the voice of the variant. */
  voiceId?: string;
}

export interface MissionQuestion {
  id: string;
  promptEs: string;
  options: string[];
  correctIndex: number;
  /** gist: what happened · number: a price or amount · repair: a correction or change of plan. */
  skill: 'gist' | 'number' | 'repair';
}

export interface MissionVariant {
  id: string;
  voiceId: string;
  lines: MissionLine[];
  questions: MissionQuestion[];
}

export type MissionPhase = 'baseline' | 'practice' | 'day7' | 'day14';

export interface Mission {
  id: string;
  titleEs: string;
  situationEs: string;
  goalEs: string;
  voices: MissionVoice[];
  variants: MissionVariant[];
  /** Variant ids per phase. Baseline, day 7 and day 14 variants are never used for practice. */
  schedule: Record<MissionPhase, string[]>;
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
    /** Passed after opening a hint: graded Hard instead of Good. */
    hinted?: boolean;
  };
}

/** The learner takes a card out of review (or puts it back). Suspended cards never fall due. */
export interface CardSuspendedEvent extends BaseLearningEvent {
  kind: 'card_suspended';
  payload: {
    nodeId: NodeId;
    skill: SrsSkill;
    suspended: boolean;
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
    /** Set when the content was read inside a guided course unit. */
    unitId?: string;
  };
}

export interface DictationAttemptEvent extends BaseLearningEvent {
  kind: 'dictation_attempt';
  /** `durationMs` (listening and typing time) is missing in events stored before it was recorded. */
  payload: { sentenceId: string; mode: 'gap' | 'sentence'; correct: boolean; durationMs?: number };
}

/** One answer in the numbers, clock times and prices drill. */
export interface NumberDrillAttemptEvent extends BaseLearningEvent {
  kind: 'number_drill_attempt';
  payload: { modeId: string; correct: boolean; durationMs: number; speed?: number };
}

/** Preferences shared by every device of the learner; the latest value of each field wins. */
export interface PreferencesUpdatedEvent extends BaseLearningEvent {
  kind: 'preferences_updated';
  payload: { preferences: Partial<SyncedPreferences> };
}

/** The learner reached the end of a daily session (standard or 2-minute rescue). */
export interface SessionCompletedEvent extends BaseLearningEvent {
  kind: 'session_completed';
  payload: {
    mode: 'standard' | 'rescue_2min';
    durationMs: number;
    plannedMinutes: number;
    blocksDone: number;
    blocksPlanned: number;
  };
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
    /** Submission whose corrected issue this new sentence practises again, a few days later. */
    followUpOf?: EventId;
    /** Issue kind practised in a follow-up sentence. */
    focusKind?: WritingIssueKind;
  };
}

/** The learner rewrote a corrected sentence from memory, without looking at the correction. */
export interface ProductionRewriteEvent extends BaseLearningEvent {
  kind: 'production_rewrite';
  payload: {
    submissionId: EventId;
    text: string;
    matchesCorrection: boolean;
    /** Graded hints opened before writing (0–3). */
    hintsUsed: number;
    durationMs?: number;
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

/** Completion (or explicit skip) of a guided course unit. */
export interface CourseUnitCompletedEvent extends BaseLearningEvent {
  kind: 'course_unit_completed';
  payload: {
    unitId: string;
    /**
     * With `timing: 'active'`, only the active time not already credited by the dialogue
     * (`content_completed`) or the writing (`production_submission`) of the unit.
     * Older events carry the whole elapsed time of the unit.
     */
    durationMs: number;
    /** `tested_out`: the learner passed the unit check instead of doing the unit. */
    outcome: 'completed' | 'skipped' | 'tested_out';
    practiceScore?: number;
    timing?: 'active';
  };
}

/** How the learner got past a course unit. */
export type UnitStatus = 'skipped' | 'practiced' | 'demonstrated';

/** Where the minutes of a day came from. */
export type ActivitySource = 'course' | 'review' | 'practice' | 'writing' | 'external';

/** One answered question of a mission conversation. */
export interface MissionAttemptEvent extends BaseLearningEvent {
  kind: 'mission_attempt';
  payload: {
    missionId: string;
    variantId: string;
    phase: MissionPhase;
    questionId: string;
    correct: boolean;
    /** Times the conversation was played beyond the first. */
    replays: number;
    /** The learner looked at the transcript before answering. */
    usedTranscript: boolean;
    durationMs: number;
  };
}

/** Where the learner is inside a course unit, saved so another device can continue it. */
export interface UnitProgressSavedEvent extends BaseLearningEvent {
  kind: 'unit_progress_saved';
  payload: {
    unitId: string;
    stepId: string;
    practiceIdx: number;
    practiceResults?: Record<string, boolean>;
    /** Last dialogue sentence played. */
    sentenceIdx?: number;
    /** Dialogue sentences played so far, and active time with the dialogue on screen. */
    heardSentences?: number[];
    dialogueMs?: number;
    /** Unsent text of the writing step. */
    draft?: string;
    activeMs: number;
  };
}

export type ComprehensionStage = 'audio_only' | 'second_listen' | 'with_text';

/** Answer to a whole-message comprehension question of a text/dialogue. */
export interface ComprehensionCheckEvent extends BaseLearningEvent {
  kind: 'comprehension_check';
  payload: {
    contentId: ContentId;
    questionId: string;
    correct: boolean;
    stage: ComprehensionStage;
  };
}

/** Learner's quick estimate of how much of an audio text they understood unaided. */
export interface GistSelfReportEvent extends BaseLearningEvent {
  kind: 'gist_self_report';
  payload: {
    contentId: ContentId;
    understood: boolean;
    unaidedPct: number;
  };
}

/** Saves or removes a sentence in a learner-defined collection (e.g. «Favoritas», «Calle»). */
export interface SentenceSavedEvent extends BaseLearningEvent {
  kind: 'sentence_saved';
  payload: {
    collection: string;
    contentId: ContentId;
    sentenceId: string;
    saved: boolean;
  };
}

export interface OutingSituation {
  id: string;
  titleEs: string;
  phrases: { text: string; translationEs: string; audioUrl?: string }[];
}

export type FieldLogOutcome = 'resolved' | 'partial' | 'not_resolved';

/** Real-life Danish encounter logged by the learner after an outing. */
export interface FieldLogEvent extends BaseLearningEvent {
  kind: 'field_log';
  payload: {
    situationId: string;
    heard?: string;
    missing?: string;
    outcome: FieldLogOutcome;
  };
}

export type ExamSkill = 'reading' | 'writing' | 'listening' | 'speaking';

export interface ExamTask {
  id: string;
  skill: ExamSkill;
  titleEs: string;
  instructionsEs: string;
  material: string;
  rubric: { id: string; labelEs: string }[];
  officialSampleUrl: string;
}

export interface ExamTaskAttemptEvent extends BaseLearningEvent {
  kind: 'exam_task_attempt';
  payload: {
    taskId: string;
    responseText?: string;
    rubric: Record<string, 0 | 1 | 2>;
  };
}

/** Observation imported from a human teacher or language-tandem partner. */
export interface TutorObservationEvent extends BaseLearningEvent {
  kind: 'tutor_observation';
  payload: {
    taskId: string;
    noteEs: string;
    from: string;
  };
}

export type ContentIssueKind = 'audio_mismatch' | 'translation' | 'other';

/** Learner-reported editorial issue in a dialogue, audio clip, or translation. */
export interface ContentIssueReportedEvent extends BaseLearningEvent {
  kind: 'content_issue_reported';
  payload: {
    contentId: ContentId;
    sentenceId?: string;
    kind: ContentIssueKind;
    note?: string;
  };
}

export type LearningEvent =
  | CardEnrolledEvent
  | RecallReviewEvent
  | CardSuspendedEvent
  | ImplicitExposureEvent
  | NodeLookupEvent
  | NodeMarkedKnownEvent
  | PerceptionTrialEvent
  | DictationAttemptEvent
  | ContentCompletedEvent
  | ProductionSubmissionEvent
  | ProductionFeedbackEvent
  | ProductionRewriteEvent
  | NodeAnnotatedEvent
  | ExternalInputEvent
  | NumberDrillAttemptEvent
  | PreferencesUpdatedEvent
  | SessionCompletedEvent
  | CourseUnitCompletedEvent
  | MissionAttemptEvent
  | UnitProgressSavedEvent
  | ComprehensionCheckEvent
  | GistSelfReportEvent
  | SentenceSavedEvent
  | FieldLogEvent
  | ExamTaskAttemptEvent
  | TutorObservationEvent
  | ContentIssueReportedEvent;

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
  /** Weekly habit goal: active days or minutes per week. */
  weeklyGoalUnit: 'days' | 'minutes';
  weeklyGoalTarget: number;
  /** Why the learner studies the language; `unset` until the welcome asks. */
  learningGoal: LearningGoal;
}

export type LearningGoal = 'unset' | 'live' | 'exam' | 'travel' | 'curious';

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
  weeklyGoalUnit: 'days',
  weeklyGoalTarget: 5,
  learningGoal: 'unset',
};

/** Preferences that change the shared schedule and are therefore synced between devices. */
export const SYNCED_PREFERENCE_KEYS = [
  'dailyMinutes',
  'maxNewPerDay',
  'desiredRetentionReceptive',
  'desiredRetentionProductive',
  'explanationLanguage',
  'weeklyGoalUnit',
  'weeklyGoalTarget',
  'learningGoal',
] as const;
export type SyncedPreferences = Pick<LearnerPreferences, (typeof SYNCED_PREFERENCE_KEYS)[number]>;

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
  /** Taken out of review by the learner; it keeps its memory state but never falls due. */
  suspended?: boolean;
}

export type NodeMasteryStatus = 'unseen' | 'learning' | 'known';

/**
 * Finer steps shown to the learner while a word is still «learning»: seen in a text, in review,
 * already stable for a week, known (stable for `knownStabilityDays` or marked by the learner).
 */
export interface MasteryLevelCounts {
  seen: number;
  learning: number;
  learned: number;
  known: number;
}

/** Practice of one local calendar day (YYYY-MM-DD). */
export interface DayActivity {
  dayKey: string;
  /** Minutes credited to the four strands that day, in the app and outside it. */
  minutes: number;
  sessionsCompleted: number;
  standardSessionsCompleted: number;
  /** Duration of the sessions completed that day. */
  sessionMinutes: number;
  /** Rescue (2-minute) sessions completed that day. */
  rescueSessionsCompleted: number;
  /** The same minutes as `minutes`, split by where they came from. */
  bySource: Record<ActivitySource, number>;
}

export interface NodeProgress {
  nodeId: NodeId;
  status: NodeMasteryStatus;
  explicitKnownOverride: boolean;
  exposures: number;
  lookups: number;
  /** The last time the word came up in a text, the learner had to look it up. */
  neededLookup: boolean;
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
  /** Units the learner moved past, done or skipped: the course advances past all of them. */
  completedUnitIds: Set<string>;
  /** Best outcome of each unit in `completedUnitIds`. */
  unitOutcomes: Map<string, UnitStatus>;
  unitLastCompletedAt: Map<string, string>;
  weeklyMinutesByStrand: Record<Strand, number>;
  monthlyMinutesInApp: number;
  monthlyMinutesExternal: number;
  totalReviews: number;
  passedReviews: number;
  /** Share of passed reviews among those made on a later day than the previous review of the card. */
  observedRetention: number | null;
  /** Reviews counted in `observedRetention`. */
  retentionSampleSize: number;
  knownCount: number;
  learningCount: number;
  stage: LearnerStage;
  /** Words added to review on the local day of `now`. */
  newEnrolledToday: number;
  levelCounts: MasteryLevelCounts;
  /** Last completion of each content, used to rotate texts once everything has been read. */
  contentLastCompletedAt: Map<ContentId, string>;
  /** Local day of `now` (YYYY-MM-DD). */
  todayKey: string;
  activityByDay: Map<string, DayActivity>;
  /** Consecutive days, up to today or yesterday, with a completed standard session. */
  streakDays: number;
  /** Effective preferences (base preferences overlaid with `preferences_updated` events). */
  preferences: LearnerPreferences;
  /** Synced preference fields explicitly recorded via `preferences_updated` events. */
  syncedPreferences: Partial<SyncedPreferences>;
  /** Newest first. */
  productionSubmissions: ProductionSubmissionView[];
  /** Learner glosses for words outside the pack lexicon, latest annotation wins. */
  customNodes: Map<NodeId, { display: string; glossEs: string }>;
  /** Units started and not finished since, with the latest saved position. */
  unitProgress: Map<string, UnitProgressView>;
  /** Whole-message comprehension checks keyed by contentId (oldest first). */
  comprehensionChecks: Map<ContentId, { questionId: string; correct: boolean; stage: ComprehensionStage; createdAt: string }[]>;
  /** Latest self-reported unaided comprehension per contentId. */
  gistReports: Map<ContentId, { understood: boolean; unaidedPct: number; createdAt: string }>;
  /** Saved sentences grouped by collection name. */
  collections: Map<string, { contentId: ContentId; sentenceId: string }[]>;
  /** Real-world encounters logged in «Voy a salir», newest first. */
  fieldLogs: {
    eventId: EventId;
    situationId: string;
    heard?: string;
    missing?: string;
    outcome: FieldLogOutcome;
    createdAt: string;
  }[];
  /** Exam-style skill tasks with self-rubric scores, newest first. */
  examAttempts: {
    eventId: EventId;
    taskId: string;
    responseText?: string;
    rubric: Record<string, 0 | 1 | 2>;
    createdAt: string;
  }[];
  /** Observations brought back from a teacher or tandem partner, newest first. */
  tutorObservations: {
    eventId: EventId;
    taskId: string;
    noteEs: string;
    from: string;
    createdAt: string;
  }[];
  /** Editorial issues reported by the learner, newest first. */
  reportedIssues: {
    eventId: EventId;
    contentId: ContentId;
    sentenceId?: string;
    kind: ContentIssueKind;
    note?: string;
    createdAt: string;
  }[];
}

export interface UnitProgressView {
  unitId: string;
  stepId: string;
  practiceIdx: number;
  practiceResults: Record<string, boolean>;
  sentenceIdx?: number;
  heardSentences?: number[];
  dialogueMs?: number;
  draft?: string;
  activeMs: number;
  updatedAt: string;
  deviceId: DeviceId;
  /** A different draft saved by another device, kept so neither text is lost. */
  otherDraft?: { text: string; deviceId: DeviceId; updatedAt: string };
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
  followUpOf?: EventId;
  focusKind?: WritingIssueKind;
  /** Rewrites from memory, oldest first. */
  rewrites: { text: string; matchesCorrection: boolean; hintsUsed: number; createdAt: string }[];
}
