import { buildConfusableDrill, type KnowledgeNode, type NodeId } from '@lenguage/core';
import { Check, RotateCcw, Volume2, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useAudioPlayback } from '../audio/speechEngine.ts';
import { useLearner } from '../state/LearnerProvider.tsx';

interface ConfusablesDrillProps {
  nodeA: KnowledgeNode;
  nodeB: KnowledgeNode;
  onClose: () => void;
}

/** Short inline drill contrasting two confusable words in real sentences. */
export function ConfusablesDrill({ nodeA, nodeB, onClose }: ConfusablesDrillProps) {
  const { pack, allContents, nodeMap } = useLearner();
  const audio = useAudioPlayback();
  const items = useMemo(
    () => buildConfusableDrill(nodeA.id, nodeB.id, allContents, pack.nodes).slice(0, 6),
    [nodeA.id, nodeB.id, allContents, pack.nodes]
  );

  const [index, setIndex] = useState(0);
  const [picked, setPicked] = useState<NodeId | null>(null);
  const [correctCount, setCorrectCount] = useState(0);
  const [finished, setFinished] = useState(false);

  const playWord = (node: KnowledgeNode) => {
    audio.play([node.audioUrl ? { url: node.audioUrl } : { text: node.display, langTag: pack.bcp47SpeechTag }]);
  };

  if (items.length === 0) {
    return (
      <div className="mt-3 rounded-2xl border border-[var(--border)] bg-[var(--bg)] p-3 text-xs">
        <div className="flex items-center justify-between gap-2">
          <p className="font-bold">Contraste: {nodeA.display} / {nodeB.display}</p>
          <button
            type="button"
            aria-label="Cerrar práctica de confusiones"
            onClick={onClose}
            className="flex h-11 w-11 items-center justify-center rounded-full text-[var(--muted)] hover:text-[var(--ink)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <p className="mt-1 text-[var(--muted)]">
          Todavía no hay frases con estas palabras en tu biblioteca. Escucha las dos para notar la diferencia:
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          {[nodeA, nodeB].map((n) => (
            <button
              key={n.id}
              type="button"
              onClick={() => playWord(n)}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3.5 font-bold"
            >
              <Volume2 className="h-3.5 w-3.5" />
              <span lang={pack.id}>{n.display}</span> ({n.glossEs})
            </button>
          ))}
        </div>
      </div>
    );
  }

  if (finished) {
    return (
      <div className="mt-3 rounded-2xl border border-[var(--border)] bg-[var(--warm)] p-3.5 text-xs">
        <div className="flex items-center justify-between gap-2">
          <p className="font-bold text-sm">
            Contraste completado: {correctCount}/{items.length} aciertos
          </p>
          <button
            type="button"
            aria-label="Cerrar práctica de confusiones"
            onClick={onClose}
            className="flex h-11 w-11 items-center justify-center rounded-full text-[var(--muted)] hover:text-[var(--ink)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="mt-2 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              setIndex(0);
              setPicked(null);
              setCorrectCount(0);
              setFinished(false);
            }}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-[var(--ink)] px-4 font-bold text-white"
          >
            <RotateCcw className="h-3.5 w-3.5" /> Repetir contraste
          </button>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-11 items-center rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 font-bold"
          >
            Cerrar
          </button>
        </div>
      </div>
    );
  }

  const current = items[index]!;
  const isCorrect = picked === current.answer;

  const choose = (optionId: NodeId) => {
    if (picked !== null) return;
    setPicked(optionId);
    if (optionId === current.answer) setCorrectCount((c) => c + 1);
  };

  const next = () => {
    setPicked(null);
    if (index + 1 >= items.length) {
      setFinished(true);
    } else {
      setIndex((i) => i + 1);
    }
  };

  return (
    <div className="mt-3 flex flex-col gap-2.5 rounded-2xl border border-[var(--ink)]/30 bg-[var(--bg)] p-3.5 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="font-bold">
          Practicar confusión ({index + 1}/{items.length})
        </span>
        <button
          type="button"
          aria-label="Cerrar práctica de confusiones"
          onClick={onClose}
          className="flex h-11 w-11 items-center justify-center rounded-full text-[var(--muted)] hover:text-[var(--ink)]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <p lang={pack.id} className="text-base font-bold text-[var(--ink)]">
        {picked ? current.fullSentence : current.sentence}
      </p>
      <p className="text-[var(--muted)]">{current.translationEs}</p>

      <div className="grid grid-cols-2 gap-2">
        {current.options.map((optId) => {
          const optNode = nodeMap.get(optId) ?? (optId === nodeA.id ? nodeA : nodeB);
          const selected = picked === optId;
          const right = optId === current.answer;
          let style = 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]';
          if (picked) {
            if (right) style = 'border-[var(--strand-input)] bg-[var(--strand-input)]/15 text-[var(--ink)]';
            else if (selected) style = 'border-[var(--strand-output)] bg-[var(--strand-output)]/15 text-[var(--ink)]';
          }
          return (
            <button
              key={optId}
              type="button"
              disabled={picked !== null}
              onClick={() => choose(optId)}
              className={`flex min-h-11 flex-col items-start justify-center rounded-xl border-2 px-3 py-2 text-left transition ${style}`}
            >
              <span lang={pack.id} className="text-sm font-extrabold">{optNode.display}</span>
              <span className="text-[11px] text-[var(--muted)]">{optNode.glossEs}</span>
            </button>
          );
        })}
      </div>

      {picked && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <span className="inline-flex items-center gap-1 font-bold">
            {isCorrect ? (
              <>
                <Check className="h-4 w-4 text-[var(--strand-input)]" /> Correcto
              </>
            ) : (
              <>Era «{(nodeMap.get(current.answer) ?? nodeA).display}»</>
            )}
          </span>
          <button
            type="button"
            onClick={next}
            className="inline-flex min-h-11 items-center rounded-full bg-[var(--ink)] px-4 font-bold text-white"
          >
            {index + 1 >= items.length ? 'Ver resultado' : 'Siguiente'}
          </button>
        </div>
      )}
    </div>
  );
}
