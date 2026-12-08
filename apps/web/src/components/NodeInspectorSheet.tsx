import { Check, Plus, Sparkles, Volume2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  isLearnerDefinedNodeId,
  makeCardKey,
  type KnowledgeNode,
} from '@lenguage/core';
import { useAudioPlayback } from '../audio/speechEngine.ts';
import { PlaybackSpeedControl } from './PlaybackSpeedControl.tsx';
import { TutorPanel, type TutorContext } from './TutorPanel.tsx';
import { MISSING_GLOSS, useLearner } from '../state/LearnerProvider.tsx';

/** Prefix of placeholder nodes for proper names and figures, which are not part of the lexicon. */
export const NON_LEXICAL_PREFIX = 'nonlexical:';

interface NodeInspectorSheetProps {
  node: KnowledgeNode | null;
  mweNodes?: KnowledgeNode[];
  contentId: string;
  sentenceId?: string;
  onClose: () => void;
  onSelectNode: (node: KnowledgeNode) => void;
  onAddedToSrs?: (nodeId: string) => void;
  /** Sentence the word was tapped in; enables «¿Por qué aquí dice X?». */
  tutor?: TutorContext;
}

export function NodeInspectorSheet({
  node,
  mweNodes = [],
  contentId,
  sentenceId,
  onClose,
  onSelectNode,
  onAddedToSrs,
  tutor,
}: NodeInspectorSheetProps) {
  const { pack, projection, nodeMap, appendEvent } = useLearner();
  const audio = useAudioPlayback();
  const stopAudio = audio.stop;
  const [glossDraft, setGlossDraft] = useState('');
  useEffect(() => stopAudio(), [node?.id, stopAudio]);
  useEffect(() => setGlossDraft(''), [node?.id]);

  if (!node) return null;
  // The learner may have saved a meaning after the sheet opened.
  const shown = nodeMap.get(node.id) ?? node;
  const isNonLexical = node.id.startsWith(NON_LEXICAL_PREFIX);
  const isLearnerWord = isLearnerDefinedNodeId(node.id);
  const hasOwnGloss = isLearnerWord && shown.glossEs !== MISSING_GLOSS;

  const progress = projection.nodes.get(node.id);
  const hasCard = projection.cards.has(makeCardKey(node.id, 'listening_meaning'));
  const isKnown = progress?.status === 'known';

  const compoundEdges = pack.edges.filter(
    (e) => e.sourceId === node.id && e.relation === 'compound_of'
  );
  const confusableEdges = pack.edges.filter(
    (e) =>
      (e.sourceId === node.id || e.targetId === node.id) &&
      e.relation === 'confuses_with'
  );
  const grammarNote = node.grammarNoteId
    ? pack.grammarNotes.find((g) => g.id === node.grammarNoteId)
    : undefined;

  const saveGloss = async () => {
    const glossEs = glossDraft.trim();
    if (!glossEs) return;
    await appendEvent({ kind: 'node_annotated', payload: { nodeId: node.id, display: shown.display, glossEs } });
    setGlossDraft('');
  };

  const handleAddToSrs = async () => {
    if (isLearnerWord && glossDraft.trim()) await saveGloss();
    await appendEvent({
      kind: 'node_lookup',
      payload: { nodeId: node.id, contentId, sentenceId, addedToSrs: true },
    });
    onAddedToSrs?.(node.id);
  };

  const handleToggleKnown = async () => {
    await appendEvent({
      kind: 'node_marked_known',
      payload: { nodeId: node.id, known: !isKnown },
    });
  };

  return (
    <div className="fixed inset-x-0 bottom-0 z-40 mx-auto w-full max-w-2xl rounded-t-3xl border-t-2 border-[var(--ink)] bg-[var(--surface)] px-5 pb-6 pt-3 shadow-2xl md:static md:rounded-3xl md:border-2 md:shadow-none">
      <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-[var(--border)] md:hidden" />

      {/* MWE chunk switcher if the clicked token belongs to a formulaic expression */}
      {mweNodes.length > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-1.5 rounded-2xl bg-[var(--warm)] px-3 py-2 text-xs">
          <Sparkles className="h-3.5 w-3.5 text-[var(--strand-output)]" />
          <span className="font-semibold">Expresión completa:</span>
          {mweNodes.map((mwe) => (
            <button
              key={mwe.id}
              type="button"
              onClick={() => onSelectNode(mwe)}
              className={`rounded-full px-2.5 py-0.5 font-bold transition ${
                mwe.id === node.id
                  ? 'bg-[var(--ink)] text-white'
                  : 'bg-[var(--surface)] text-[var(--ink)] hover:opacity-80'
              }`}
            >
              {mwe.display}
            </button>
          ))}
        </div>
      )}

      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h3 lang={pack.id} className="font-display text-2xl font-extrabold tracking-tight">
              {shown.display}
            </h3>
            {node.kind === 'mwe' && (
              <span className="rounded-full bg-[var(--warm)] px-2 py-0.5 text-[11px] font-bold">
                chunk
              </span>
            )}
          </div>
          <p className={`mt-0.5 text-sm font-semibold ${isLearnerWord && !hasOwnGloss ? 'text-[var(--muted)]' : ''}`}>
            {shown.glossEs}{' '}
            {node.partOfSpeech && (
              <span className="font-normal text-[var(--muted)]">· {node.partOfSpeech}</span>
            )}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-label={node.audioUrl ? `Oír ${node.display}` : `Oír ${node.display} con la voz del dispositivo`}
            onClick={() => audio.play([node.audioUrl
              ? { url: node.audioUrl }
              : { text: node.display, langTag: pack.bcp47SpeechTag }])}
            className="flex h-11 w-11 items-center justify-center rounded-full border-2 border-[var(--ink)] bg-[var(--strand-fluency)] text-[var(--ink)]"
          >
            <Volume2 className="h-5 w-5" />
          </button>
          <button
            type="button"
            aria-label="Cerrar ficha"
            onClick={onClose}
            className="flex h-10 w-10 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--ink)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
      <div className="mt-2">
        <PlaybackSpeedControl />
      </div>
      {!node.audioUrl && <p className="mt-2 text-xs text-[var(--muted)]">Audio con voz del dispositivo</p>}
      {audio.error && <p role="status" className="mt-2 text-xs text-[var(--strand-output)]">{audio.error}</p>}

      {node.ipa && (
        <p lang="da-fonipa" className="font-ipa mt-2 text-lg text-[var(--ink)]">
          {node.ipa}
        </p>
      )}

      {/* Orthography & verified articulation hints */}
      {node.orthographyHints && node.orthographyHints.length > 0 && (
        <dl className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
          {node.orthographyHints.map((hint, i) => (
            <div
              key={i}
              className="flex items-center gap-2.5 rounded-xl bg-[var(--warm)] px-3 py-2"
            >
              <dt className="font-ipa min-w-[24px] text-center text-base font-semibold">
                {hint.symbol}
              </dt>
              <dd className="text-xs leading-snug">{hint.noteEs}</dd>
            </div>
          ))}
        </dl>
      )}

      {/* Compound breakdown */}
      {compoundEdges.length > 0 && (
        <div className="mt-3 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-xs">
          <span className="font-bold">Compuesto: </span>
          {compoundEdges.map((edge, idx) => {
            const target = nodeMap.get(edge.targetId);
            return (
              <span key={edge.targetId}>
                {idx > 0 && ' + '}
                <button
                  type="button"
                  onClick={() => target && onSelectNode(target)}
                  className="font-semibold underline decoration-dotted"
                >
                  {edge.noteEs ?? target?.display ?? edge.targetId}
                </button>
              </span>
            );
          })}
        </div>
      )}

      {/* Confusable pairs */}
      {confusableEdges.length > 0 && (
        <div className="mt-2 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-xs text-[var(--muted)]">
          <strong className="text-[var(--ink)]">Atención al oído: </strong>
          {confusableEdges.map((e) => e.noteEs).join(' ')}
        </div>
      )}

      {/* Just-in-time brief grammar note */}
      {grammarNote && (
        <details className="mt-2 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-xs">
          <summary className="cursor-pointer font-bold text-[var(--ink)]">
            Nota gramatical: {grammarNote.titleEs}
          </summary>
          <p className="mt-1.5 leading-relaxed text-[var(--muted)]">{grammarNote.summaryEs}</p>
        </details>
      )}

      {isLearnerWord && (
        <form
          className="mt-3 flex flex-wrap items-end gap-2 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-xs"
          onSubmit={(event) => {
            event.preventDefault();
            void saveGloss();
          }}
        >
          <label className="flex min-w-0 flex-1 flex-col gap-1 font-semibold">
            {hasOwnGloss ? 'Cambiar tu significado' : 'Tu significado (fuera del léxico A0)'}
            <input
              value={glossDraft}
              onChange={(event) => setGlossDraft(event.target.value)}
              placeholder="Ej. ama, quiere"
              className="h-10 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 text-sm font-normal"
            />
          </label>
          <button type="submit" disabled={!glossDraft.trim()} className="h-10 rounded-full border border-[var(--ink)] px-3 font-bold disabled:opacity-40">
            Guardar
          </button>
        </form>
      )}

      {tutor && <TutorPanel key={`${tutor.sentence}|${tutor.focus}`} {...tutor} />}

      {/* Explicit actions: consulting NEVER auto-penalizes */}
      {!isNonLexical && <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-3">
        <p className="text-xs text-[var(--muted)]">
          {isKnown
            ? 'Marcada como conocida.'
            : hasCard
              ? 'Ya está en tu repaso activo (FSRS).'
              : 'Solo consulta · no penaliza tu memoria.'}
        </p>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handleToggleKnown()}
            className={`inline-flex h-10 items-center gap-1.5 rounded-full border px-3.5 text-xs font-bold transition ${
              isKnown
                ? 'border-[var(--strand-input)] bg-[var(--strand-input)] text-white'
                : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--ink)]'
            }`}
          >
            <Check className="h-3.5 w-3.5" />
            {isKnown ? 'Conocida' : 'Ya la sé'}
          </button>

          {!hasCard && !isKnown && (
            <button
              type="button"
              onClick={() => void handleAddToSrs()}
              className="inline-flex h-10 items-center gap-1.5 rounded-full bg-[var(--ink)] px-4 text-xs font-bold text-white transition hover:opacity-90"
            >
              <Plus className="h-3.5 w-3.5" />
              Añadir al repaso
            </button>
          )}
        </div>
      </div>}
    </div>
  );
}
