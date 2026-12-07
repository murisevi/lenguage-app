import type {
  ContentItem,
  ContentSentence,
  GrammarNote,
  KnowledgeNode,
  LanguageId,
  NodeEdge,
  OrthographyHint,
  PhonologicalContrast,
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
  cefr: string;
  targetKnownNodes: number;
  descriptionEs: string;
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
  readonly milestones: ProficiencyMilestone[];
  readonly listeningLab?: {
    dictation: DictationItem[];
    numberModes: NumberListeningMode[];
  };

  normalizeAnswer(input: string): string;
  checkTypedAnswer(input: string, expected: string): AnswerCheckResult;
  explainOrthography(node: KnowledgeNode): OrthographyHint[];
  tokenizeImportedText(
    title: string,
    rawText: string,
    options?: { subtitleEs?: string; sourceUrl?: string }
  ): ContentItem;
}
