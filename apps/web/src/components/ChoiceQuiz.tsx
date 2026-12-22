import { Check, Eye, Volume2, X } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import type { AudioClip } from '../audio/playback.ts';
import { useAudioPlayback } from '../audio/speechEngine.ts';
import { shuffledOrder, transcriptNeededLater } from '../state/quiz.ts';

export interface QuizQuestion {
  id: string;
  promptEs: string;
  /** Played on demand; the first answer may be required before any text is shown. */
  audio?: AudioClip[];
  /** Text to read, in the target language (a notice, a sentence with a gap…). */
  passage?: string;
  /** Hidden until the learner asks for it; asking is recorded as an aid. */
  transcript?: string;
  options: { label: string; sublabelEs?: string; lang?: string }[];
  correctIndex: number;
  explanationEs?: string;
}

export interface QuizAnswer {
  questionId: string;
  correct: boolean;
  /** Times the audio was played beyond the first. */
  replays: number;
  usedTranscript: boolean;
  durationMs: number;
}

/**
 * One question at a time, answered once. Reports each answer as soon as it is given so the caller can
 * store it even if the learner leaves halfway.
 */
export function ChoiceQuiz({
  questions,
  langTag,
  onAnswer,
  onDone,
  doneLabel = 'Terminar',
  header,
}: {
  questions: QuizQuestion[];
  langTag: string;
  onAnswer?: (answer: QuizAnswer) => void;
  onDone: (answers: QuizAnswer[]) => void;
  doneLabel?: string;
  header?: ReactNode;
}) {
  const audio = useAudioPlayback();
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<QuizAnswer[]>([]);
  const [picked, setPicked] = useState<number | null>(null);
  const [plays, setPlays] = useState(0);
  const [showTranscript, setShowTranscript] = useState(false);
  // Texts opened so far: they still help with the next questions about the same conversation.
  const [seenTranscripts, setSeenTranscripts] = useState<ReadonlySet<string>>(new Set());
  const [optionOrders] = useState(() => questions.map((entry) => shuffledOrder(entry.options.length)));
  const [startedAt, setStartedAt] = useState(() => Date.now());
  const question = questions[index];
  if (!question) return null;
  const heldBack = transcriptNeededLater(questions, index);

  const openTranscript = () => {
    setShowTranscript(true);
    setSeenTranscripts((prev) => new Set(prev).add(question.transcript!));
  };

  const play = () => {
    if (!question.audio) return;
    audio.play(question.audio);
    setPlays((n) => n + 1);
  };

  const choose = (optionIndex: number) => {
    if (picked !== null) return;
    audio.stop();
    setPicked(optionIndex);
    const answer: QuizAnswer = {
      questionId: question.id,
      correct: optionIndex === question.correctIndex,
      replays: Math.max(0, plays - 1),
      usedTranscript: question.transcript !== undefined && seenTranscripts.has(question.transcript),
      durationMs: Date.now() - startedAt,
    };
    setAnswers((prev) => [...prev, answer]);
    onAnswer?.(answer);
  };

  const next = () => {
    if (index + 1 >= questions.length) {
      onDone(answers);
      return;
    }
    setIndex(index + 1);
    setPicked(null);
    setPlays(0);
    setShowTranscript(false);
    setStartedAt(Date.now());
  };

  return (
    <section aria-live="polite" className="flex flex-col gap-4">
      {header}
      <p className="text-xs font-bold text-[var(--muted)]">
        Pregunta {index + 1} de {questions.length}
      </p>
      <h2 className="font-display text-xl font-extrabold">{question.promptEs}</h2>

      {question.audio && (
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={play}
            aria-label={plays === 0 ? 'Escuchar' : 'Escuchar otra vez'}
            className="flex h-16 w-16 items-center justify-center rounded-full border-2 border-[var(--ink)] bg-[var(--strand-fluency)] transition active:scale-95"
          >
            <Volume2 className="h-7 w-7" />
          </button>
          <span className="text-xs text-[var(--muted)]">
            {plays === 0 ? 'Toca para escuchar' : plays === 1 ? 'Escuchado 1 vez' : `Escuchado ${plays} veces`}
          </span>
          {question.transcript && !showTranscript && !(heldBack && picked !== null) && (
            <button
              type="button"
              onClick={openTranscript}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-[var(--border)] px-3 text-xs font-bold"
            >
              <Eye className="h-4 w-4" /> Ver texto (cuenta como ayuda)
            </button>
          )}
        </div>
      )}
      {audio.error && <p role="alert" className="text-xs font-semibold text-[var(--strand-output)]">{audio.error}</p>}
      {question.transcript && showTranscript && (
        <p lang={langTag} className="whitespace-pre-line rounded-2xl bg-[var(--bg)] p-3 text-sm">
          {question.transcript}
        </p>
      )}
      {question.passage && (
        <p lang={langTag} className="whitespace-pre-line rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 text-base leading-relaxed">
          {question.passage}
        </p>
      )}

      <div className="grid grid-cols-1 gap-2">
        {optionOrders[index]!.map((optionIndex) => {
          const option = question.options[optionIndex]!;
          const isCorrect = optionIndex === question.correctIndex;
          const isPicked = picked === optionIndex;
          let cls = 'border-2 border-[var(--ink)]/20 bg-[var(--surface)] hover:border-[var(--ink)]';
          if (picked !== null) {
            if (isCorrect) cls = 'border-2 border-[var(--ink)] bg-[var(--strand-study)]';
            else if (isPicked) cls = 'border-2 border-[var(--ink)] bg-[var(--strand-output)] text-white';
            else cls = 'border border-[var(--border)] bg-[var(--bg)] opacity-60';
          }
          return (
            <button
              key={optionIndex}
              type="button"
              disabled={picked !== null || (Boolean(question.audio) && plays === 0)}
              onClick={() => choose(optionIndex)}
              className={`flex min-h-12 items-center justify-between gap-2 rounded-2xl px-4 py-2.5 text-left transition disabled:cursor-not-allowed ${cls}`}
            >
              <span>
                <span lang={option.lang} className="block font-bold">{option.label}</span>
                {option.sublabelEs && <span className="block text-xs opacity-80">{option.sublabelEs}</span>}
              </span>
              {picked !== null && isCorrect && <Check aria-label="Respuesta correcta" className="h-5 w-5 flex-none" />}
              {picked !== null && isPicked && !isCorrect && <X aria-label="Tu respuesta" className="h-5 w-5 flex-none" />}
            </button>
          );
        })}
      </div>
      {Boolean(question.audio) && plays === 0 && picked === null && (
        <p className="text-xs text-[var(--muted)]">Escucha primero para poder responder.</p>
      )}

      {picked !== null && (
        <div className="flex flex-col gap-3">
          <p className="text-sm font-semibold">
            {picked === question.correctIndex ? 'Correcto.' : `No: era «${question.options[question.correctIndex]?.label}».`}
            {question.explanationEs ? ` ${question.explanationEs}` : ''}
          </p>
          {heldBack && !showTranscript && (
            <p className="text-xs text-[var(--muted)]">
              Verás el texto al acabar las preguntas de esta conversación.
            </p>
          )}
          {question.transcript && !showTranscript && !heldBack && (
            <p lang={langTag} className="whitespace-pre-line rounded-2xl bg-[var(--bg)] p-3 text-sm">{question.transcript}</p>
          )}
          <button
            type="button"
            onClick={next}
            className="inline-flex min-h-12 items-center justify-center rounded-full bg-[var(--ink)] px-6 text-sm font-bold text-white"
          >
            {index + 1 >= questions.length ? doneLabel : 'Siguiente'}
          </button>
        </div>
      )}
    </section>
  );
}
