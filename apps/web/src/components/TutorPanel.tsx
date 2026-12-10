import { HelpCircle, Sparkles } from 'lucide-react';
import { useRef, useState } from 'react';
import type { TutorExplanation } from '@lenguage/core';
import { localDb } from '../db/localDb.ts';
import { readDisplayPrefs } from '../state/displayPrefs.ts';
import { useLearner } from '../state/LearnerProvider.tsx';
import { requestTutorExplanation } from '../sync/syncEngine.ts';

export interface TutorContext {
  sentence: string;
  translationEs?: string;
  focus: string;
  focusNodeId?: string;
}

/** «¿Por qué aquí dice X?»: explains one word or expression inside its sentence, without leaving it. */
export function TutorPanel({ sentence, translationEs, focus, focusNodeId }: TutorContext) {
  const { pack, preferences } = useLearner();
  const [answer, setAnswer] = useState<TutorExplanation | null>(null);
  const [loading, setLoading] = useState(false);
  const [slow, setSlow] = useState(false);
  const [offlineNote, setOfflineNote] = useState(false);
  const loadingRef = useRef(false);
  const correctionMode = readDisplayPrefs().correctionMode;

  const ask = async () => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    setLoading(true);
    setSlow(false);
    try {
      if (correctionMode === 'local_only') {
        const local = pack.explainInContext?.({ sentence, focus, focusNodeId, translationEs });
        setAnswer(local ? { ...local, provider: 'local_heuristic' } : null);
        setOfflineNote(false);
        return;
      }
      const key = `${pack.id}|${sentence}|${focus.toLowerCase()}`;
      const cached = await localDb.tutorAnswers.get(key);
      if (cached) {
        setAnswer(cached.answer);
        return;
      }
      const remote = await requestTutorExplanation(
        {
          languageId: pack.id,
          explanationLanguage: preferences.explanationLanguage,
          sentence,
          translationEs: translationEs || undefined,
          focus,
          focusNodeId,
        },
        { onSlow: () => setSlow(true) }
      );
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
    } finally {
      loadingRef.current = false;
      setSlow(false);
      setLoading(false);
    }
  };

  const notes = answer?.grammarNoteIds.flatMap((id) => pack.grammarNotes.find((note) => note.id === id) ?? []) ?? [];

  return (
    <section className="mt-3 rounded-2xl border border-[var(--border)] bg-[var(--bg)] p-3 text-xs" aria-live="polite">
      <p lang={pack.id} className="text-sm font-medium">{sentence}</p>
      {!answer ? (
        <div>
          <button
            type="button"
            disabled={loading}
            onClick={() => void ask()}
            className="mt-2 inline-flex min-h-10 items-center gap-1.5 rounded-full border border-[var(--ink)] bg-[var(--surface)] px-3.5 font-bold disabled:opacity-60"
          >
            {loading ? <Sparkles className="h-3.5 w-3.5 animate-pulse" /> : <HelpCircle className="h-3.5 w-3.5" />}
            {loading ? (slow ? 'Tardando más de lo normal…' : 'Pensando…') : <>¿Por qué aquí dice «<span lang={pack.id}>{focus}</span>»?</>}
          </button>
          <p className="mt-1.5 text-[11px] text-[var(--muted)]">
            {correctionMode === 'local_only'
              ? 'Modo «Solo local»: se explica con las notas del curso sin salir del dispositivo.'
              : 'Se enviará la frase al servidor de Klang para explicarla (o activa «Solo local» en Progreso).'}
          </p>
          {loading && slow && (
            <p className="mt-1.5 text-[11px] text-[var(--muted)]">
              Tardando más de lo normal… si no llega a tiempo, mostraremos la explicación local.
            </p>
          )}
        </div>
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
                ? 'Sin conexión: explicación local con las notas del curso.'
                : 'Explicación local con las notas del curso.'
              : 'Explicación generada con IA.'}
          </p>
        </div>
      )}
    </section>
  );
}
