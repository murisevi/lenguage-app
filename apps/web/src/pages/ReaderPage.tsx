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
  Send,
  Square,
  Volume2,
} from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import {
  computeContentCoverage,
  makeCardKey,
  type KnowledgeNode,
  type NodeId,
  type WritingFeedbackResponse,
} from '@lenguage/core';
import { sentenceClip, stopPlayback } from '../audio/playback.ts';
import { useAudioPlayback, useVoiceRecorder } from '../audio/speechEngine.ts';
import { NodeInspectorSheet } from '../components/NodeInspectorSheet.tsx';
import { PlaybackSpeedControl } from '../components/PlaybackSpeedControl.tsx';
import { useLearner } from '../state/LearnerProvider.tsx';
import { requestWritingFeedback } from '../sync/syncEngine.ts';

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
    preferences,
    appendEvent,
    enrollNodes,
    completeContentWithImplicitExposures,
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
  const [lookedUpIds, setLookedUpIds] = useState<Set<NodeId>>(new Set());

  const [completedBanner, setCompletedBanner] = useState<string | null>(null);
  const [writingText, setWritingText] = useState('');
  const [writingLoading, setWritingLoading] = useState(false);
  const [writingFeedback, setWritingFeedback] = useState<WritingFeedbackResponse | null>(null);

  const startedAtRef = useRef(Date.now());
  const recordedAudio = useRef<HTMLAudioElement>(null);
  const recorder = useVoiceRecorder();
  const audio = useAudioPlayback();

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

  const usesDeviceVoice = content.sentences.some((s) => !s.audioUrl && !s.slowAudioUrl);
  const hasAlternativeRecording = content.sentences.some((s) => s.audioUrl && s.slowAudioUrl);
  const micBusy = recorder.isRecording || recorder.isRequesting;
  const playSentence = (idx: number, chainNext = false, loop = false) => {
    if (micBusy) return;
    const sentences = content.sentences.slice(idx, chainNext ? undefined : idx + 1);
    if (!sentences.length) return;
    recordedAudio.current?.pause();
    if (idx !== activeIdx) recorder.clearRecording();
    setActiveIdx(idx);
    audio.play(sentences.map((s) => sentenceClip(s, pack.bcp47SpeechTag, preferSlowRecording)), {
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

  const handleTokenClick = async (
    nodeId: string | undefined,
    mweIds: string[] | undefined,
    sentenceId: string,
    surface: string
  ) => {
    const mweNodes = (mweIds ?? [])
      .map((id) => nodeMap.get(id))
      .filter((n): n is KnowledgeNode => Boolean(n));

    let node = nodeId ? nodeMap.get(nodeId) : undefined;
    if (!node) {
      // Dynamic placeholder node for words in imported texts outside the A0 seed lexicon
      node = {
        id: `da:raw:${surface.toLowerCase()}`,
        languageId: pack.id,
        kind: 'lemma',
        canonicalKey: `RAW.${surface.toLowerCase()}`,
        display: surface,
        glossEs: 'Palabra fuera del tramo A0 semilla (añadible a repaso o lista COR en Fase 0)',
        partOfSpeech: 'token importado',
      };
    }

    setInspectedNode(node);
    setInspectedMwes(mweNodes);
    setInspectedSentenceId(sentenceId);

    // Log pure consultation (addedToSrs = false -> NEVER auto-penalizes!)
    await appendEvent({
      kind: 'node_lookup',
      payload: { nodeId: node.id, contentId: content.id, sentenceId, addedToSrs: false },
    });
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

  const handleWritingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!writingText.trim()) return;
    setWritingLoading(true);
    const fb = await requestWritingFeedback({
      languageId: pack.id,
      explanationLanguage: preferences.explanationLanguage,
      prompt: content.reflectionPromptEs ?? `Escribe 1-2 frases sobre «${content.title}».`,
      contextText: content.sentences.map((s) => s.text).join(' '),
      learnerResponse: writingText.trim(),
    });
    setWritingFeedback(fb);
    setWritingLoading(false);

    await appendEvent({
      kind: 'production_submission',
      payload: {
        contentId: content.id,
        prompt: content.reflectionPromptEs ?? content.title,
        responseText: writingText.trim(),
        durationMs: 90_000,
        feedbackText: `${fb.correctedText} — ${fb.explanation}`,
      },
    });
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
                onClick={() => setInspectedNode(n)}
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
                        {sentence.tokens.map((tok, tIdx) => {
                          if (tok.isPunctuation) {
                            return <span key={tIdx}>{tok.surface}</span>;
                          }
                          const hasMwe = (tok.mweIds?.length ?? 0) > 0;
                          const isSelected =
                            inspectedNode?.id &&
                            (inspectedNode.id === tok.nodeId ||
                              tok.mweIds?.includes(inspectedNode.id));
                          const spaceBefore = tIdx > 0 ? ' ' : '';

                          return (
                            <span key={tIdx}>
                              {spaceBefore}
                              <button
                                type="button"
                                onClick={() =>
                                  void handleTokenClick(
                                    tok.nodeId,
                                    tok.mweIds,
                                    sentence.id,
                                    tok.surface
                                  )
                                }
                                className={`rounded-md px-0.5 transition ${
                                  isSelected
                                    ? 'bg-[var(--surface)] ring-2 ring-[var(--ink)]'
                                    : hasMwe
                                      ? 'underline decoration-[var(--strand-study)] decoration-2 underline-offset-4 hover:bg-[var(--warm)]'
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

                    <div className="mt-2 flex flex-wrap items-center gap-2">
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
                    </div>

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
            <h2 className="font-display text-lg font-extrabold">
              Producción inmediata (feedback al instante)
            </h2>
            <p className="mt-1 text-xs text-[var(--muted)]">
              {content.reflectionPromptEs ??
                `Escribe 1–2 frases en danés resumiendo o respondiendo a «${content.title}».`}
            </p>
            <form onSubmit={(e) => void handleWritingSubmit(e)} className="mt-3 flex flex-col gap-2.5">
              <textarea
                rows={3}
                lang={pack.id}
                placeholder="Escribe aquí en danés…"
                value={writingText}
                onChange={(e) => setWritingText(e.target.value)}
                className="rounded-2xl border border-[var(--border)] bg-[var(--bg)] p-3 text-sm"
              />
              <div className="flex flex-wrap items-center gap-1.5">
                {pack.specialChars.map((ch) => (
                  <button
                    key={ch}
                    type="button"
                    onClick={() => setWritingText((prev) => prev + ch)}
                    className="font-display h-9 w-9 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-base font-bold"
                  >
                    {ch}
                  </button>
                ))}
                <button
                  type="submit"
                  disabled={writingLoading || !writingText.trim()}
                  className="ml-auto inline-flex h-10 items-center gap-1.5 rounded-full bg-[var(--strand-output)] px-4 text-xs font-bold text-white disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" />
                  {writingLoading ? 'Revisando…' : 'Comprobar ahora'}
                </button>
              </div>
            </form>

            {writingFeedback && (
              <div className="mt-3 rounded-2xl border border-[var(--border)] bg-[var(--bg)] p-3.5 text-xs">
                <p className="font-bold text-[var(--ink)]">
                  Forma sugerida:{' '}
                  <span lang={pack.id} className="font-semibold">
                    {writingFeedback.correctedText}
                  </span>
                </p>
                {writingFeedback.naturalAlternative && (
                  <p className="mt-1 text-[var(--muted)]">
                    <strong className="text-[var(--ink)]">Alternativa natural:</strong>{' '}
                    {writingFeedback.naturalAlternative}
                  </p>
                )}
                <p className="mt-1.5 leading-relaxed text-[var(--muted)]">
                  {writingFeedback.explanation}
                </p>
              </div>
            )}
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
              onSelectNode={(n) => setInspectedNode(n)}
              onAddedToSrs={(nodeId) =>
                setLookedUpIds((prev) => new Set([...prev, nodeId]))
              }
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
