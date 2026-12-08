import { CloudOff, Plus, Send, Sparkles } from 'lucide-react';
import { useRef, useState } from 'react';
import { makeCardKey, type WritingFeedback } from '@lenguage/core';
import { useLearner } from '../state/LearnerProvider.tsx';

const PROVIDER_LABEL: Record<WritingFeedback['provider'], string> = {
  local_heuristic: 'Revisión local por reglas',
  gemini: 'Corrección con IA · Gemini',
  anthropic: 'Corrección con IA · Claude',
  openai: 'Corrección con IA · OpenAI',
};

export function FeedbackCard({ feedback, responseText }: { feedback: WritingFeedback; responseText: string }) {
  const { pack, nodeMap, projection, enrollNodes } = useLearner();
  const notes = feedback.grammarNoteIds.flatMap((id) => pack.grammarNotes.find((note) => note.id === id) ?? []);
  const reinforce = feedback.reinforceNodeIds.flatMap((id) => nodeMap.get(id) ?? []);
  const notEnrolled = reinforce.filter((node) => !projection.cards.has(makeCardKey(node.id, 'listening_meaning')));
  const changed = feedback.correctedText.trim() !== responseText.trim();

  return (
    <div role="status" className="rounded-2xl border border-[var(--border)] bg-[var(--bg)] p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-display text-base font-extrabold">
          {feedback.isCorrect ? 'Correcto' : feedback.issues.length ? 'Corrección' : 'Revisión'}
        </p>
        <span className="rounded-full bg-[var(--surface)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--muted)]">
          {PROVIDER_LABEL[feedback.provider]}
        </span>
      </div>
      {changed && (
        <p className="mt-2">
          <span className="text-xs font-semibold text-[var(--muted)]">Forma corregida · </span>
          <span lang={pack.id} className="font-semibold">{feedback.correctedText}</span>
        </p>
      )}
      {feedback.naturalAlternative && (
        <p className="mt-1">
          <span className="text-xs font-semibold text-[var(--muted)]">Como lo diría un nativo · </span>
          <span lang={pack.id}>{feedback.naturalAlternative}</span>
        </p>
      )}
      <p className="mt-2 leading-relaxed">{feedback.explanation}</p>

      {feedback.issues.length > 0 && (
        <ul className="mt-3 space-y-1.5 border-t border-[var(--border)] pt-3 text-xs">
          {feedback.issues.map((issue, index) => (
            <li key={index}>
              <span lang={pack.id} className="line-through decoration-[var(--strand-output)]">{issue.original}</span>
              {' → '}
              <strong lang={pack.id}>{issue.correction}</strong>
              <span className="block text-[var(--muted)]">{issue.noteEs}</span>
            </li>
          ))}
        </ul>
      )}

      {notes.map((note) => (
        <details key={note.id} className="mt-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs">
          <summary className="cursor-pointer font-bold">Nota gramatical: {note.titleEs}</summary>
          <p className="mt-1.5 leading-relaxed text-[var(--muted)]">{note.summaryEs}</p>
          {note.examples[0] && (
            <p className="mt-1">
              <span lang={pack.id} className="font-semibold">{note.examples[0].target}</span> · {note.examples[0].translationEs}
            </p>
          )}
        </details>
      ))}

      {reinforce.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-[var(--border)] pt-3 text-xs">
          <span className="font-semibold">Para reforzar:</span>
          {reinforce.map((node) => (
            <span key={node.id} className="rounded-full bg-[var(--surface)] px-2.5 py-0.5">
              <span lang={pack.id} className="font-bold">{node.display}</span> · {node.glossEs}
            </span>
          ))}
          {notEnrolled.length > 0 ? (
            <button
              type="button"
              onClick={() => void enrollNodes(notEnrolled.map((node) => node.id), 'listening_meaning', 'feedback')}
              className="ml-auto inline-flex h-9 items-center gap-1 rounded-full bg-[var(--ink)] px-3 font-bold text-white"
            >
              <Plus className="h-3.5 w-3.5" /> Añadir {notEnrolled.length} al repaso
            </button>
          ) : (
            <span className="ml-auto text-[var(--muted)]">Ya están en tu repaso</span>
          )}
        </div>
      )}
    </div>
  );
}

