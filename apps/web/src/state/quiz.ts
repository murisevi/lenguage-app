import type { ChoicePracticeItem } from '@lenguage/core';
import type { QuizQuestion } from '../components/ChoiceQuiz.tsx';

/** A guided practice item of a unit, asked as a quiz question. */
export function practiceItemToQuiz(item: ChoicePracticeItem, langTag: string, lang: string): QuizQuestion {
  if (item.kind === 'listen_choose') {
    return {
      id: item.id,
      promptEs: item.promptEs,
      audio: [item.audioUrl ? { url: item.audioUrl } : { text: item.audioText, langTag }],
      options: item.options.map((option) => ({ label: option.label, sublabelEs: option.sublabelEs, lang })),
      correctIndex: item.correctIndex,
      explanationEs: item.explanationEs,
    };
  }
  return {
    id: item.id,
    promptEs: `${item.promptEs} · ${item.translationEs}`,
    passage: `${item.before} ___ ${item.after}`.trim(),
    options: item.options.map((label) => ({ label, lang })),
    correctIndex: item.correctIndex,
    explanationEs: item.explanationEs,
  };
}
