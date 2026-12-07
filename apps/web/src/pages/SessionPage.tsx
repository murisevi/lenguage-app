import { Link, useSearch } from '@tanstack/react-router';
import {
  Check,
  Eye,
  Mic,
  RotateCcw,
  Send,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import type {
  AnswerCheckResult,
  KnowledgeNode,
  SrsCardState,
  WritingFeedbackResponse,
} from '@lenguage/core';
import { nextRecordedTrial, recordedTrials } from '../audio/minimalPairs.ts';
import { sentenceClip, stopPlayback, type AudioClip } from '../audio/playback.ts';
import { useAudioPlayback, useVoiceRecorder } from '../audio/speechEngine.ts';
import { PlaybackSpeedControl } from '../components/PlaybackSpeedControl.tsx';
import { useLearner } from '../state/LearnerProvider.tsx';
import { requestWritingFeedback } from '../sync/syncEngine.ts';

const STRAND_COLOR: Record<string, string> = {
  input: 'var(--strand-input)',
  study: 'var(--strand-study)',
  output: 'var(--strand-output)',
  fluency: 'var(--strand-fluency)',
};

export function SessionPage() {
  const { mode } = useSearch({ from: '/session' });
  const {
    pack,
    nodeMap,
    allContents,
    sessionPlan,
    rescuePlan,
    preferences,
    appendEvent,
    enrollNodes,
    completeContentWithImplicitExposures,
  } = useLearner();

  // Freeze initial session plan so completing cards doesn't shift indices mid-session
  const [plan] = useState(() => (mode === 'rescue_2min' ? rescuePlan : sessionPlan));
  const [blockIdx, setBlockIdx] = useState(0);
  const [done, setDone] = useState(false);

  // Per-block progress stats for honest end summary
  const sessionStartRef = useRef(Date.now());
  const [stats, setStats] = useState({
    reviewsDone: 0,
    reviewsPassed: 0,
    perceptionDone: 0,
    perceptionCorrect: 0,
    enrolledCount: 0,
  });

  // Perception sub-state
  const [percStep, setPercStep] = useState(0);
  const [percSide, setPercSide] = useState<'A' | 'B'>(() => Math.random() < 0.5 ? 'A' : 'B');
  const [percResult, setPercResult] = useState<{ chosen: 'A' | 'B'; correct: boolean } | null>(null);
  const [heardPairAt, setHeardPairAt] = useState<number | null>(null);
  const [stepStartMs, setStepStartMs] = useState(Date.now());

  // Review sub-state (Active Recall — NO multiple choice!)
  const [cardIdx, setCardIdx] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [replays, setReplays] = useState(0);
  const [typedCloze, setTypedCloze] = useState('');
  const [clozeCheck, setClozeCheck] = useState<AnswerCheckResult | null>(null);

  // Production writing sub-state
  const [prodText, setProdText] = useState('');
  const [prodLoading, setProdLoading] = useState(false);
  const [prodFeedback, setProdFeedback] = useState<WritingFeedbackResponse | null>(null);

  // Shadowing / fluency sub-state
  const recorder = useVoiceRecorder();
  const audio = useAudioPlayback();

  const currentBlock = plan.blocks[blockIdx];

  // Collect perception pairs for the current perception block
  const perceptionItems = useMemo(() => {
    if (currentBlock?.kind !== 'perception') return [];
    return (currentBlock.contrastIds ?? []).flatMap((id) => {
      const contrast = pack.contrasts.find((candidate) => candidate.id === id);
      if (!contrast) return [];
      const trials = recordedTrials(contrast);
      const first = nextRecordedTrial(trials);
      if (!first) return [];
      const second = nextRecordedTrial(trials.filter((trial) => trial !== first), first);
      return second ? [first, second] : [first];
    });
  }, [currentBlock, pack.contrasts]);

  // Helper to find a real sentence containing a node (for contextual audio-first SRS!)
  const findContextForNode = (node: KnowledgeNode): {
    sentence: string;
    clip: AudioClip;
    translationEs: string;
    targetSurface: string;
  } => {
    for (const c of allContents) {
      for (const s of c.sentences) {
        const hit = s.tokens.find(
          (t) => t.nodeId === node.id || t.mweIds?.includes(node.id)
        );
        if (hit) {
          return {
            sentence: s.text,
            clip: sentenceClip(s, pack.bcp47SpeechTag),
            translationEs: s.translationEs,
            targetSurface: node.kind === 'mwe' ? node.display : hit.surface,
          };
        }
      }
    }
    const text = node.surfaceForms?.[0] ?? node.display;
    const example = node.audioUrl ? undefined : node.exampleSentence;
    return {
      sentence: example ?? text,
      clip: node.audioUrl ? { url: node.audioUrl } : { text: example ?? text, langTag: pack.bcp47SpeechTag },
      translationEs: example ? node.exampleTranslationEs ?? node.glossEs : node.glossEs,
      targetSurface: text,
    };
  };

  const advanceBlock = () => {
    audio.stop();
    recorder.clearRecording();
    setPercStep(0);
    setPercResult(null);
    setHeardPairAt(null);
    setCardIdx(0);
    setRevealed(false);
    setReplays(0);
    setTypedCloze('');
    setClozeCheck(null);
    setProdText('');
    setProdFeedback(null);
    setStepStartMs(Date.now());

    if (blockIdx + 1 >= plan.blocks.length) {
      setDone(true);
    } else {
      setBlockIdx((i) => i + 1);
    }
  };

  // ============================================================================
  // Render Completion Summary
  // ============================================================================
  if (done || !currentBlock) {
    const elapsedMin = Math.max(1, Math.round((Date.now() - sessionStartRef.current) / 60_000));
    return (
      <div className="flex flex-col gap-5 py-4">
        <div className="flex items-center gap-3">
          <Link
            to="/"
            className="flex h-11 w-11 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)]"
          >
            <X className="h-5 w-5" />
          </Link>
          <div className="flex flex-1 gap-1.5">
            {plan.blocks.map((b) => (
              <div
                key={b.id}
                className="h-2 rounded-full"
                style={{ flex: b.targetMinutes, background: STRAND_COLOR[b.strand] }}
              />
            ))}
          </div>
        </div>

        <h1 className="font-display text-4xl font-extrabold tracking-tight">Hecho por hoy</h1>

        <section className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5">
          <p className="text-4xl font-bold tabular-nums">{elapsedMin} min</p>
          <p className="mt-1 text-sm text-[var(--muted)]">
            Sesión registrada en tu historial local y sincronizada en segundo plano.
          </p>

          <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-[var(--border)] pt-4 text-sm">
            <div>
              <dt className="text-xs text-[var(--muted)]">Repaso activo</dt>
              <dd className="font-bold tabular-nums">
                {stats.reviewsPassed}/{stats.reviewsDone} aciertos
              </dd>
            </div>
            <div>
              <dt className="text-xs text-[var(--muted)]">Pares mínimos</dt>
              <dd className="font-bold tabular-nums">
                {stats.perceptionCorrect}/{stats.perceptionDone} aciertos
              </dd>
            </div>
          </dl>
        </section>

        <Link
          to="/"
          className="flex h-14 items-center justify-center rounded-full bg-[var(--ink)] text-base font-bold text-white"
        >
          Volver a Hoy
        </Link>
      </div>
    );
  }

  // ============================================================================
  // Render Active Block
  // ============================================================================
  const blockContent = currentBlock.contentId
    ? allContents.find((c) => c.id === currentBlock.contentId)
    : undefined;

  return (
    <div className="flex min-h-[calc(100dvh-40px)] flex-col gap-5">
      {/* Top Distraction-Free Segmented Progress Bar */}
      <div className="flex items-center gap-3">
        <Link
          to="/"
          aria-label="Salir de la sesión"
          onClick={() => stopPlayback()}
          className="flex h-11 w-11 flex-none items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)]"
        >
          <X className="h-5 w-5" />
        </Link>
        <div className="flex flex-1 gap-1.5" role="img" aria-label={`Bloque ${blockIdx + 1} de ${plan.blocks.length}`}>
          {plan.blocks.map((b, i) => (
            <div
              key={b.id}
              className="h-2 overflow-hidden rounded-full bg-[var(--border)]"
              style={{ flex: b.targetMinutes }}
            >
              <div
                className="h-full transition-all"
                style={{
                  width: i < blockIdx ? '100%' : i === blockIdx ? '50%' : '0%',
                  background: STRAND_COLOR[b.strand],
                }}
              />
            </div>
          ))}
        </div>
      </div>

      {currentBlock.kind !== 'production' && <PlaybackSpeedControl />}
      {audio.error && <p role="status" className="text-xs text-[var(--strand-output)]">{audio.error}</p>}

      {/* BLOCK 1: PERCEPTION */}
      {currentBlock.kind === 'perception' && perceptionItems[percStep] && (
        <div className="flex flex-1 flex-col">
          <p className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
            Oído · par mínimo ({percStep + 1}/{perceptionItems.length})
          </p>
          <h1 className="font-display mt-1 text-3xl font-extrabold tracking-tight">
            ¿Qué palabra oyes?
          </h1>

          <div className="my-8 flex flex-col items-center gap-2">
            <button
              type="button"
              aria-label="Escuchar palabra"
              onClick={() => {
                const { speaker } = perceptionItems[percStep]!;
                setHeardPairAt(null);
                audio.play([{ url: speaker.urls[percSide] }], { onEnd: () => setHeardPairAt(Date.now()) });
              }}
              className="flex h-32 w-32 items-center justify-center rounded-full border-2 border-[var(--ink)] bg-[var(--strand-fluency)] text-[var(--ink)] transition active:scale-95"
            >
              <Volume2 className="h-12 w-12" />
            </button>
            <p className="text-xs text-[var(--muted)]">Toca para escuchar</p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            {(['A', 'B'] as const).map((side) => {
              const { contrast, pair, speaker } = perceptionItems[percStep]!;
              const word = side === 'A' ? pair.wordA : pair.wordB;
              const isTarget = side === percSide;
              const isChosen = percResult?.chosen === side;

              let cls = 'border-2 border-[var(--ink)] bg-[var(--surface)]';
              if (percResult) {
                if (isTarget) cls = 'border-2 border-[var(--ink)] bg-[var(--strand-study)]';
                else if (isChosen) cls = 'border-2 border-[var(--ink)] bg-[var(--strand-output)] text-white';
                else cls = 'border border-[var(--border)] bg-[var(--bg)] opacity-60';
              }

              return (
                <button
                  key={side}
                  type="button"
                  disabled={Boolean(percResult) || heardPairAt === null}
                  onClick={async () => {
                    if (heardPairAt === null) return;
                    const correct = side === percSide;
                    setPercResult({ chosen: side, correct });
                    setStats((s) => ({
                      ...s,
                      perceptionDone: s.perceptionDone + 1,
                      perceptionCorrect: s.perceptionCorrect + (correct ? 1 : 0),
                    }));
                    await appendEvent({
                      kind: 'perception_trial',
                      payload: {
                        contrastId: contrast.id,
                        pairId: pair.id,
                        speakerId: speaker.id,
                        correct,
                        latencyMs: Date.now() - heardPairAt,
                      },
                    });
                  }}
                  className={`flex h-32 flex-col items-center justify-center gap-1 rounded-3xl p-3 transition ${cls}`}
                >
                  <span lang={pack.id} className="font-display text-3xl font-extrabold">
                    {word.text}
                  </span>
                  <span className="text-xs opacity-80">{word.glossEs}</span>
                </button>
              );
            })}
          </div>

          <p className="mt-4 text-center text-xs text-[var(--muted)]">
            Contraste: {perceptionItems[percStep]!.contrast.title}
          </p>

          {audio.error && heardPairAt === null && (
            <button type="button" onClick={advanceBlock} className="mx-auto mt-3 text-xs font-bold underline">
              Saltar este bloque
            </button>
          )}

          {percResult && (
            <div className="mt-auto pt-5">
              <p className="mb-3 rounded-2xl bg-[var(--warm)] px-4 py-2.5 text-xs leading-relaxed">
                {perceptionItems[percStep]!.contrast.articulationTipEs}
              </p>
              <button
                type="button"
                onClick={() => {
                  audio.stop();
                  setPercResult(null);
                  setHeardPairAt(null);
                  if (percStep + 1 < perceptionItems.length) {
                    setPercSide(Math.random() < 0.5 ? 'A' : 'B');
                    setPercStep((p) => p + 1);
                  } else {
                    advanceBlock();
                  }
                }}
                className="flex h-14 w-full items-center justify-center rounded-full bg-[var(--ink)] text-base font-bold text-white"
              >
                Continuar
              </button>
            </div>
          )}
        </div>
      )}

      {/* BLOCK 2: ACTIVE RECALL SRS REVIEW (Audio-first + Binary Pass/Fail OR Cloze Typing) */}
      {currentBlock.kind === 'review' &&
        (() => {
          const cards: SrsCardState[] = currentBlock.dueCards ?? [];
          const card = cards[cardIdx];
          const node = card ? nodeMap.get(card.nodeId) : undefined;
          if (!card || !node) {
            return (
              <div className="flex flex-1 flex-col items-center justify-center gap-4">
                <p className="text-sm text-[var(--muted)]">Sin tarjetas pendientes en este bloque.</p>
                <button
                  type="button"
                  onClick={advanceBlock}
                  className="h-12 rounded-full bg-[var(--ink)] px-6 text-sm font-bold text-white"
                >
                  Siguiente bloque
                </button>
              </div>
            );
          }

          const ctx = findContextForNode(node);
          const isCloze = card.skill === 'production_cloze';

          const submitReview = async (passed: boolean) => {
            audio.stop();
            setStats((s) => ({
              ...s,
              reviewsDone: s.reviewsDone + 1,
              reviewsPassed: s.reviewsPassed + (passed ? 1 : 0),
            }));
            await appendEvent({
              kind: 'recall_review',
              payload: {
                nodeId: card.nodeId,
                skill: card.skill,
                passed,
                latencyMs: Date.now() - stepStartMs,
                replays: Math.max(0, replays - 1),
              },
            });

            setRevealed(false);
            setStepStartMs(Date.now());
            setReplays(0);
            setTypedCloze('');
            setClozeCheck(null);

            if (cardIdx + 1 < cards.length) {
              setCardIdx((i) => i + 1);
            } else {
              advanceBlock();
            }
          };

          const maskedSentence = ctx.sentence.replace(
            new RegExp(ctx.targetSurface.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'),
            '_____'
          );

          return (
            <div className="flex flex-1 flex-col">
              <p className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
                {isCloze ? 'Repaso · hueco con audio' : 'Repaso · recuperación activa'} (
                {cardIdx + 1}/{cards.length})
              </p>
              <h1 className="font-display mt-1 text-2xl font-extrabold tracking-tight">
                {isCloze
                  ? 'Escribe la palabra que falta'
                  : 'Escucha y recuerda el significado antes de revelar'}
              </h1>

              <div className="mt-5 flex items-start gap-3 rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5">
                <button
                  type="button"
                  aria-label={'url' in ctx.clip ? 'Escuchar' : 'Escuchar con la voz del dispositivo'}
                  onClick={() => {
                    setReplays((r) => r + 1);
                    audio.play([ctx.clip]);
                  }}
                  className="flex h-12 w-12 flex-none items-center justify-center rounded-full border-2 border-[var(--ink)] bg-[var(--strand-fluency)]"
                >
                  <Volume2 className="h-5 w-5" />
                </button>
                <div className="min-w-0 flex-1">
                  {'text' in ctx.clip && <p className="text-xs text-[var(--muted)]">Audio con voz del dispositivo</p>}
                  {isCloze ? (
                    <>
                      <p lang={pack.id} className="text-xl font-medium leading-relaxed">
                        {maskedSentence}
                      </p>
                      <p className="mt-1 text-sm text-[var(--muted)]">{ctx.translationEs}</p>
                    </>
                  ) : revealed ? (
                    <>
                      <p lang={pack.id} className="text-xl font-medium leading-relaxed">
                        {ctx.sentence}
                      </p>
                      <p className="mt-1 text-sm text-[var(--muted)]">{ctx.translationEs}</p>
                    </>
                  ) : (
                    <div className="flex flex-col gap-1">
                      <p className="text-sm font-semibold text-[var(--muted)]">
                        El oído primero: recupera mentalmente el sentido de{' '}
                        <strong lang={pack.id} className="text-[var(--ink)]">
                          «{ctx.targetSurface}»
                        </strong>
                        .
                      </p>
                    </div>
                  )}
                </div>
              </div>

              {/* Production Cloze Typing UI */}
              {isCloze ? (
                <div className="mt-5 flex flex-col gap-3">
                  <input
                    type="text"
                    lang={pack.id}
                    value={typedCloze}
                    disabled={Boolean(clozeCheck)}
                    onChange={(e) => setTypedCloze(e.target.value)}
                    placeholder="Escribe en danés…"
                    className="h-14 rounded-2xl border-2 border-[var(--ink)] bg-[var(--surface)] px-4 text-xl font-semibold"
                  />
                  <div className="flex items-center gap-2">
                    {pack.specialChars.map((ch) => (
                      <button
                        key={ch}
                        type="button"
                        disabled={Boolean(clozeCheck)}
                        onClick={() => setTypedCloze((prev) => prev + ch)}
                        className="font-display h-11 w-11 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-lg font-bold"
                      >
                        {ch}
                      </button>
                    ))}
                    {!clozeCheck && (
                      <button
                        type="button"
                        disabled={!typedCloze.trim()}
                        onClick={() =>
                          setClozeCheck(pack.checkTypedAnswer(typedCloze, ctx.targetSurface))
                        }
                        className="ml-auto h-11 rounded-full bg-[var(--ink)] px-5 text-sm font-bold text-white disabled:opacity-40"
                      >
                        Comprobar
                      </button>
                    )}
                  </div>

                  {clozeCheck && (
                    <div className="mt-auto rounded-3xl border-2 border-[var(--ink)] bg-[var(--surface)] p-5">
                      <p className="font-display text-xl font-extrabold">
                        {clozeCheck.isAccepted ? 'Correcto' : 'Casi — repásala pronto'}
                      </p>
                      <p className="mt-1 text-sm">
                        <strong lang={pack.id}>{node.display}</strong> · {node.glossEs}
                      </p>
                      {clozeCheck.feedbackEs && (
                        <p className="mt-1 text-xs text-[var(--muted)]">{clozeCheck.feedbackEs}</p>
                      )}
                      <button
                        type="button"
                        onClick={() => void submitReview(clozeCheck.isAccepted)}
                        className="mt-4 flex h-13 w-full items-center justify-center rounded-full bg-[var(--ink)] text-sm font-bold text-white"
                      >
                        Continuar
                      </button>
                    </div>
                  )}
                </div>
              ) : !revealed ? (
                <div className="mt-auto pt-6">
                  <button
                    type="button"
                    onClick={() => setRevealed(true)}
                    className="flex h-14 w-full items-center justify-center gap-2 rounded-full bg-[var(--ink)] text-base font-bold text-white"
                  >
                    <Eye className="h-5 w-5" />
                    Mostrar respuesta
                  </button>
                </div>
              ) : (
                /* Clean Binary FSRS Grading: Again vs Good (eliminates Hard-trap calibration noise) */
                <div className="mt-auto flex flex-col gap-3 rounded-3xl border-2 border-[var(--ink)] bg-[var(--surface)] p-5">
                  <div>
                    <p lang={pack.id} className="font-display text-2xl font-extrabold">
                      {node.display}
                    </p>
                    <p className="text-sm font-semibold">{node.glossEs}</p>
                    {node.ipa && <p className="font-ipa mt-1 text-base text-[var(--muted)]">{node.ipa}</p>}
                  </div>
                  <div className="grid grid-cols-2 gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => void submitReview(false)}
                      className="flex h-14 items-center justify-center gap-2 rounded-full border-2 border-[var(--ink)] bg-[var(--strand-output)] text-base font-bold text-white"
                    >
                      <RotateCcw className="h-4 w-4" />
                      Otra vez
                    </button>
                    <button
                      type="button"
                      onClick={() => void submitReview(true)}
                      className="flex h-14 items-center justify-center gap-2 rounded-full border-2 border-[var(--ink)] bg-[var(--strand-study)] text-base font-bold text-[var(--ink)]"
                    >
                      <Check className="h-5 w-5" />
                      Bien
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })()}

      {/* BLOCK 3: INPUT (A0 SEED DIALOGUE / GRADED STORY) */}
      {currentBlock.kind === 'input' && blockContent && (
        <div className="flex flex-1 flex-col gap-4">
          <p className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
            Comprender · {blockContent.sourceType === 'seed_dialogue' ? 'diálogo semilla A0' : 'historia'}
          </p>
          <h1 lang={pack.id} className="font-display text-3xl font-extrabold tracking-tight">
            {blockContent.title}
          </h1>
          <p className="text-sm text-[var(--muted)]">
            Escucha cada frase primero. Toca cualquier botón de audio y luego pasa al siguiente bloque (o ábrelo en el Lector completo).
          </p>

          <div className="flex flex-col gap-2.5">
            {blockContent.sentences.map((s) => (
              <div
                key={s.id}
                className="flex items-start gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3.5"
              >
                <button
                  type="button"
                  aria-label={s.audioUrl || s.slowAudioUrl ? 'Escuchar frase' : 'Escuchar frase con la voz del dispositivo'}
                  onClick={() => audio.play([sentenceClip(s, pack.bcp47SpeechTag)])}
                  className="flex h-9 w-9 flex-none items-center justify-center rounded-full border border-[var(--ink)] bg-[var(--strand-fluency)]"
                >
                  <Volume2 className="h-4 w-4" />
                </button>
                <div>
                  <p lang={pack.id} className="text-base font-semibold">
                    {s.text}
                  </p>
                  <p className="text-xs text-[var(--muted)]">{s.translationEs}</p>
                  {!s.audioUrl && !s.slowAudioUrl && <p className="text-xs text-[var(--muted)]">Audio con voz del dispositivo</p>}
                </div>
              </div>
            ))}
          </div>

          <div className="mt-auto flex flex-wrap gap-2.5 pt-4">
            <Link
              to="/reader/$contentId"
              params={{ contentId: blockContent.id }}
              className="flex h-13 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)] px-5 text-sm font-bold"
            >
              Abrir en Lector
            </Link>
            <button
              type="button"
              onClick={async () => {
                if (blockContent.seedNodeIds?.length) {
                  await enrollNodes(blockContent.seedNodeIds, 'listening_meaning', 'seed');
                  setStats((s) => ({
                    ...s,
                    enrolledCount: s.enrolledCount + (blockContent.seedNodeIds?.length ?? 0),
                  }));
                }
                await completeContentWithImplicitExposures({
                  content: blockContent,
                  mode: 'input',
                  durationMs: Math.max(60_000, Date.now() - stepStartMs),
                  lookedUpNodeIds: new Set(),
                });
                advanceBlock();
              }}
              className="flex h-13 flex-1 items-center justify-center gap-2 rounded-full bg-[var(--ink)] text-sm font-bold text-white"
            >
              <Check className="h-4 w-4" />
              Completar y seguir
            </button>
          </div>
        </div>
      )}

      {/* BLOCK 4: PRODUCTION (IMMEDIATE FEEDBACK WRITING) */}
      {currentBlock.kind === 'production' && (
        <div className="flex flex-1 flex-col gap-4">
          <p className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
            Producir · respuesta con feedback inmediato
          </p>
          <h1 className="font-display text-2xl font-extrabold tracking-tight">
            {blockContent?.reflectionPromptEs ?? 'Escribe 1–2 frases en danés sobre lo que has estudiado hoy.'}
          </h1>

          <textarea
            rows={4}
            lang={pack.id}
            value={prodText}
            onChange={(e) => setProdText(e.target.value)}
            placeholder="Ej. Jeg vil gerne have en kaffe, tak."
            className="rounded-2xl border-2 border-[var(--ink)] bg-[var(--surface)] p-4 text-base font-medium"
          />

          <div className="flex flex-wrap items-center gap-2">
            {pack.specialChars.map((ch) => (
              <button
                key={ch}
                type="button"
                onClick={() => setProdText((p) => p + ch)}
                className="font-display h-11 w-11 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-lg font-bold"
              >
                {ch}
              </button>
            ))}
            <button
              type="button"
              disabled={prodLoading || !prodText.trim()}
              onClick={async () => {
                setProdLoading(true);
                const fb = await requestWritingFeedback({
                  languageId: pack.id,
                  explanationLanguage: preferences.explanationLanguage,
                  prompt: blockContent?.reflectionPromptEs ?? 'Producción libre',
                  learnerResponse: prodText.trim(),
                });
                setProdFeedback(fb);
                setProdLoading(false);
                await appendEvent({
                  kind: 'production_submission',
                  payload: {
                    contentId: blockContent?.id,
                    prompt: blockContent?.reflectionPromptEs ?? 'Producción libre',
                    responseText: prodText.trim(),
                    durationMs: Math.max(30_000, Date.now() - stepStartMs),
                    feedbackText: `${fb.correctedText} — ${fb.explanation}`,
                  },
                });
              }}
              className="ml-auto inline-flex h-11 items-center gap-2 rounded-full bg-[var(--strand-output)] px-5 text-sm font-bold text-white disabled:opacity-40"
            >
              <Send className="h-4 w-4" />
              {prodLoading ? 'Revisando…' : 'Comprobar'}
            </button>
          </div>

          {prodFeedback && (
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 text-sm">
              <p className="font-bold">
                Sugerencia: <span lang={pack.id}>{prodFeedback.correctedText}</span>
              </p>
              <p className="mt-1 text-xs text-[var(--muted)]">{prodFeedback.explanation}</p>
            </div>
          )}

          <div className="mt-auto flex gap-2 pt-4">
            <button
              type="button"
              onClick={advanceBlock}
              className="flex h-14 w-full items-center justify-center rounded-full bg-[var(--ink)] text-base font-bold text-white"
            >
              {prodFeedback ? 'Continuar' : 'Saltar por hoy'}
            </button>
          </div>
        </div>
      )}

      {/* BLOCK 5: FLUENCY / SHADOWING */}
      {currentBlock.kind === 'fluency' && blockContent && (
        <div className="flex flex-1 flex-col gap-4">
          <p className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
            Fluidez · shadowing
          </p>
          <h1 lang={pack.id} className="font-display text-3xl font-extrabold tracking-tight">
            {blockContent.title}
          </h1>
          <p className="text-sm text-[var(--muted)]">
            Escucha e imita el ritmo y las reducciones casi al unísono. Puedes grabarte para comparar.
          </p>

          <div className="flex flex-wrap items-center gap-2.5 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
            <button
              type="button"
              onClick={() => {
                if (audio.isPlaying) audio.stop();
                else audio.play(blockContent.sentences.map((s) => sentenceClip(s, pack.bcp47SpeechTag)));
              }}
              className="inline-flex h-11 items-center gap-2 rounded-full border-2 border-[var(--ink)] bg-[var(--strand-fluency)] px-4 text-sm font-bold"
            >
              {audio.isPlaying ? <Square className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
              {audio.isPlaying ? 'Detener audio' : 'Reproducir todo'}
            </button>
            {blockContent.sentences.some((s) => !s.audioUrl && !s.slowAudioUrl) && (
              <p className="text-xs text-[var(--muted)]">Las frases sin archivo se leen con la voz danesa del dispositivo.</p>
            )}

            <button
              type="button"
              disabled={recorder.isRequesting}
              onClick={
                recorder.isRecording ? recorder.stopRecording : () => void recorder.startRecording()
              }
              className={`inline-flex h-11 items-center gap-2 rounded-full px-4 text-sm font-bold ${
                recorder.isRecording
                  ? 'bg-[var(--strand-output)] text-white'
                  : 'border border-[var(--ink)] bg-[var(--bg)]'
              }`}
            >
              {recorder.isRecording ? <Square className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
              {recorder.isRecording ? 'Parar' : recorder.isRequesting ? 'Esperando permiso…' : 'Grabar shadowing'}
            </button>
            {recorder.recordedUrl && (
              <audio controls src={recorder.recordedUrl} onPlay={stopPlayback} className="h-10 max-w-full" />
            )}
          </div>
          {recorder.error && <p role="status" className="text-xs text-[var(--strand-output)]">{recorder.error}</p>}

          <div className="mt-auto pt-4">
            <button
              type="button"
              onClick={async () => {
                await completeContentWithImplicitExposures({
                  content: blockContent,
                  mode: 'shadowing',
                  durationMs: Math.max(60_000, Date.now() - stepStartMs),
                  lookedUpNodeIds: new Set(),
                });
                advanceBlock();
              }}
              className="flex h-14 w-full items-center justify-center gap-2 rounded-full bg-[var(--ink)] text-base font-bold text-white"
            >
              <Check className="h-5 w-5" />
              Terminar sesión
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
