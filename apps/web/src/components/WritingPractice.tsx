import { AlertCircle, CloudOff, Plus, Send, Sparkles } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { makeCardKey, type WritingFeedback, type WritingIssueKind } from '@lenguage/core';
import { useLearner } from '../state/LearnerProvider.tsx';
import { readDisplayPrefs } from '../state/displayPrefs.ts';
import { buildShareableTask } from '../state/shareTask.ts';
import { RewriteFromMemory } from './RewriteFromMemory.tsx';

const MAX_WRITING_LENGTH = 2000;

const PROVIDER_LABEL: Record<WritingFeedback['provider'], string> = {
  local_heuristic: 'Revisión local por reglas',
  gemini: 'Corrección con IA · Gemini',
  anthropic: 'Corrección con IA · Claude',
  openai: 'Corrección con IA · OpenAI',
};

export function FeedbackCard({ feedback, responseText }: { feedback: WritingFeedback; responseText: string }) {
  const { pack, nodeMap, projection, preferences, remainingNewToday, enrollNodes } = useLearner();
  const [enrolling, setEnrolling] = useState(false);
  const [capNotice, setCapNotice] = useState<string | null>(null);
  const [deferredIds, setDeferredIds] = useState<string[]>([]);
  const enrollRef = useRef(false);

  const notes = feedback.grammarNoteIds.flatMap((id) => pack.grammarNotes.find((note) => note.id === id) ?? []);
  const reinforce = feedback.reinforceNodeIds.flatMap((id) => nodeMap.get(id) ?? []);
  const notEnrolled = reinforce.filter((node) => !projection.cards.has(makeCardKey(node.id, 'listening_meaning')));
  const changed = feedback.correctedText.trim() !== responseText.trim();

  const heading = feedback.isCorrect
    ? feedback.provider === 'local_heuristic'
      ? 'Sin errores en las reglas revisadas'
      : 'Correcto'
    : feedback.issues.length
      ? 'Corrección'
      : 'Revisión';

  const handleReinforce = async (nodeIds: string[], respectDailyCap: boolean) => {
    if (enrollRef.current || nodeIds.length === 0) return;
    enrollRef.current = true;
    setEnrolling(true);
    setCapNotice(null);
    try {
      const res = await enrollNodes(nodeIds, 'listening_meaning', 'feedback', { respectDailyCap });
      if (res.deferred.length > 0) {
        setDeferredIds(res.deferred);
        if (res.enrolled.length > 0) {
          setCapNotice(
            `Se añadieron ${res.enrolled.length} al repaso; ${res.deferred.length} quedaron fuera por tu límite diario (${preferences.maxNewPerDay}/día).`
          );
        } else {
          setCapNotice(
            `Has alcanzado tu límite de ${preferences.maxNewPerDay} palabras nuevas hoy.`
          );
        }
      } else {
        setDeferredIds([]);
      }
    } finally {
      enrollRef.current = false;
      setEnrolling(false);
    }
  };

  return (
    <div role="status" className="rounded-2xl border border-[var(--border)] bg-[var(--bg)] p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-display text-base font-extrabold">{heading}</p>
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
        <div className="mt-3 flex flex-col gap-2 border-t border-[var(--border)] pt-3 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold">Para reforzar:</span>
            {reinforce.map((node) => (
              <span key={node.id} className="rounded-full bg-[var(--surface)] px-2.5 py-0.5">
                <span lang={pack.id} className="font-bold">{node.display}</span> · {node.glossEs}
              </span>
            ))}
            {notEnrolled.length > 0 ? (
              <button
                type="button"
                disabled={enrolling}
                onClick={() => void handleReinforce(notEnrolled.map((node) => node.id), true)}
                className="ml-auto inline-flex h-9 items-center gap-1 rounded-full bg-[var(--ink)] px-3 font-bold text-white disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" /> Añadir {notEnrolled.length} al repaso
              </button>
            ) : (
              <span className="ml-auto text-[var(--muted)]">Ya están en tu repaso</span>
            )}
          </div>
          {notEnrolled.length > 0 && !capNotice && (
            <p className="text-[11px] text-[var(--muted)]">
              {remainingNewToday > 0
                ? `Te quedan ${remainingNewToday} palabras nuevas disponibles hoy.`
                : `Ya has alcanzado tu límite de ${preferences.maxNewPerDay} palabras nuevas hoy.`}
            </p>
          )}
          {capNotice && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--warm)] px-3 py-2 text-xs">
              <span>{capNotice}</span>
              {deferredIds.length > 0 && (
                <button
                  type="button"
                  disabled={enrolling}
                  onClick={() => void handleReinforce(deferredIds, false)}
                  className="rounded-full border border-[var(--ink)] bg-[var(--surface)] px-2.5 py-1 font-bold disabled:opacity-50"
                >
                  Añadir igualmente
                </button>
              )}
            </div>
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
  /** Optional A0 scaffold: starter sentence frames and word chips inserted into the input on tap. */
  starterFrames?: string[];
  wordBank?: string[];
  onSubmitted?: () => void;
  /** Draft restored from a saved position (another session or device). */
  initialText?: string;
  onDraftChange?: (text: string) => void;
  /** Set when this sentence practises again an issue corrected days before. */
  followUpOf?: string;
  focusKind?: WritingIssueKind;
}

