import type {
  ContentItem,
  ContentSentence,
  ContentSourceType,
  ContentToken,
  CourseModule,
  ExamTask,
  GrammarNote,
  KnowledgeNode,
  LanguageId,
  Mission,
  NodeEdge,
  OrthographyHint,
  OutingSituation,
  PhonologicalContrast,
  WritingIssue,
  WritingIssueKind,
} from '../domain/types.ts';

export interface LanguageThemeTokens {
  name: string;
  background: string;
  surface: string;
  ink: string;
  muted: string;
  border: string;
  accentWarm: string;
  strandColors: {
    input: string;
    study: string;
    output: string;
    fluency: string;
  };
}

export interface AnswerCheckResult {
  isExact: boolean;
  isAccepted: boolean;
  usedFallbackDigraph: boolean;
  distance: number;
  feedbackEs?: string;
}

export interface ProficiencyMilestone {
  id: string;
  label: string;
  /** Summary of the levels, e.g. «A1 escrito · A2+ oral». */
  cefr: string;
  /** Rough vocabulary size for the milestone: a guide, not an exam requirement. */
  targetKnownNodes: number;
  descriptionEs: string;
  /** Level of each part of an official exam, as its authority states it. */
  levels?: { partEs: string; cefr: string }[];
  /** Things the learner will be able to do, matching the tasks of the exam. */
  canDoEs?: string[];
  /** Official page the levels and tasks were taken from. */
  sourceUrl?: string;
  /** Day the levels were last checked against `sourceUrl` (YYYY-MM-DD). */
  reviewedOn?: string;
}

export interface DictationItem {
  sentence: ContentSentence;
  gap: { before: string; answer: string; after: string };
}

export interface NumberListeningItem {
  audioUrls: string[];
  spoken: string;
  answer: string;
  explanationEs?: string;
  accepts: (input: string) => boolean;
}

export interface NumberListeningMode {
  id: string;
  label: string;
  example: string;
  inputMode: 'numeric' | 'decimal' | 'text';
  generate: () => NumberListeningItem;
}

export interface ImportTextOptions {
  subtitleEs?: string;
  sourceUrl?: string;
  sourceType?: Extract<ContentSourceType, 'imported_article' | 'imported_podcast'>;
  /** Stable id supplied by the caller, e.g. when the audio was stored first. */
  id?: string;
  now?: Date;
}

/** Deterministic, offline review used when no language model is configured or reachable. */
export interface LocalWritingReview {
  correctedText: string;
  issues: WritingIssue[];
  grammarNoteIds: string[];
  /** Advice that is not a correction, e.g. a missing final punctuation mark. */
  tips: string[];
  /** Short summary of the findings so callers do not repeat every issue note verbatim. */
  explanation?: string;
}

export interface ContextExplanationInput {
  sentence: string;
  focus: string;
  focusNodeId?: string;
  translationEs?: string;
}

export interface ContextExplanation {
  focus: string;
  structure?: string;
  explanation: string;
  grammarNoteIds: string[];
  examples: { target: string; translationEs: string }[];
}

export interface LanguagePack {
  readonly id: LanguageId;
  readonly name: string;
  readonly nativeName: string;
  readonly bcp47SpeechTag: string;
  readonly specialChars: string[];
  readonly speechConfig: {
    defaultSpeeds: number[];
    supportsDualRegister: boolean;
  };
  readonly theme: LanguageThemeTokens;
  readonly nodes: KnowledgeNode[];
  readonly edges: NodeEdge[];
  readonly grammarNotes: GrammarNote[];
  readonly contrasts: PhonologicalContrast[];
  readonly seedContents: ContentItem[];
  /** Guided course curriculum organized in modules and progressive units. */
  readonly course?: CourseModule[];
  courseTokenAudioUrl?(token: string): string;
  /** Short notes for proper names used in the course content (e.g. «København» → «Copenhague»). */
  readonly properNames?: Readonly<Record<string, string>>;
  readonly milestones: ProficiencyMilestone[];
  /** First 90-second task of a new learner: understand one useful sentence. */
  readonly firstTask?: {
    promptEs: string;
    text: string;
    translationEs: string;
    audioUrl: string;
    options: string[];
    correctIndex: number;
  };
  /** Real-life situations practised over a week and checked with unseen variants and voices. */
  readonly missions?: Mission[];
  /** Quick-reference real-life phrase sheets for «Voy a salir». */
  readonly situations?: OutingSituation[];
  /** Official-style exam tasks by skill with self-evaluation rubrics. */
  readonly examTasks?: ExamTask[];
  readonly listeningLab?: {
    dictation: DictationItem[];
    numberModes: NumberListeningMode[];
  };

  normalizeAnswer(input: string): string;
  checkTypedAnswer(input: string, expected: string): AnswerCheckResult;
  explainOrthography(node: KnowledgeNode): OrthographyHint[];
  /** Tokens of one sentence, tagged with pack nodes and multi-word expressions. */
  tokenizeSentence(text: string): ContentToken[];
  tokenizeImportedText(title: string, rawText: string, options?: ImportTextOptions): ContentItem;
  reviewWriting?(response: string): LocalWritingReview;
  /** Graded hints for one kind of writing issue: rule, then pattern, then a worked example. */
  writingHints?(kind: WritingIssueKind): string[];
  /** New prompts (in Spanish) that make the learner use again what a correction fixed. */
  readonly transferPromptsEs?: Partial<Record<WritingIssueKind, string[]>>;
  explainInContext?(input: ContextExplanationInput): ContextExplanation;
}
