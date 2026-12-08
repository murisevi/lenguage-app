import { Link, useParams } from '@tanstack/react-router';
import {
  ArrowLeft,
  Check,
  Eye,
  EyeOff,
  Mic,
  Play,
  Plus,
  RotateCcw,
  Square,
  Timer,
  Volume2,
} from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import {
  computeContentCoverage,
  isLearnerDefinedNodeId,
  learnerDefinedNodeId,
  makeCardKey,
  type ContentToken,
  type KnowledgeNode,
  type NodeId,
} from '@lenguage/core';
import { useMediaUrl } from '../audio/media.ts';
import { contentSentenceClip, stopPlayback } from '../audio/playback.ts';
import { useAudioPlayback, useVoiceRecorder } from '../audio/speechEngine.ts';
import { NON_LEXICAL_PREFIX, NodeInspectorSheet } from '../components/NodeInspectorSheet.tsx';
import { PlaybackSpeedControl } from '../components/PlaybackSpeedControl.tsx';
import { TimingEditor } from '../components/TimingEditor.tsx';
import type { TutorContext } from '../components/TutorPanel.tsx';
import { WritingPractice } from '../components/WritingPractice.tsx';
import { learnerNode, useLearner } from '../state/LearnerProvider.tsx';

/** Whether each token was preceded by whitespace in the original sentence. */
const spacingCache = new WeakMap<readonly ContentToken[], boolean[]>();
function spacing(text: string, tokens: readonly ContentToken[]): boolean[] {
  const cached = spacingCache.get(tokens);
  if (cached) return cached;
  let cursor = 0;
  const result = tokens.map((token, index) => {
    const at = text.indexOf(token.surface, cursor);
    if (at < 0) return index > 0 && !token.isPunctuation;
    const spaced = at > 0 && /\s/.test(text[at - 1]!);
    cursor = at + token.surface.length;
    return spaced;
  });
  spacingCache.set(tokens, result);
  return result;
}

export function ReaderPage() {
  const { contentId } = useParams({ from: '/reader/$contentId' });
  return <ReaderContent key={contentId} contentId={contentId} />;
}

