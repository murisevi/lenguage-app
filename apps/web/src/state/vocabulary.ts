import { getCourseUnits, type CourseModule, type CourseUnit, type KnowledgeNode, type LanguagePack, type LearningEvent } from '@lenguage/core';

export type VocabularyWord = Pick<KnowledgeNode, 'id' | 'display' | 'glossEs' | 'surfaceForms' | 'formNotesEs' | 'audioUrl'> & {
  formsInUnit?: string[];
};

export interface VocabularyGroup {
  module: CourseModule;
  unit: CourseUnit;
  words: VocabularyWord[];
}

export function courseVocabulary(pack: LanguagePack): VocabularyGroup[] {
  const nodes = new Map(pack.nodes.map(node => [node.id, node]));
  return getCourseUnits(pack).map(({ module, unit }) => {
    const ids = new Set(unit.keyNodeIds);
    const forms = new Map<string, Set<string>>();
    const dialogue = pack.seedContents.find(content => content.id === unit.dialogueContentId);
    const texts = [
      ...unit.theoryCards.flatMap(card => card.examples.map(example => example.target)),
      ...unit.practiceItems.flatMap(item => item.kind === 'listen_choose'
        ? [item.audioText, ...item.options.map(option => option.label)]
        : [item.audioText]),
      ...(unit.production?.wordBank ?? []),
      ...(dialogue?.sentences.map(sentence => sentence.text) ?? []),
    ];
    for (const text of texts) {
      for (const token of pack.tokenizeSentence(text)) {
        if (token.nodeId) {
          ids.add(token.nodeId);
          const seen = forms.get(token.nodeId) ?? new Set<string>();
          seen.add(token.surface);
          forms.set(token.nodeId, seen);
        }
        for (const id of token.mweIds ?? []) ids.add(id);
      }
    }
    const words: VocabularyWord[] = [];
    for (const id of ids) {
      const word = nodes.get(id);
      if (word) words.push({ ...word, formsInUnit: [...(forms.get(id) ?? [])] });
    }
    for (const term of unit.vocabularyExtras ?? []) {
      words.push({ id: `term:${term.target.toLowerCase()}`, display: term.target, glossEs: term.translationEs, audioUrl: term.audioUrl });
    }
    return { module, unit, words };
  });
}

export function studiedVocabulary(groups: VocabularyGroup[], events: readonly LearningEvent[], nodes: ReadonlyMap<string, KnowledgeNode>) {
  const completed = new Set<string>();
  const savedIds = new Set<string>();
  for (const event of events) {
    if (event.kind === 'course_unit_completed' && event.payload.outcome === 'completed') completed.add(event.payload.unitId);
    if (event.kind === 'node_lookup' && event.payload.addedToSrs) savedIds.add(event.payload.nodeId);
    // Older readers used "seed" even when the learner expressly added a dialogue's words.
    if (event.kind === 'card_enrolled' && event.payload.source !== 'auto_unlock') savedIds.add(event.payload.nodeId);
    if (event.kind === 'node_annotated') savedIds.add(event.payload.nodeId);
  }
  const units = groups.filter(group => completed.has(group.unit.id));
  const saved = [...savedIds].flatMap(id => nodes.get(id) ?? []);
  const all = [...new Map([...units.flatMap(group => group.words), ...saved].map(word => [word.id, word])).values()];
  return { units, saved, all };
}

function searchKey(value: string) {
  return value.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replaceAll('æ', 'ae').replaceAll('ø', 'o');
}

export function matchesVocabulary(word: VocabularyWord, query: string) {
  const needle = searchKey(query.trim());
  return [word.display, word.glossEs, ...(word.surfaceForms ?? []), ...Object.values(word.formNotesEs ?? {})]
    .some(value => searchKey(value).includes(needle));
}

export function shuffledVocabulary(words: readonly VocabularyWord[]) {
  const deck = [...words];
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j]!, deck[i]!];
  }
  return deck;
}

export const ROUND_SIZE = 8;

export interface PracticeScope {
  value: string;
  code: string;
  label: string;
  words: VocabularyWord[];
}

export function practiceScopes(studied: ReturnType<typeof studiedVocabulary>): PracticeScope[] {
  return [
    { value: '', code: 'Todo', label: 'Todo lo estudiado', words: studied.all },
    ...studied.units.map(({ unit, words }) => ({ value: unit.id, code: unit.code, label: unit.titleEs, words })),
    ...(studied.saved.length ? [{ value: 'saved', code: '★', label: 'Guardadas', words: studied.saved }] : []),
  ];
}

export function reviewRounds(due: number) {
  return Math.ceil(due / ROUND_SIZE);
}

/** How the day of the next review reads next to «Próximo repaso:». */
export function formatNextReview(dayKey: string, now: Date) {
  const [year, month, day] = dayKey.split('-').map(Number);
  const date = new Date(year!, month! - 1, day!);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const days = Math.round((date.getTime() - today.getTime()) / 86_400_000);
  if (days <= 0) return 'hoy más tarde';
  if (days === 1) return 'mañana';
  if (days < 7) return `el ${new Intl.DateTimeFormat('es-ES', { weekday: 'long' }).format(date)}`;
  return `el ${new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long' }).format(date)}`;
}
