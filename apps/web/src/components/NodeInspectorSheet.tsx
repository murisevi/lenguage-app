import { Check, Plus, Sparkles, Volume2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  isLearnerDefinedNodeId,
  makeCardKey,
  nodeContext,
  type KnowledgeNode,
  type NodeEdgeRelation,
} from '@lenguage/core';
import { useAudioPlayback } from '../audio/speechEngine.ts';
import { ConfusablesDrill } from './ConfusablesDrill.tsx';
import { PlaybackSpeedControl } from './PlaybackSpeedControl.tsx';
import { TutorPanel, type TutorContext } from './TutorPanel.tsx';
import { MISSING_GLOSS, useLearner } from '../state/LearnerProvider.tsx';

const RELATION_LABEL: Record<NodeEdgeRelation, string> = {
  inflection_of: 'flexión',
  compound_of: 'compuesto',
  contains: 'contiene',
  confuses_with: 'se confunde con',
  requires: 'pide',
};

/** Prefix of placeholder nodes for proper names and figures, which are not part of the lexicon. */
export const NON_LEXICAL_PREFIX = 'nonlexical:';

const MAX_GLOSS_LENGTH = 300;
const MAX_DISPLAY_LENGTH = 120;
const SWIPE_CLOSE_THRESHOLD_PX = 72;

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
  contentId: _contentId,
  sentenceId: _sentenceId,
  onClose,
  onSelectNode,
  onAddedToSrs,
  tutor,
}: NodeInspectorSheetProps) {
  const { pack, projection, events, allContents, nodeMap, preferences, remainingNewToday, appendEvent, enrollNodes } = useLearner();
  const audio = useAudioPlayback();
  const stopAudio = audio.stop;

  const [glossDraft, setGlossDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const [capNotice, setCapNotice] = useState<string | null>(null);
  const [glossRequiredHint, setGlossRequiredHint] = useState(false);
  const [dragOffset, setDragOffset] = useState(0);
  const [drillTarget, setDrillTarget] = useState<KnowledgeNode | null>(null);

  const savingRef = useRef(false);
  const touchStartYRef = useRef<number | null>(null);
  const glossInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => stopAudio(), [node?.id, stopAudio]);
  useEffect(() => {
    setGlossDraft('');
    setCapNotice(null);
    setGlossRequiredHint(false);
    setDragOffset(0);
    setDrillTarget(null);
  }, [node?.id]);

  // Escape closes the sheet on desktop and keyboard-equipped tablets.
  useEffect(() => {
    if (!node) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [node, onClose]);

  if (!node) return null;

  // The learner may have saved a meaning after the sheet opened.
  const shown = nodeMap.get(node.id) ?? node;
  const properNameNote = pack.properNames?.[shown.display] ?? pack.properNames?.[node.display];
  const isNonLexical =
    node.id.startsWith(NON_LEXICAL_PREFIX) ||
    (!isLearnerDefinedNodeId(node.id) && !nodeMap.has(node.id) && Boolean(properNameNote));
  const isNumberNonLexical = isNonLexical && /\p{N}/u.test(shown.display) && !properNameNote;
  const isLearnerWord = !isNonLexical && isLearnerDefinedNodeId(node.id);
  const hasOwnGloss = isLearnerWord && shown.glossEs !== MISSING_GLOSS && shown.glossEs.trim().length > 0;
  const needsGlossBeforeSrs = isLearnerWord && !hasOwnGloss;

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
  const ctx = !isNonLexical ? nodeContext(node.id, events, allContents, pack.edges) : null;
  const seenSurface = tutor?.focus?.trim();
  const seenFormDiffers =
    Boolean(seenSurface) &&
    seenSurface!.toLocaleLowerCase(pack.id) !== shown.display.toLocaleLowerCase(pack.id);
  const seenFormNote = seenSurface
    ? shown.formNotesEs?.[seenSurface.toLocaleLowerCase(pack.id)]
    : undefined;
  const otherRelated = (ctx?.related ?? []).filter((rel) => rel.relation !== 'compound_of');
  const grammarNote = node.grammarNoteId
    ? pack.grammarNotes.find((g) => g.id === node.grammarNoteId)
    : undefined;

  const saveGloss = async (): Promise<boolean> => {
    const glossEs = glossDraft.trim().slice(0, MAX_GLOSS_LENGTH);
    if (!glossEs) return false;
    await appendEvent({
      kind: 'node_annotated',
      payload: {
        nodeId: node.id,
        display: shown.display.slice(0, MAX_DISPLAY_LENGTH),
        glossEs,
      },
    });
    setGlossDraft('');
    setGlossRequiredHint(false);
    return true;
  };

  const handleSaveGlossSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (savingRef.current || !glossDraft.trim()) return;
    savingRef.current = true;
    setSaving(true);
    try {
      await saveGloss();
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const handleAddToSrs = async (overrideCap = false) => {
    if (savingRef.current) return;
    if (needsGlossBeforeSrs && !glossDraft.trim()) {
      setGlossRequiredHint(true);
      glossInputRef.current?.focus();
      return;
    }

    savingRef.current = true;
    setSaving(true);
    setCapNotice(null);
    try {
      if (isLearnerWord && glossDraft.trim()) {
        await saveGloss();
      }
      const res = await enrollNodes([node.id], 'listening_meaning', 'lookup', {
        respectDailyCap: !overrideCap,
      });
      if (res.enrolled.length > 0 || res.alreadyEnrolled.length > 0) {
        onAddedToSrs?.(node.id);
      } else if (res.deferred.length > 0) {
        setCapNotice(
          `Has alcanzado tu límite diario de ${preferences.maxNewPerDay} palabras nuevas hoy.`
        );
      }
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const handleToggleKnown = async () => {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    try {
      await appendEvent({
        kind: 'node_marked_known',
        payload: { nodeId: node.id, known: !isKnown },
      });
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  // Swipe-down gesture on mobile sheet handle/header
  const handleTouchStart = (event: React.TouchEvent) => {
    if (event.touches.length !== 1) return;
    touchStartYRef.current = event.touches[0]!.clientY;
  };
  const handleTouchMove = (event: React.TouchEvent) => {
    if (touchStartYRef.current === null || event.touches.length !== 1) return;
    const delta = event.touches[0]!.clientY - touchStartYRef.current;
    if (delta > 0) {
      setDragOffset(delta);
    }
  };
  const handleTouchEnd = () => {
    if (dragOffset >= SWIPE_CLOSE_THRESHOLD_PX) {
      setDragOffset(0);
      touchStartYRef.current = null;
      onClose();
      return;
    }
    setDragOffset(0);
    touchStartYRef.current = null;
  };

  const subtitleText = isNonLexical
    ? properNameNote
      ? `Nombre propio · ${properNameNote}`
      : isNumberNonLexical
        ? 'Cifra'
        : shown.glossEs
    : shown.glossEs;

  const showPartOfSpeech =
    !isNonLexical &&
    Boolean(node.partOfSpeech) &&
    !(isLearnerWord && !hasOwnGloss && node.partOfSpeech === 'palabra de un texto importado');

  return (
    <>
      {/* Backdrop for mobile bottom sheet */}
      <div
        aria-hidden="true"
        onClick={onClose}
        className="fixed inset-0 z-40 bg-black/40 md:hidden"
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Ficha de ${shown.display}`}
        style={dragOffset > 0 ? { transform: `translateY(${dragOffset}px)` } : undefined}
        className="fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[85dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl border-t-2 border-[var(--ink)] bg-[var(--surface)] shadow-2xl transition-transform md:static md:z-auto md:max-h-none md:rounded-3xl md:border-2 md:shadow-none md:transition-none"
      >
        {/* Fixed handle + header (swipe down to dismiss on mobile) */}
        <div
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          onTouchCancel={handleTouchEnd}
          className="flex-none px-5 pt-3 pb-2"
        >
          <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-[var(--border)] md:hidden" />

          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 lang={pack.id} className="font-display text-2xl font-extrabold tracking-tight">
                  {shown.display}
                </h3>
                {node.kind === 'mwe' && (
                  <span className="rounded-full bg-[var(--warm)] px-2 py-0.5 text-[11px] font-bold">
                    expresión
                  </span>
                )}
                {isNonLexical && (
                  <span className="rounded-full bg-[var(--warm)] px-2 py-0.5 text-[11px] font-bold">
                    {isNumberNonLexical ? 'cifra' : 'nombre propio'}
                  </span>
                )}
              </div>
              <p className={`mt-0.5 text-sm font-semibold ${isLearnerWord && !hasOwnGloss ? 'text-[var(--muted)]' : ''}`}>
                {subtitleText}{' '}
                {showPartOfSpeech && (
                  <span className="font-normal text-[var(--muted)]">· {node.partOfSpeech}</span>
                )}
              </p>
            </div>

            <div className="flex flex-none items-center gap-2">
              <button
                type="button"
                aria-label={node.audioUrl ? `Oír ${shown.display}` : `Oír ${shown.display} con la voz del dispositivo`}
                onClick={() => audio.play([node.audioUrl
                  ? { url: node.audioUrl }
                  : { text: shown.display, langTag: pack.bcp47SpeechTag }])}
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
        </div>

        {/* Scrollable body */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pt-1 pb-[max(1.25rem,env(safe-area-inset-bottom))] md:overflow-visible md:pb-5">
          {/* MWE expression switcher if the clicked token belongs to a formulaic expression */}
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

          <div className="mt-1">
            <PlaybackSpeedControl />
          </div>
          {!node.audioUrl && <p className="mt-2 text-xs text-[var(--muted)]">Audio con voz del dispositivo</p>}
          {audio.error && <p role="status" className="mt-2 text-xs text-[var(--strand-output)]">{audio.error}</p>}

          {node.ipa && (
            <p lang="da-fonipa" className="font-ipa mt-2 text-lg text-[var(--ink)]">
              {node.ipa}
            </p>
          )}

          {isNonLexical && (
            <p className="mt-2 text-xs text-[var(--muted)]">
              No entra en el repaso ni en el cálculo de palabras conocidas.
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
              {confusableEdges.map((e) => e.noteEs).filter(Boolean).join(' ')}
              {ctx && ctx.confusables.length > 0 && (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  {ctx.confusables.map((otherId) => {
                    const other = nodeMap.get(otherId);
                    if (!other) return null;
                    return (
                      <span key={otherId} className="inline-flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onSelectNode(other)}
                          className="inline-flex min-h-11 items-center rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 font-bold text-[var(--ink)]"
                        >
                          <span lang={pack.id}>{other.display}</span>
                          <span className="ml-1 font-normal text-[var(--muted)]">({other.glossEs})</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setDrillTarget(drillTarget?.id === other.id ? null : other)}
                          className="inline-flex min-h-11 items-center rounded-full bg-[var(--ink)] px-3.5 font-bold text-white"
                        >
                          {drillTarget?.id === other.id ? 'Ocultar práctica' : 'Practicar confusión'}
                        </button>
                      </span>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {drillTarget && (
            <ConfusablesDrill
              key={`${shown.id}|${drillTarget.id}`}
              nodeA={shown}
              nodeB={drillTarget}
              onClose={() => setDrillTarget(null)}
            />
          )}

          {/* Seen surface form & origin sentence */}
          {(seenFormDiffers || seenFormNote || ctx?.firstSeen) && (
            <div className="mt-2 flex flex-col gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-xs">
              {(seenFormDiffers || seenFormNote) && (
                <p>
                  <strong className="text-[var(--ink)]">Forma vista: </strong>
                  <span lang={pack.id} className="font-semibold text-[var(--ink)]">{seenSurface}</span>
                  {seenFormNote && <span className="text-[var(--muted)]"> · {seenFormNote}</span>}
                </p>
              )}
              {ctx?.firstSeen && (
                <p>
                  <strong className="text-[var(--ink)]">Frase de origen: </strong>
                  <span lang={pack.id} className="text-[var(--ink)]">«{ctx.firstSeen.text}»</span>
                </p>
              )}
            </div>
          )}

          {/* Other related words */}
          {otherRelated.length > 0 && (
            <div className="mt-2 flex flex-wrap items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-xs">
              <strong className="text-[var(--ink)]">Relacionadas:</strong>
              {otherRelated.map((rel) => {
                const target = nodeMap.get(rel.nodeId);
                if (!target) return null;
                return (
                  <button
                    key={`${rel.nodeId}|${rel.relation}`}
                    type="button"
                    onClick={() => onSelectNode(target)}
                    className="inline-flex min-h-11 items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 font-semibold text-[var(--ink)]"
                  >
                    <span lang={pack.id}>{target.display}</span>
                    <span className="text-[11px] text-[var(--muted)]">({RELATION_LABEL[rel.relation]})</span>
                  </button>
                );
              })}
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
              className="mt-3 flex flex-col gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5 text-xs"
              onSubmit={(event) => void handleSaveGlossSubmit(event)}
            >
              <div className="flex flex-wrap items-end gap-2">
                <label className="flex min-w-0 flex-1 flex-col gap-1 font-semibold">
                  {hasOwnGloss ? 'Cambiar tu significado' : 'Tu significado'}
                  <input
                    ref={glossInputRef}
                    value={glossDraft}
                    maxLength={MAX_GLOSS_LENGTH}
                    onChange={(event) => {
                      setGlossDraft(event.target.value);
                      if (glossRequiredHint && event.target.value.trim()) {
                        setGlossRequiredHint(false);
                      }
                    }}
                    placeholder="Ej. ama, quiere"
                    className="h-10 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 text-sm font-normal"
                  />
                </label>
                <button
                  type="submit"
                  disabled={saving || !glossDraft.trim()}
                  className="h-10 rounded-full border border-[var(--ink)] px-3 font-bold disabled:opacity-40"
                >
                  Guardar
                </button>
              </div>
              {glossDraft.length >= 200 && (
                <p
                  className={`text-right text-[11px] tabular-nums ${
                    glossDraft.length >= MAX_GLOSS_LENGTH - 30
                      ? 'font-bold text-[var(--strand-output)]'
                      : 'text-[var(--muted)]'
                  }`}
                >
                  {glossDraft.length}/{MAX_GLOSS_LENGTH}
                </p>
              )}
            </form>
          )}

          {tutor && <TutorPanel key={`${tutor.sentence}|${tutor.focus}`} {...tutor} />}

          {/* Explicit actions: consulting NEVER auto-penalizes */}
          {!isNonLexical && (
            <div className="mt-4 flex flex-col gap-2.5 border-t border-[var(--border)] pt-3">
              {needsGlossBeforeSrs && !hasCard && !isKnown && (
                <p
                  className={`text-xs ${
                    glossRequiredHint ? 'font-bold text-[var(--strand-output)]' : 'text-[var(--muted)]'
                  }`}
                >
                  Escribe un significado antes de añadirla al repaso.
                </p>
              )}

              {capNotice && (
                <div
                  role="status"
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--warm)] px-3 py-2 text-xs"
                >
                  <span>{capNotice}</span>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleAddToSrs(true)}
                    className="rounded-full border border-[var(--ink)] bg-[var(--surface)] px-3 py-1 font-bold disabled:opacity-50"
                  >
                    Añadir igualmente
                  </button>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-[var(--muted)]">
                  {isKnown
                    ? 'Marcada como conocida.'
                    : hasCard
                      ? 'Ya está en tu repaso activo.'
                      : remainingNewToday > 0
                        ? `Solo consulta · quedan ${remainingNewToday} nuevas hoy.`
                        : `Solo consulta · límite de ${preferences.maxNewPerDay} nuevas hoy alcanzado.`}
                </p>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleToggleKnown()}
                    className={`inline-flex h-10 items-center gap-1.5 rounded-full border px-3.5 text-xs font-bold transition disabled:opacity-50 ${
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
                      disabled={saving || (needsGlossBeforeSrs && !glossDraft.trim())}
                      onClick={() => void handleAddToSrs(false)}
                      className="inline-flex h-10 items-center gap-1.5 rounded-full bg-[var(--ink)] px-4 text-xs font-bold text-white transition hover:opacity-90 disabled:opacity-40"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {needsGlossBeforeSrs
                        ? 'Guardar significado y añadir al repaso'
                        : 'Añadir al repaso'}
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