interface WritingPracticeProps {
  prompt: string;
  contentId?: string;
  placeholder?: string;
  large?: boolean;
  onSubmitted?: () => void;
}

/**
 * Short written answer with immediate feedback. The answer is stored locally first; without a
 * connection it stays queued and the correction appears here (and in Progreso) after reconnecting.
 */
export function WritingPractice({ prompt, contentId, placeholder = 'Escribe aquí en danés…', large = false, onSubmitted }: WritingPracticeProps) {
  const { pack, projection, submitWriting } = useLearner();
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<{ submissionId: string; responseText: string; feedback: WritingFeedback | null } | null>(null);
  const startedAt = useRef<number | null>(null);

  const stored = sent ? projection.productionSubmissions.find((entry) => entry.eventId === sent.submissionId) : undefined;
  const feedback = stored?.feedback ?? sent?.feedback ?? null;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const responseText = text.trim();
    if (!responseText || sending) return;
    setSending(true);
    const elapsed = Date.now() - (startedAt.current ?? Date.now());
    const result = await submitWriting({
      prompt,
      responseText,
      contentId,
      durationMs: Math.min(45 * 60_000, Math.max(15_000, elapsed)),
    });
    setSent({ ...result, responseText });
    setSending(false);
    onSubmitted?.();
  };

  if (sent) {
    return (
      <div className="flex flex-col gap-3">
        <p lang={pack.id} className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3 text-sm">{sent.responseText}</p>
        {feedback ? (
          <FeedbackCard feedback={feedback} responseText={sent.responseText} />
        ) : (
          <p role="status" className="flex items-start gap-2 rounded-2xl bg-[var(--warm)] px-4 py-3 text-xs font-semibold">
            <CloudOff className="mt-0.5 h-4 w-4 flex-none" />
            Respuesta guardada en este dispositivo. No hay conexión con el servidor: la corrección se pedirá sola al reconectar y aparecerá aquí y en Progreso.
          </p>
        )}
        <button
          type="button"
          onClick={() => {
            setSent(null);
            setText('');
            startedAt.current = null;
          }}
          className="self-start rounded-full border border-[var(--border)] px-4 py-2 text-xs font-bold"
        >
          Escribir otra respuesta
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-2.5">
      <textarea
        rows={large ? 4 : 3}
        lang={pack.id}
        aria-label="Tu respuesta en danés"
        placeholder={placeholder}
        value={text}
        onChange={(event) => {
          startedAt.current ??= Date.now();
          setText(event.target.value);
        }}
        className={`rounded-2xl bg-[var(--surface)] p-3 ${large ? 'border-2 border-[var(--ink)] text-base font-medium' : 'border border-[var(--border)] text-sm'}`}
      />
      <div className="flex flex-wrap items-center gap-1.5">
        {pack.specialChars.map((ch) => (
          <button
            key={ch}
            type="button"
            onClick={() => setText((previous) => previous + ch)}
            className="font-display h-10 w-10 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-base font-bold"
          >
            {ch}
          </button>
        ))}
        <button
          type="submit"
          disabled={sending || !text.trim()}
          className="ml-auto inline-flex h-11 items-center gap-1.5 rounded-full bg-[var(--strand-output)] px-4 text-sm font-bold text-white disabled:opacity-50"
        >
          {sending ? <Sparkles className="h-4 w-4 animate-pulse" /> : <Send className="h-4 w-4" />}
          {sending ? 'Revisando…' : 'Comprobar ahora'}
        </button>
      </div>
    </form>
  );
}