interface SentWritingState {
  submissionId: string;
  responseText: string;
  feedback: WritingFeedback | null;
  error?: string;
  isClientError?: boolean;
}

/**
 * Short written answer with immediate feedback. The answer is stored locally first; without a
 * connection it stays queued and the correction appears here (and in Progreso) after reconnecting.
 */
export function WritingPractice({
  prompt,
  contentId,
  placeholder = 'Escribe aquí en danés…',
  large = false,
  starterFrames,
  wordBank,
  onSubmitted,
  initialText,
  onDraftChange,
  followUpOf,
  focusKind,
}: WritingPracticeProps) {
  const { pack, projection, submitWriting } = useLearner();
  const [text, setText] = useState(initialText ?? '');
  const onDraftChangeRef = useRef(onDraftChange);
  onDraftChangeRef.current = onDraftChange;
  useEffect(() => {
    onDraftChangeRef.current?.(text);
  }, [text]);
  const [sending, setSending] = useState(false);
  const [slow, setSlow] = useState(false);
  const [sent, setSent] = useState<SentWritingState | null>(null);
  const [showScaffold, setShowScaffold] = useState(true);
  const [rewriting, setRewriting] = useState(false);
  const [sharedNotice, setSharedNotice] = useState<string | null>(null);
  const startedAt = useRef<number | null>(null);
  const sendingRef = useRef(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    setShowScaffold(true);
  }, [prompt]);

  const insertSnippet = (snippet: string, mode: 'append' | 'replace_or_append') => {
    startedAt.current ??= Date.now();
    setText((prev) => {
      const clean = snippet.replace(/___/g, '').replace(/\s+/g, ' ').trim();
      if (!prev.trim() || (mode === 'replace_or_append' && prev.trim().length < 2)) {
        return clean.slice(0, MAX_WRITING_LENGTH);
      }
      const sep = prev.endsWith(' ') || prev.endsWith('\n') ? '' : ' ';
      return `${prev}${sep}${clean}`.slice(0, MAX_WRITING_LENGTH);
    });
    textareaRef.current?.focus();
  };

  const stored = sent ? projection.productionSubmissions.find((entry) => entry.eventId === sent.submissionId) : undefined;
  const feedback = stored?.feedback ?? sent?.feedback ?? null;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const responseText = text.trim();
    if (!responseText || sendingRef.current) return;
    sendingRef.current = true;
    setSending(true);
    setSlow(false);
    try {
      const elapsed = Date.now() - (startedAt.current ?? Date.now());
      const result = await submitWriting({
        prompt,
        responseText,
        contentId,
        durationMs: Math.min(45 * 60_000, Math.max(15_000, elapsed)),
        onSlow: () => setSlow(true),
        followUpOf,
        focusKind,
      });
      setSent({ ...result, responseText });
      if (!result.isClientError) {
        onSubmitted?.();
      }
    } finally {
      sendingRef.current = false;
      setSending(false);
      setSlow(false);
    }
  };

  if (sent) {
    return (
      <div className="flex flex-col gap-3">
        <p lang={pack.id} className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3 text-sm">{sent.responseText}</p>
        {feedback ? (
          <>
            {!rewriting && <FeedbackCard feedback={feedback} responseText={sent.responseText} />}
            {feedback.correctedText.trim() !== sent.responseText.trim() && (
              <RewriteFromMemory submissionId={sent.submissionId} feedback={feedback} onActiveChange={setRewriting} />
            )}
          </>
        ) : sent.isClientError ? (
          <p role="alert" className="flex items-start gap-2 rounded-2xl border border-[var(--strand-output)]/40 bg-[var(--strand-output)]/10 px-4 py-3 text-xs font-semibold text-[var(--ink)]">
            <AlertCircle className="mt-0.5 h-4 w-4 flex-none text-[var(--strand-output)]" />
            <span>{sent.error || 'El servidor no pudo revisar esta respuesta. Revisa el texto e inténtalo de nuevo.'}</span>
          </p>
        ) : (
          <p role="status" className="flex items-start gap-2 rounded-2xl bg-[var(--warm)] px-4 py-3 text-xs font-semibold">
            <CloudOff className="mt-0.5 h-4 w-4 flex-none" />
            Respuesta guardada en este dispositivo. No hay conexión con el servidor: la corrección se pedirá sola al reconectar y aparecerá aquí y en Progreso.
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          {sent.isClientError && (
            <button
              type="button"
              onClick={() => {
                setText(sent.responseText);
                setSent(null);
              }}
              className="rounded-full bg-[var(--ink)] px-4 py-2 text-xs font-bold text-white"
            >
              Editar respuesta
            </button>
          )}
          <button
            type="button"
            onClick={async () => {
              const md = buildShareableTask({
                taskId: sent.submissionId,
                titleEs: 'Práctica escrita',
                promptEs: prompt,
                responseText: sent.responseText,
                languageId: pack.id,
              });
              try {
                await navigator.clipboard.writeText(md);
                setSharedNotice('Copiado para compartir con profesor o tándem.');
              } catch {
                setSharedNotice('No se pudo copiar al portapapeles.');
              }
            }}
            className="min-h-11 rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-xs font-bold"
          >
            Compartir con profesor o tándem
          </button>
          <button
            type="button"
            onClick={() => {
              setSent(null);
              setRewriting(false);
              setSharedNotice(null);
              setText('');
              startedAt.current = null;
            }}
            className="self-start rounded-full border border-[var(--border)] px-4 py-2 text-xs font-bold"
          >
            Escribir otra respuesta
          </button>
        </div>
        {sharedNotice && <p role="status" className="text-xs font-semibold text-[var(--strand-study)]">{sharedNotice}</p>}
      </div>
    );
  }

  const hasScaffold = Boolean((starterFrames && starterFrames.length > 0) || (wordBank && wordBank.length > 0));
  const correctionMode = readDisplayPrefs().correctionMode;

  return (
    <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-2.5">
      {hasScaffold && (
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--warm)]/60 p-3.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold text-[var(--ink)]">Apoyo opcional para arrancar</span>
            <button
              type="button"
              onClick={() => setShowScaffold((v) => !v)}
              className="rounded-full bg-[var(--surface)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--muted)] hover:text-[var(--ink)]"
            >
              {showScaffold ? 'Ocultar ayuda' : 'Ver ayuda'}
            </button>
          </div>
          {showScaffold && (
            <div className="mt-2.5 flex flex-col gap-2.5">
              {starterFrames && starterFrames.length > 0 && (
                <div className="flex flex-col gap-1.5">
                  <p className="text-[11px] font-semibold text-[var(--muted)]">
                    Plantillas (toca para copiar y completar):
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {starterFrames.map((frame, i) => (
                      <button
                        key={i}
                        type="button"
                        disabled={sending}
                        lang={pack.id}
                        onClick={() => insertSnippet(frame, 'replace_or_append')}
                        className="rounded-xl border border-[var(--ink)]/25 bg-[var(--surface)] px-2.5 py-1.5 text-left text-xs font-semibold text-[var(--ink)] transition hover:border-[var(--ink)] disabled:opacity-50"
                      >
                        {frame}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {wordBank && wordBank.length > 0 && (
                <div className="flex flex-col gap-1.5">
                  <p className="text-[11px] font-semibold text-[var(--muted)]">
                    Palabras útiles de esta unidad:
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {wordBank.map((word, i) => (
                      <button
                        key={i}
                        type="button"
                        disabled={sending}
                        lang={pack.id}
                        onClick={() => insertSnippet(word, 'append')}
                        className="rounded-full border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1 text-xs font-bold text-[var(--ink)] transition hover:border-[var(--ink)] disabled:opacity-50"
                      >
                        + {word}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
      <div className="flex flex-col gap-1">
        <textarea
          ref={textareaRef}
          rows={large ? 4 : 3}
          maxLength={MAX_WRITING_LENGTH}
          lang={pack.id}
          aria-label="Tu respuesta en danés"
          placeholder={placeholder}
          value={text}
          disabled={sending}
          onChange={(event) => {
            startedAt.current ??= Date.now();
            setText(event.target.value);
          }}
          className={`rounded-2xl bg-[var(--surface)] p-3 disabled:opacity-60 ${large ? 'border-2 border-[var(--ink)] text-base font-medium' : 'border border-[var(--border)] text-sm'}`}
        />
        <div className="flex items-center justify-between text-[11px] text-[var(--muted)]">
          <span>
            {sending && slow ? 'Tardando más de lo normal…' : ''}
          </span>
          <span
            className={`tabular-nums ${text.length >= MAX_WRITING_LENGTH - 200 ? 'font-bold text-[var(--strand-output)]' : ''}`}
          >
            {text.length}/{MAX_WRITING_LENGTH}
          </span>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {pack.specialChars.map((ch) => (
          <button
            key={ch}
            type="button"
            disabled={sending || text.length >= MAX_WRITING_LENGTH}
            onClick={() =>
              setText((previous) => (previous.length < MAX_WRITING_LENGTH ? previous + ch : previous))
            }
            className="font-display h-10 w-10 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-base font-bold disabled:opacity-40"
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
      <p className="text-[11px] text-[var(--muted)]">
        {correctionMode === 'local_only'
          ? 'Modo «Solo local»: se revisa en este dispositivo sin enviar tu texto al servidor.'
          : 'Se enviará al servidor de Klang para corrección (puedes elegir «Solo local» en Progreso).'}
      </p>
    </form>
  );
}
