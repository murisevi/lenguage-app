import { Check, Eye, Lightbulb, RotateCcw } from 'lucide-react';
import { useRef, useState } from 'react';
import { matchesCorrection, writingIssueLabelEs, type WritingFeedback, type WritingIssueKind } from '@lenguage/core';
import { useLearner } from '../state/LearnerProvider.tsx';

const MAX_REWRITE_LENGTH = 2000;

interface RewriteResult {
  text: string;
  matches: boolean;
}

/**
 * After a correction, the learner hides it and writes the sentence again from memory, with
 * up to three graded hints (rule, pattern, example). Each attempt is saved as an event.
 */
export function RewriteFromMemory({
  submissionId,
  feedback,
  onActiveChange,
}: {
  submissionId: string;
  feedback: WritingFeedback;
  /** True while the correction must stay hidden. */
  onActiveChange: (active: boolean) => void;
}) {
  const { pack, appendEvent } = useLearner();
  const [active, setActive] = useState(false);
  const [text, setText] = useState('');
  const [hintsUsed, setHintsUsed] = useState(0);
  const [result, setResult] = useState<RewriteResult | null>(null);
  const [saving, setSaving] = useState(false);
  const startedAt = useRef<number>(0);

  const kind: WritingIssueKind = feedback.issues[0]?.kind ?? 'other';
  const hints = pack.writingHints?.(kind) ?? [];

  const open = (value: boolean) => {
    setActive(value);
    onActiveChange(value);
    if (value) {
      setText('');
      setHintsUsed(0);
      setResult(null);
      startedAt.current = Date.now();
    }
  };

  const compare = async (event: React.FormEvent) => {
    event.preventDefault();
    const clean = text.trim();
    if (!clean || saving) return;
    setSaving(true);
    const matches = matchesCorrection(clean, feedback.correctedText);
    try {
      await appendEvent({
        kind: 'production_rewrite',
        payload: {
          submissionId,
          text: clean,
          matchesCorrection: matches,
          hintsUsed,
          durationMs: Math.max(0, Date.now() - startedAt.current),
        },
      });
      setResult({ text: clean, matches });
      onActiveChange(false);
    } finally {
      setSaving(false);
    }
  };

  if (!active) {
    return (
      <button
        type="button"
        onClick={() => open(true)}
        className="inline-flex min-h-11 items-center gap-1.5 self-start rounded-full bg-[var(--ink)] px-4 text-xs font-bold text-white"
      >
        <RotateCcw className="h-3.5 w-3.5" /> Reescríbela sin mirar
      </button>
    );
  }

  if (result) {
    return (
      <div role="status" className="flex flex-col gap-2 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 text-sm">
        <p className="font-display text-base font-extrabold">
          {result.matches ? (
            <span className="inline-flex items-center gap-1.5">
              <Check className="h-4 w-4" /> Igual que la corrección
            </span>
          ) : (
            'Compárala con la corrección'
          )}
        </p>
        {!result.matches && (
          <dl className="grid gap-1 text-xs">
            <dt className="font-semibold text-[var(--muted)]">Tu versión</dt>
            <dd lang={pack.id} className="font-semibold">{result.text}</dd>
            <dt className="font-semibold text-[var(--muted)]">Corrección</dt>
            <dd lang={pack.id} className="font-semibold">{feedback.correctedText}</dd>
          </dl>
        )}
        <p className="text-xs text-[var(--muted)]">
          {hintsUsed === 0 ? 'Sin pistas.' : `Con ${hintsUsed} ${hintsUsed === 1 ? 'pista' : 'pistas'}.`} En unos días te
          propondremos una frase nueva para usar otra vez {writingIssueLabelEs(kind)}.
        </p>
        <div className="flex flex-wrap gap-2">
          {!result.matches && (
            <button
              type="button"
              onClick={() => open(true)}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-[var(--ink)] px-4 text-xs font-bold text-white"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Intentar otra vez
            </button>
          )}
          <button
            type="button"
            onClick={() => open(false)}
            className="min-h-11 rounded-full border border-[var(--border)] px-4 text-xs font-bold"
          >
            Cerrar
          </button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={(event) => void compare(event)} className="flex flex-col gap-2 rounded-2xl border-2 border-[var(--ink)] bg-[var(--surface)] p-4">
      <p className="text-sm font-bold">Escribe la frase corregida de memoria</p>
      <p className="text-xs text-[var(--muted)]">La corrección está oculta. Si te atascas, abre una pista: primero la regla, luego el patrón y por último un ejemplo con otras palabras.</p>
      {hints.slice(0, hintsUsed).map((hint, index) => (
        <p key={index} className="flex items-start gap-2 rounded-xl bg-[var(--warm)] px-3 py-2 text-xs">
          <Lightbulb className="mt-0.5 h-3.5 w-3.5 flex-none" />
          <span>{hint}</span>
        </p>
      ))}
      <textarea
        rows={2}
        maxLength={MAX_REWRITE_LENGTH}
        lang={pack.id}
        aria-label="Frase corregida, escrita de memoria"
        value={text}
        onChange={(event) => setText(event.target.value)}
        className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3 text-sm"
      />
      <div className="flex flex-wrap items-center gap-2">
        {hintsUsed < hints.length && (
          <button
            type="button"
            onClick={() => setHintsUsed((value) => Math.min(hints.length, value + 1))}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-[var(--border)] px-4 text-xs font-bold"
          >
            <Lightbulb className="h-3.5 w-3.5" /> Pista {hintsUsed + 1} de {hints.length}
          </button>
        )}
        <button
          type="button"
          onClick={() => open(false)}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-[var(--border)] px-4 text-xs font-bold"
        >
          <Eye className="h-3.5 w-3.5" /> Ver la corrección
        </button>
        <button
          type="submit"
          disabled={!text.trim() || saving}
          className="ml-auto min-h-11 rounded-full bg-[var(--strand-output)] px-4 text-xs font-bold text-white disabled:opacity-50"
        >
          Comparar
        </button>
      </div>
    </form>
  );
}
