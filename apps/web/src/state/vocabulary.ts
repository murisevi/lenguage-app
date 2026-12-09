import { getCourseUnits, type CourseUnit, type KnowledgeNode, type LanguagePack, type LearningEvent } from '@lenguage/core';

export type VocabularyWord = Pick<KnowledgeNode, 'id' | 'display' | 'glossEs' | 'surfaceForms' | 'formNotesEs' | 'audioUrl'> & {
  formsInUnit?: string[];
};

export interface VocabularyGroup {
  unit: CourseUnit;
  words: VocabularyWord[];
}

export function courseVocabulary(pack: LanguagePack): VocabularyGroup[] {
  const nodes = new Map(pack.nodes.map(node => [node.id, node]));
  return getCourseUnits(pack).map(({ unit }) => {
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
    return { unit, words };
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
