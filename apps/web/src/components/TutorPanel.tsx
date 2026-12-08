import { HelpCircle, Sparkles } from 'lucide-react';
import { useState } from 'react';
import type { TutorExplanation } from '@lenguage/core';
import { localDb } from '../db/localDb.ts';
import { useLearner } from '../state/LearnerProvider.tsx';
import { requestTutorExplanation } from '../sync/syncEngine.ts';

export interface TutorContext {
  sentence: string;
  translationEs?: string;
  focus: string;
  focusNodeId?: string;
}

/** «¿Por qué aquí dice X?»: explains one word or chunk inside its sentence, without leaving it. */
export function TutorPanel({ sentence, translationEs, focus, focusNodeId }: TutorContext) {
  const { pack, preferences } = useLearner();
  const [answer, setAnswer] = useState<TutorExplanation | null>(null);
  const [loading, setLoading] = useState(false);
  const [offlineNote, setOfflineNote] = useState(false);

  const ask = async () => {
    setLoading(true);
    const key = `${pack.id}|${sentence}|${focus.toLowerCase()}`;
    const cached = await localDb.tutorAnswers.get(key);
    if (cached) {
      setAnswer(cached.answer);
      setLoading(false);
      return;
    }
    const remote = await requestTutorExplanation({
      languageId: pack.id,
      explanationLanguage: preferences.explanationLanguage,
      sentence,
      translationEs: translationEs || undefined,
      focus,
      focusNodeId,
    });
    if (remote) {
      setAnswer(remote);
      setOfflineNote(false);
      // Model answers are kept for offline use; local ones are instant to recompute.
      if (remote.provider !== 'local_heuristic') {
        await localDb.tutorAnswers.put({ key, answer: remote, createdAt: new Date().toISOString() });
      }
    } else {
      const local = pack.explainInContext?.({ sentence, focus, focusNodeId, translationEs });
      setAnswer(local ? { ...local, provider: 'local_heuristic' } : null);
      setOfflineNote(true);
    }
    setLoading(false);
  };

  const notes = answer?.grammarNoteIds.flatMap((id) => pack.grammarNotes.find((note) => note.id === id) ?? []) ?? [];

  return (
    <section className="mt-3 rounded-2xl border border-[var(--border)] bg-[var(--bg)] p-3 text-xs" aria-live="polite">
      <p lang={pack.id} className="text-sm font-medium">{sentence}</p>
      {!answer ? (
        <button
          type="button"
          disabled={loading}
          onClick={() => void ask()}
          className="mt-2 inline-flex min-h-10 items-center gap-1.5 rounded-full border border-[var(--ink)] bg-[var(--surface)] px-3.5 font-bold disabled:opacity-60"
        >
          {loading ? <Sparkles className="h-3.5 w-3.5 animate-pulse" /> : <HelpCircle className="h-3.5 w-3.5" />}
          {loading ? 'Pensando…' : <>¿Por qué aquí dice «<span lang={pack.id}>{focus}</span>»?</>}
        </button>
      ) : (
        <div className="mt-2">
          {answer.structure && <p className="font-bold">{answer.structure}</p>}
          <p className="mt-1 leading-relaxed">{answer.explanation}</p>
          {answer.examples.length > 0 && (
            <ul className="mt-2 space-y-1">
              {answer.examples.map((example, index) => (
                <li key={index}>
                  <span lang={pack.id} className="font-semibold">{example.target}</span> · {example.translationEs}
                </li>
              ))}
            </ul>
          )}
          {notes.length > 0 && <p className="mt-2 text-[var(--muted)]">Relacionado: {notes.map((note) => note.titleEs).join(' · ')}</p>}
          <p className="mt-2 text-[11px] text-[var(--muted)]">
            {answer.provider === 'local_heuristic'
              ? offlineNote
                ? 'Sin conexión: explicación local con las notas del paquete.'
                : 'Explicación local con las notas del paquete.'
              : 'Explicación generada con IA.'}
          </p>
        </div>
      )}
    </section>
  );
}