function ReaderContent({ contentId }: { contentId: string }) {
  const {
    pack,
    allContents,
    nodeMap,
    projection,
    appendEvent,
    enrollNodes,
    completeContentWithImplicitExposures,
    updateImportedContent,
  } = useLearner();

  const content = useMemo(
    () => allContents.find((c) => c.id === contentId),
    [allContents, contentId]
  );

  const [activeIdx, setActiveIdx] = useState(0);
  const [preferSlowRecording, setPreferSlowRecording] = useState(false);
  const [hideText, setHideText] = useState(false);
  const [shadowingMode, setShadowingMode] = useState(false);
  const [showTranslationIds, setShowTranslationIds] = useState<Set<string>>(new Set());

  const [inspectedNode, setInspectedNode] = useState<KnowledgeNode | null>(null);
  const [inspectedMwes, setInspectedMwes] = useState<KnowledgeNode[]>([]);
  const [inspectedSentenceId, setInspectedSentenceId] = useState<string | undefined>();
  const [tutorContext, setTutorContext] = useState<TutorContext | undefined>();
  const [lookedUpIds, setLookedUpIds] = useState<Set<NodeId>>(new Set());

  const [completedBanner, setCompletedBanner] = useState<string | null>(null);
  const [editingTimings, setEditingTimings] = useState(false);

  const startedAtRef = useRef(Date.now());
  const recordedAudio = useRef<HTMLAudioElement>(null);
  const recorder = useVoiceRecorder();
  const audio = useAudioPlayback();
  const recording = useMediaUrl(content?.audioMediaId);

  if (!content) {
    return (
      <div className="flex flex-col items-start gap-4">
        <p className="text-sm text-[var(--muted)]">No se encontró este contenido.</p>
        <Link to="/library" className="rounded-full bg-[var(--ink)] px-4 py-2 text-sm font-bold text-white">
          Volver a la biblioteca
        </Link>
      </div>
    );
  }

  const coverage = computeContentCoverage(content, projection, pack.edges);
  const seedNodes = (content.seedNodeIds ?? [])
    .map((id) => nodeMap.get(id))
    .filter((n): n is KnowledgeNode => Boolean(n));
  const unenrolledSeedIds = seedNodes
    .filter((n) => !projection.cards.has(makeCardKey(n.id, 'listening_meaning')))
    .map((n) => n.id);

  const hasRecording = Boolean(content.audioMediaId);
  const usesDeviceVoice = content.sentences.some((s) => !s.audioUrl && !s.slowAudioUrl) && !(hasRecording && recording.url);
  const hasAlternativeRecording = content.sentences.some((s) => s.audioUrl && s.slowAudioUrl);
  const micBusy = recorder.isRecording || recorder.isRequesting;
  const playSentence = (idx: number, chainNext = false, loop = false) => {
    if (micBusy) return;
    const sentences = content.sentences.slice(idx, chainNext ? undefined : idx + 1);
    if (!sentences.length) return;
    recordedAudio.current?.pause();
    if (idx !== activeIdx) recorder.clearRecording();
    setActiveIdx(idx);
    audio.play(sentences.map((s) => contentSentenceClip(s, pack.bcp47SpeechTag, recording.url, preferSlowRecording)), {
      loop,
      onStart: (offset) => setActiveIdx(idx + offset),
    });
  };

  const togglePlayAll = () => {
    if (audio.isPlaying) {
      audio.stop();
    } else {
      playSentence(activeIdx, !shadowingMode, shadowingMode);
    }
  };

  const handleTokenClick = async (token: ContentToken, sentenceId: string) => {
    const sentence = content.sentences.find((entry) => entry.id === sentenceId);
    const mweNodes = (token.mweIds ?? [])
      .map((id) => nodeMap.get(id))
      .filter((n): n is KnowledgeNode => Boolean(n));

    // Seed dialogues leave names and a few words outside the lexicon without a node.
    const isName = !token.nodeId && /^\p{Lu}/u.test(token.surface);
    if (token.isNonLexical || isName) {
      // Proper names and figures: shown for reference, outside coverage and review.
      setInspectedNode({
        id: `${NON_LEXICAL_PREFIX}${token.surface}`,
        languageId: pack.id,
        kind: 'lemma',
        canonicalKey: token.surface,
        display: token.surface,
        glossEs: /\p{N}/u.test(token.surface) ? 'Cifra' : 'Nombre propio',
        partOfSpeech: 'no cuenta en la cobertura',
      });
    } else {
      const nodeId = token.nodeId ?? learnerDefinedNodeId(pack.id, token.surface);
      const node = nodeMap.get(nodeId) ?? learnerNode(pack, nodeId, token.surface.toLowerCase(), sentence?.text);
      setInspectedNode(node);
      // Log pure consultation (addedToSrs = false -> NEVER auto-penalizes!)
      void appendEvent({
        kind: 'node_lookup',
        payload: { nodeId: node.id, contentId: content.id, sentenceId, addedToSrs: false },
      });
    }
    setInspectedMwes(mweNodes);
    setInspectedSentenceId(sentenceId);
    setTutorContext(sentence ? {
      sentence: sentence.text,
      translationEs: sentence.translationEs || undefined,
      focus: token.surface,
      focusNodeId: token.nodeId,
    } : undefined);
  };

  const handleComplete = async () => {
    const durationMs = Math.max(30_000, Date.now() - startedAtRef.current);
    const mode = shadowingMode
      ? 'shadowing'
      : projection.completedContentIds.has(content.id)
        ? 'fluency'
        : 'input';

    const { implicitCount } = await completeContentWithImplicitExposures({
      content,
      mode,
      durationMs,
      lookedUpNodeIds: lookedUpIds,
    });

    setCompletedBanner(
      `Registrado en «${mode === 'input' ? 'Comprender' : 'Fluidez'}» · ${implicitCount} nodos recibieron exposición implícita en tu modelo.`
    );
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Header */}
      <header className="flex flex-wrap items-center gap-3">
        <Link
          to="/library"
          aria-label="Volver a la biblioteca"
          className="flex h-11 w-11 flex-none items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)]"
        >
          <ArrowLeft className="h-5 w-5" />
        </Link>

        <div className="min-w-0 flex-1">
          <h1 lang={pack.id} className="font-display truncate text-2xl font-extrabold tracking-tight">
            {content.title}
          </h1>
          <p className="text-xs font-medium text-[var(--muted)]">
            {content.subtitleEs} · {coverage.knownPct} % conocidas ({coverage.familiarPct} % familiares)
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setHideText((v) => !v)}
            className={`inline-flex h-10 items-center gap-1.5 rounded-full border px-3.5 text-xs font-bold transition ${
              hideText
                ? 'border-[var(--ink)] bg-[var(--ink)] text-white'
                : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]'
            }`}
          >
            {hideText ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
            {hideText ? 'Mostrar texto' : 'Ocultar texto'}
          </button>

          <button
            type="button"
            aria-pressed={shadowingMode}
            onClick={() => {
              audio.stop();
              recorder.clearRecording();
              setShadowingMode((v) => !v);
            }}
            className={`inline-flex h-10 items-center gap-1.5 rounded-full border px-3.5 text-xs font-bold transition ${
              shadowingMode
                ? 'border-[var(--ink)] bg-[var(--strand-fluency)] text-[var(--ink)]'
                : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]'
            }`}
          >
            <Mic className="h-4 w-4" />
            Shadowing
          </button>
        </div>
      </header>

      {/* Audio Bar */}
      <div className="flex flex-wrap items-center gap-2.5 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3">
        <button
          type="button"
          onClick={togglePlayAll}
          disabled={micBusy}
          aria-label={audio.isPlaying ? 'Detener audio' : shadowingMode ? 'Repetir frase en bucle' : 'Reproducir audio'}
          className="flex h-12 w-12 items-center justify-center rounded-full border-2 border-[var(--ink)] bg-[var(--strand-fluency)] text-[var(--ink)]"
        >
          {audio.isPlaying ? <Square className="h-5 w-5" /> : <Play className="h-5 w-5 fill-current" />}
        </button>

        <button
          type="button"
          onClick={() => playSentence(activeIdx, false)}
          disabled={micBusy}
          aria-label="Repetir frase actual"
          className="flex h-10 w-10 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--bg)]"
        >
          <RotateCcw className="h-4 w-4" />
        </button>

        <PlaybackSpeedControl />

        {hasAlternativeRecording && (
          <label className="flex min-h-11 flex-wrap items-center gap-2 text-xs font-semibold">
            Versión de audio
            <select className="min-h-10 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-2"
              value={preferSlowRecording ? 'careful' : 'normal'}
              disabled={micBusy} onChange={(event) => {
                audio.stop();
                setPreferSlowRecording(event.target.value === 'careful');
              }}>
              <option value="normal">Ritmo normal</option>
              <option value="careful">Ritmo cuidado</option>
            </select>
          </label>
        )}

        {shadowingMode && (
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={recorder.isRequesting}
              onClick={recorder.isRecording ? recorder.stopRecording : () => void recorder.startRecording()}
              className={`inline-flex h-10 items-center gap-1.5 rounded-full px-3.5 text-xs font-bold ${
                recorder.isRecording
                  ? 'bg-[var(--strand-output)] text-white'
                  : 'border border-[var(--ink)] bg-[var(--surface)] text-[var(--ink)]'
              }`}
            >
              {recorder.isRecording ? <Square className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
              {recorder.isRecording ? 'Parar' : recorder.isRequesting ? 'Esperando permiso…' : 'Grabar mi voz'}
            </button>
            {recorder.recordedUrl && (
              <audio ref={recordedAudio} aria-label="Mi toma de la frase" controls src={recorder.recordedUrl} onPlay={stopPlayback} className="h-9 max-w-[180px]" />
            )}
          </div>
        )}
      </div>
      {usesDeviceVoice && <p className="text-xs text-[var(--muted)]">Las frases sin archivo se leen con la voz danesa del dispositivo.</p>}
      {audio.error && <p role="status" className="text-xs text-[var(--strand-output)]">{audio.error}</p>}
      {recorder.error && <p className="text-xs font-semibold text-[var(--strand-output)]">{recorder.error}</p>}

      {hasRecording && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <p role="status" className="text-[var(--muted)]">
            {recording.status === 'loading' && 'Preparando el audio del episodio…'}
            {recording.status === 'missing' && 'El audio de este episodio aún no está en este dispositivo. Se descargará al tener conexión; mientras tanto se usa la voz del dispositivo.'}
            {recording.status === 'ready' && (content.timingSource === 'estimated'
              ? 'Tiempos de frase aproximados: si una frase empieza o termina cortada, ajústalos.'
              : 'Cada frase suena desde su tramo de la grabación.')}
          </p>
          {recording.status === 'ready' && !editingTimings && (
            <button
              type="button"
              onClick={() => {
                audio.stop();
                setEditingTimings(true);
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[var(--ink)] px-3 font-bold"
            >
              <Timer className="h-3.5 w-3.5" /> Ajustar tiempos
            </button>
          )}
        </div>
      )}
      {editingTimings && recording.url && (
        <TimingEditor
          content={content}
          recordingUrl={recording.url}
          onCancel={() => setEditingTimings(false)}
          onSave={(sentences) => {
            void updateImportedContent({ ...content, sentences, timingSource: 'tapped' });
            setEditingTimings(false);
          }}
        />
      )}

      {/* A0 Cold-Start Seed Pre-Brief */}
      {seedNodes.length > 0 && unenrolledSeedIds.length > 0 && (
        <section className="rounded-2xl border border-[var(--border)] bg-[var(--warm)] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-extrabold">
                Vocabulario clave de esta unidad ({seedNodes.length})
              </h2>
              <p className="text-xs text-[var(--muted)]">
                En etapa A0 conviene activar estos nodos antes o después de escuchar el diálogo.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void enrollNodes(unenrolledSeedIds, 'listening_meaning', 'seed')}
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[var(--ink)] px-3.5 text-xs font-bold text-white"
            >
              <Plus className="h-3.5 w-3.5" />
              Activar {unenrolledSeedIds.length} en repaso
            </button>
          </div>
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {seedNodes.map((n) => (
              <button
                key={n.id}
                type="button"
                onClick={() => {
                  setInspectedNode(n);
                  setInspectedMwes([]);
                  setTutorContext(undefined);
                }}
                className="rounded-full border border-[var(--ink)]/20 bg-[var(--surface)] px-2.5 py-1 text-xs font-semibold hover:border-[var(--ink)]"
              >
                <span lang={pack.id} className="font-bold">
                  {n.display}
                </span>{' '}
                <span className="text-[var(--muted)]">· {n.glossEs}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Main Split Layout: Sentences (Left) + Desktop Inspector (Right) */}
      <div className="grid grid-cols-1 gap-5 md:grid-cols-[1.35fr_1fr] md:items-start">
        <div className="flex flex-col gap-3">
          {content.sentences.map((sentence, idx) => {
            const isActive = idx === activeIdx;
            const showTrans = showTranslationIds.has(sentence.id);
            return (
              <div
                key={sentence.id}
                className={`rounded-2xl p-4 transition ${
                  isActive
                    ? 'border-2 border-[var(--ink)] bg-[var(--strand-fluency)]/30'
                    : 'border border-[var(--border)] bg-[var(--surface)]'
                }`}
              >
                <div className="flex items-start gap-3">
                  <button
                    type="button"
                    aria-label={`Escuchar frase ${idx + 1}`}
                    disabled={micBusy}
                    onClick={() => playSentence(idx, false, shadowingMode)}
                    className={`mt-0.5 flex h-9 w-9 flex-none items-center justify-center rounded-full border ${
                      isActive
                        ? 'border-[var(--ink)] bg-[var(--strand-fluency)] text-[var(--ink)]'
                        : 'border-[var(--border)] bg-[var(--bg)] text-[var(--ink)]'
                    }`}
                  >
                    <Volume2 className="h-4 w-4" />
                  </button>

                  <div className="min-w-0 flex-1">
                    {hideText ? (
                      <button
                        type="button"
                        onClick={() => setHideText(false)}
                        className="rounded-xl border border-dashed border-[var(--ink)]/30 px-3 py-2 text-xs font-semibold text-[var(--muted)]"
                      >
                        Texto oculto (escucha primero · toca para revelar)
                      </button>
                    ) : (
                      <p lang={pack.id} className="text-lg leading-relaxed font-medium">
                        {sentence.tokens.map((tok, tIdx, all) => {
                          const spaceBefore = spacing(sentence.text, all)[tIdx] ? ' ' : '';
                          if (tok.isPunctuation) {
                            return <span key={tIdx}>{spaceBefore}{tok.surface}</span>;
                          }
                          const isNewWord = Boolean(tok.nodeId && isLearnerDefinedNodeId(tok.nodeId)
                            && (projection.nodes.get(tok.nodeId)?.status ?? 'unseen') === 'unseen');
                          const hasMwe = (tok.mweIds?.length ?? 0) > 0;
                          const isSelected =
                            inspectedNode?.id &&
                            (inspectedNode.id === tok.nodeId ||
                              tok.mweIds?.includes(inspectedNode.id));

                          return (
                            <span key={tIdx}>
                              {spaceBefore}
                              <button
                                type="button"
                                onClick={() => void handleTokenClick(tok, sentence.id)}
                                className={`rounded-md px-0.5 transition ${
                                  isSelected
                                    ? 'bg-[var(--surface)] ring-2 ring-[var(--ink)]'
                                    : hasMwe
                                      ? 'underline decoration-[var(--strand-study)] decoration-2 underline-offset-4 hover:bg-[var(--warm)]'
                                      : isNewWord
                                        ? 'underline decoration-[var(--strand-output)] decoration-dotted underline-offset-4 hover:bg-[var(--warm)]'
                                        : 'hover:bg-[var(--warm)]'
                                }`}
                              >
                                {tok.surface}
                              </button>
                            </span>
                          );
                        })}
                      </p>
                    )}

                    {sentence.translationEs && <div className="mt-2 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setShowTranslationIds((prev) => {
                            const next = new Set(prev);
                            if (next.has(sentence.id)) next.delete(sentence.id);
                            else next.add(sentence.id);
                            return next;
                          })
                        }
                        className="rounded-full bg-[var(--bg)] px-3 py-1 text-xs font-semibold text-[var(--muted)] hover:text-[var(--ink)]"
                      >
                        {showTrans ? 'Ocultar traducción' : 'Ver traducción'}
                      </button>
                    </div>}

                    {showTrans && (
                      <p className="mt-2 text-sm text-[var(--muted)]">{sentence.translationEs}</p>
                    )}
                  </div>
                </div>
              </div>
            );
          })}

          {/* Complete & Credit Implicit Exposures */}
          <div className="flex flex-col gap-2 pt-2">
            <button
              type="button"
              onClick={() => void handleComplete()}
              className="flex h-13 items-center justify-center gap-2 rounded-full bg-[var(--ink)] text-sm font-bold text-white transition hover:opacity-90"
            >
              <Check className="h-4 w-4" />
              {shadowingMode
                ? 'Terminar práctica de shadowing'
                : 'Marcar como completada (+ repasos implícitos)'}
            </button>
            {completedBanner && (
              <p className="rounded-2xl bg-[var(--warm)] px-4 py-2.5 text-xs font-semibold text-[var(--ink)]">
                {completedBanner}
              </p>
            )}
          </div>

          {/* Immediate Production Mini-Prompt */}
          <section className="mt-2 rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5">
            <h2 className="font-display text-lg font-extrabold">Escribe y recibe corrección</h2>
            <p className="mt-1 mb-3 text-xs text-[var(--muted)]">
              {content.reflectionPromptEs ?? `Escribe 1–2 frases en danés resumiendo o respondiendo a «${content.title}».`}
            </p>
            <WritingPractice
              key={content.id}
              contentId={content.id}
              prompt={content.reflectionPromptEs ?? `Escribe 1–2 frases sobre «${content.title}».`}
            />
          </section>
        </div>

        {/* Desktop Side Panel / Mobile Bottom Sheet */}
        <div className="md:sticky md:top-6">
          {inspectedNode ? (
            <NodeInspectorSheet
              node={inspectedNode}
              mweNodes={inspectedMwes}
              contentId={content.id}
              sentenceId={inspectedSentenceId}
              onClose={() => setInspectedNode(null)}
              onSelectNode={(n) => {
                setInspectedNode(n);
                setTutorContext((previous) => previous && {
                  ...previous,
                  focus: n.kind === 'mwe' ? n.display.replace(/[…?!.]+$/u, '') : previous.focus,
                  focusNodeId: n.id,
                });
              }}
              onAddedToSrs={(nodeId) =>
                setLookedUpIds((prev) => new Set([...prev, nodeId]))
              }
              tutor={tutorContext}
            />
          ) : (
            <div className="hidden rounded-3xl border border-dashed border-[var(--border)] bg-[var(--surface)] p-5 text-xs text-[var(--muted)] md:block">
              <p className="font-display text-base font-extrabold text-[var(--ink)]">
                Inspector léxico y fonético
              </p>
              <p className="mt-1 leading-relaxed">
                Toca cualquier palabra o expresión subrayada en verde para ver su IPA, pistas de articulación reales, descomposición de compuestos y notas gramaticales.
              </p>
              <p className="mt-2 font-semibold text-[var(--ink)]">
                Consultar una palabra nunca penaliza tu FSRS.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
