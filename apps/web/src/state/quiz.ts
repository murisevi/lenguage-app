import type { ChoicePracticeItem } from '@lenguage/core';
import type { QuizQuestion } from '../components/ChoiceQuiz.tsx';

/** Random display order of `count` options, so the position of an option says nothing about the answer. */
export function shuffledOrder(count: number, random: () => number = Math.random): number[] {
  const order = Array.from({ length: count }, (_, index) => index);
  for (let i = count - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  return order;
}

/** The text of this question also answers a later one (same conversation), so it cannot be shown yet. */
export function transcriptNeededLater(questions: readonly Pick<QuizQuestion, 'transcript'>[], index: number): boolean {
  const transcript = questions[index]?.transcript;
  return Boolean(transcript) && questions.slice(index + 1).some((later) => later.transcript === transcript);
}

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
