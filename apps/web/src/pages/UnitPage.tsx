import { Link, useNavigate, useParams } from '@tanstack/react-router';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Mic,
  Plus,
  RotateCcw,
  SkipForward,
  Square,
  Volume2,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  findCourseUnit,
  isLearnerDefinedNodeId,
  pickUnitCheckItems,
  learnerDefinedNodeId,
  makeCardKey,
  type ContentToken,
  type GuidedPracticeItem,
  type KnowledgeNode,
  type NodeId,
} from '@lenguage/core';
import { sentenceClip, stopPlayback } from '../audio/playback.ts';
import { useAudioPlayback, useVoiceRecorder } from '../audio/speechEngine.ts';
import { NON_LEXICAL_PREFIX, NodeInspectorSheet } from '../components/NodeInspectorSheet.tsx';
import { PlaybackSpeedControl } from '../components/PlaybackSpeedControl.tsx';
import { TheoryCardView } from '../components/TheoryCardView.tsx';
import type { TutorContext } from '../components/TutorPanel.tsx';
import { WritingPractice } from '../components/WritingPractice.tsx';
import { ChoiceQuiz } from '../components/ChoiceQuiz.tsx';
import { createActiveTimer } from '../state/activeTime.ts';
import { practiceItemToQuiz, shuffledOrder } from '../state/quiz.ts';
import { learnerNode, useLearner } from '../state/LearnerProvider.tsx';
import { assessUnitWork } from '../state/unitWork.ts';

type UnitStepId = 'theory' | 'vocab' | 'practice' | 'dialogue' | 'production';

const ATTACHED_CLOSING_PUNCT = /^[.,!?:;…)\]}»”"']+$/u;
const ATTACHED_OPENING_PUNCT = /^[(\[{«“"¿¡]+$/u;

function computeSpacing(text: string, tokens: readonly ContentToken[]): boolean[] {
  let cursor = 0;
  return tokens.map((token, index) => {
    if (index === 0) {
      const at = text.indexOf(token.surface, cursor);
      if (at >= 0) cursor = at + token.surface.length;
      return false;
    }
    const prev = tokens[index - 1]!;
    const at = text.indexOf(token.surface, cursor);
    if (at < 0) {
      if (token.isPunctuation && ATTACHED_CLOSING_PUNCT.test(token.surface)) return false;
      if (prev.isPunctuation && ATTACHED_OPENING_PUNCT.test(prev.surface)) return false;
      return !token.isPunctuation;
    }
    const spaced = at > 0 && /\s/.test(text[at - 1]!);
    cursor = at + token.surface.length;
    if (token.isPunctuation && ATTACHED_CLOSING_PUNCT.test(token.surface)) return false;
    return spaced;
  });
}

/** Deterministic non-trivial shuffle of indices [0..n-1] keyed by item id. */
function shuffledIndices(count: number, seedStr: string): number[] {
  const arr = Array.from({ length: count }, (_, i) => i);
  if (count <= 1) return arr;
  let hash = 2166136261;
  for (let i = 0; i < seedStr.length; i++) {
    hash ^= seedStr.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  for (let i = count - 1; i > 0; i--) {
    hash = Math.imul(hash ^ (hash >>> 15), 2246822507);
    const j = Math.abs(hash) % (i + 1);
    const tmp = arr[i]!;
    arr[i] = arr[j]!;
    arr[j] = tmp;
  }
  // Ensure order differs from identity so learner actually orders the sentence
  if (arr.every((v, idx) => v === idx)) {
    const first = arr[0]!;
    arr[0] = arr[count - 1]!;
    arr[count - 1] = first;
  }
  return arr;
}

export function UnitPage() {
  const { unitId } = useParams({ from: '/course/$unitId' });
  const { historyLoaded } = useLearner();
  // Wait for the history so a position saved on another device is restored.
  if (!historyLoaded) return <p className="py-10 text-center text-sm text-[var(--muted)]">Cargando…</p>;
  return <UnitRunner key={unitId} unitId={unitId} />;
}

function UnitRunner({ unitId }: { unitId: string }) {
  const {
    pack,
    nodeMap,
    allContents,
    projection,
    preferences,
    appendEvent,
    enrollNodes,
    completeContentWithImplicitExposures,
    recordCourseUnitCompleted,
    deviceId,
  } = useLearner();

  const entry = useMemo(() => findCourseUnit(pack, unitId), [pack, unitId]);
  const navigate = useNavigate();
  const audio = useAudioPlayback();
  const recorder = useVoiceRecorder();

  const dialogue = useMemo(
    () =>
      entry?.unit.dialogueContentId
        ? allContents.find((c) => c.id === entry.unit.dialogueContentId)
        : undefined,
    [allContents, entry?.unit.dialogueContentId]
  );

  const keyNodes = useMemo(
    () =>
      (entry?.unit.keyNodeIds ?? [])
        .map((id) => nodeMap.get(id))
        .filter((n): n is KnowledgeNode => Boolean(n)),
    [entry?.unit.keyNodeIds, nodeMap]
  );

  // Position saved earlier on this or another device (cleared once the unit is finished).
  const savedProgress = useMemo(() => projection.unitProgress.get(unitId), [unitId]); // eslint-disable-line react-hooks/exhaustive-deps

  const steps = useMemo<{ id: UnitStepId; label: string }[]>(() => {
    if (!entry) return [];
    const list: { id: UnitStepId; label: string }[] = [];
    if (entry.unit.theoryCards.length > 0) list.push({ id: 'theory', label: 'Entender' });
    if (keyNodes.length > 0) list.push({ id: 'vocab', label: 'Palabras' });
    if (entry.unit.practiceItems.length > 0) list.push({ id: 'practice', label: 'Practicar' });
    if (dialogue) list.push({ id: 'dialogue', label: 'Diálogo' });
    if (entry.unit.production) list.push({ id: 'production', label: 'Tu turno' });
    return list;
  }, [dialogue, entry, keyNodes.length]);

  const completingRef = useRef(false);

  const [stepIdx, setStepIdx] = useState(() => Math.max(0, steps.findIndex((step) => step.id === savedProgress?.stepId)));
  const [completedState, setCompletedState] = useState<{
    outcome: 'completed' | 'skipped' | 'tested_out';
    enrolledIds: NodeId[];
    deferredIds: NodeId[];
    practiceCorrect: number;
    practiceTotal: number;
  } | null>(null);
  const [saving, setSaving] = useState(false);
  // «Ya lo sé»: a short check from the unit's own exercises before moving on.
  const [check, setCheck] = useState<'idle' | 'running' | 'failed'>('idle');

  // Guided practice state
  const [practiceIdx, setPracticeIdx] = useState(() => savedProgress?.practiceIdx ?? 0);
  const optionOrders = useMemo(
    () =>
      new Map(
        (entry?.unit.practiceItems ?? []).flatMap((item) =>
          item.kind === 'build_sentence' ? [] : [[item.id, shuffledOrder(item.options.length)] as const]
        )
      ),
    [entry]
  );
  const [selectedChoice, setSelectedChoice] = useState<number | null>(null);
  const [builtOrder, setBuiltOrder] = useState<number[]>([]);
  const [practiceChecked, setPracticeChecked] = useState<{ correct: boolean } | null>(null);
  const [practiceResults, setPracticeResults] = useState<Record<string, boolean>>(() => savedProgress?.practiceResults ?? {});

  // Dialogue step state
  const [preferSlow, setPreferSlow] = useState(false);
  const [shownTransIds, setShownTransIds] = useState<Set<string>>(new Set());
  const [lookedUpIds, setLookedUpIds] = useState<Set<NodeId>>(new Set());
  const [inspectedNode, setInspectedNode] = useState<KnowledgeNode | null>(null);
  const [inspectedMwes, setInspectedMwes] = useState<KnowledgeNode[]>([]);
  const [inspectedSentenceId, setInspectedSentenceId] = useState<string | undefined>();
  const [tutorContext, setTutorContext] = useState<TutorContext | undefined>();

  // Production step state
  const [prodSubmitted, setProdSubmitted] = useState(false);
  const [sentenceIdx, setSentenceIdx] = useState(() => savedProgress?.sentenceIdx ?? 0);
  const draftRef = useRef(savedProgress?.draft ?? '');
  const [restoredDraft, setRestoredDraft] = useState(savedProgress?.draft);
  const [otherDraft, setOtherDraft] = useState(savedProgress?.otherDraft);
  const resumedFrom = useRef(savedProgress);

  // Active study time per step: only while visible, idle stretches capped.
  const timerRef = useRef(createActiveTimer());
  const finishedRef = useRef(false);
  const lastSavedRef = useRef('');
  const heardRef = useRef(new Set(savedProgress?.heardSentences ?? []));
  const [heardCount, setHeardCount] = useState(heardRef.current.size);
  const markHeard = (idx: number) => {
    setSentenceIdx(idx);
    heardRef.current.add(idx);
    setHeardCount(heardRef.current.size);
  };
  const dialogueMsSoFar = () => (savedProgress?.dialogueMs ?? 0) + (timerRef.current.byStep().dialogue ?? 0);
  const saveProgress = (force = false) => {
    if (finishedRef.current || !entry || projection.completedUnitIds.has(entry.unit.id)) return;
    const payload = {
      unitId,
      stepId: steps[stepIdx]?.id ?? 'theory',
      practiceIdx,
      practiceResults,
      sentenceIdx,
      heardSentences: heardRef.current.size > 0 ? [...heardRef.current] : undefined,
      dialogueMs: Math.round(dialogueMsSoFar()) || undefined,
      draft: draftRef.current.trim() ? draftRef.current.slice(0, 2000) : undefined,
      activeMs: Math.round((savedProgress?.activeMs ?? 0) + timerRef.current.totalMs()),
    };
    const signature = JSON.stringify({ ...payload, activeMs: 0, dialogueMs: 0 });
    if (!force && signature === lastSavedRef.current) return;
    // Nothing done yet: opening a unit is not progress.
    if (!savedProgress && stepIdx === 0 && practiceIdx === 0 && !payload.draft && Object.keys(practiceResults).length === 0) return;
    lastSavedRef.current = signature;
    void appendEvent({ kind: 'unit_progress_saved', payload });
  };
  const saveProgressRef = useRef(saveProgress);
  saveProgressRef.current = saveProgress;
  useEffect(() => {
    saveProgressRef.current();
  }, [stepIdx, practiceIdx]);
  useEffect(() => {
    const onHide = () => {
      if (document.hidden) saveProgressRef.current();
    };
    document.addEventListener('visibilitychange', onHide);
    const interval = window.setInterval(() => saveProgressRef.current(), 20_000);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.clearInterval(interval);
      saveProgressRef.current();
    };
  }, []);
  const currentStepId = steps[stepIdx]?.id ?? 'start';
  useEffect(() => {
    timerRef.current.setStep(currentStepId);
  }, [currentStepId]);
  useEffect(() => {
    const timer = timerRef.current;
    const touch = () => timer.touch();
    const onVisibility = () => (document.hidden ? timer.pause() : timer.resume());
    window.addEventListener('pointerdown', touch);
    window.addEventListener('keydown', touch);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pointerdown', touch);
      window.removeEventListener('keydown', touch);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  if (!entry) {
    return (
      <section className="mx-auto my-10 flex max-w-md flex-col items-center gap-4 rounded-[28px] border-2 border-[var(--ink)] bg-[var(--surface)] p-6 text-center">
        <h1 className="font-display text-2xl font-extrabold">Unidad no encontrada</h1>
        <p className="text-sm text-[var(--muted)]">
          Esta unidad no existe en el paquete de idioma actual.
        </p>
        <Link
          to="/course"
          className="inline-flex h-12 items-center justify-center rounded-full bg-[var(--ink)] px-6 text-sm font-bold text-white"
        >
          Volver al curso
        </Link>
      </section>
    );
  }

  const { module: mod, unit, nextUnit } = entry;
  const checkItems = pickUnitCheckItems(unit);
  const alreadyDone = projection.completedUnitIds.has(unit.id);
  const activeStep = steps[stepIdx];
  const activePractice: GuidedPracticeItem | undefined = unit.practiceItems[practiceIdx];

  const practiceTotal = unit.practiceItems.length;
  const practiceCorrect = Object.values(practiceResults).filter(Boolean).length;

  const currentWork = () =>
    assessUnitWork({
      practiceTotal,
      practiceAnswered: Object.keys(practiceResults).length,
      sentenceCount: dialogue?.sentences.length ?? 0,
      sentencesHeard: heardCount,
      dialogueMs: dialogueMsSoFar(),
      hasProduction: Boolean(unit.production),
      wrote: prodSubmitted,
    });

  const resetPracticeItemState = () => {
    setSelectedChoice(null);
    setBuiltOrder([]);
    setPracticeChecked(null);
  };

  const goToStep = (index: number) => {
    audio.stop();
    recorder.clearRecording();
    setInspectedNode(null);
    setStepIdx(Math.max(0, Math.min(steps.length - 1, index)));
  };

  const finishUnit = async (requested: 'completed' | 'skipped' | 'tested_out') => {
    if (completingRef.current) return;
    const work = currentWork();
    // Steps can be jumped over: reaching the end without doing any of them is skipping the unit.
    const outcome = requested === 'completed' && !work.worked ? 'skipped' : requested;
    if (outcome === 'skipped' && alreadyDone) {
      audio.stop();
      void navigate({ to: '/course' });
      return;
    }
    const studiedDialogue = outcome === 'completed' && work.dialogueStudied ? dialogue : undefined;
    completingRef.current = true;
    finishedRef.current = true;
    setSaving(true);
    try {
      audio.stop();
      recorder.clearRecording();
      // The dialogue and the writing credit their own minutes: the unit event only adds the rest.
      const byStep = timerRef.current.byStep();
      // Time spent before resuming (on this or another device) counts too.
      const activeMs = Object.values(byStep).reduce((sum, ms) => sum + ms, 0) + (resumedFrom.current?.activeMs ?? 0);
      const dialogueMs = studiedDialogue ? dialogueMsSoFar() : 0;
      const productionMs = prodSubmitted ? (byStep.production ?? 0) : 0;
      const unitOnlyMs = Math.max(0, activeMs - dialogueMs - productionMs);

      let enrolledIds: NodeId[] = [];
      let deferredIds: NodeId[] = [];
      if (outcome === 'completed' && unit.keyNodeIds.length > 0) {
        const res = await enrollNodes(unit.keyNodeIds, 'listening_meaning', 'seed', {
          respectDailyCap: true,
        });
        enrolledIds = res.enrolled;
        deferredIds = res.deferred;
      }

      if (studiedDialogue) {
        await completeContentWithImplicitExposures({
          content: studiedDialogue,
          mode: 'input',
          durationMs: dialogueMs,
          lookedUpNodeIds: lookedUpIds,
          unitId: unit.id,
        });
      }

      await recordCourseUnitCompleted({
        unitId: unit.id,
        durationMs: outcome === 'completed' ? unitOnlyMs : outcome === 'tested_out' ? activeMs : 0,
        outcome,
        timing: 'active',
        practiceScore:
          outcome === 'completed' && practiceTotal > 0 ? practiceCorrect / practiceTotal : undefined,
      });

      setCompletedState({
        outcome,
        enrolledIds,
        deferredIds,
        practiceCorrect,
        practiceTotal,
      });
    } finally {
      completingRef.current = false;
      setSaving(false);
    }
  };

  const goNextStepOrFinish = () => {
    if (stepIdx + 1 < steps.length) {
      goToStep(stepIdx + 1);
    } else {
      void finishUnit('completed');
    }
  };

  const lastStepWork = currentWork();
  const pendingSteps = [
    ...(practiceTotal > 0 && !lastStepWork.practiced ? ['Practicar'] : []),
    ...(dialogue && !lastStepWork.dialogueStudied ? ['Diálogo'] : []),
  ];

  // ============================================================================
  // Render Unit Completion Summary
  // ============================================================================
  if (completedState) {
    const enrolledNodes = completedState.enrolledIds
      .map((id) => nodeMap.get(id))
      .filter((n): n is KnowledgeNode => Boolean(n));

    return (
      <div className="flex flex-col gap-5 py-4">
        <div className="flex items-center justify-between gap-3">
          <Link
            to="/course"
            className="inline-flex h-10 items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 text-xs font-bold"
          >
            <ArrowLeft className="h-4 w-4" />
            Curso
          </Link>
          <span className="rounded-full bg-[var(--strand-study)] px-3 py-1 text-xs font-bold text-[var(--ink)]">
            {mod.code} · Unidad {unit.code}
          </span>
        </div>

        <section className="flex flex-col gap-4 rounded-[28px] border-2 border-[var(--ink)] bg-[var(--surface)] p-6">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="mt-0.5 h-8 w-8 flex-none text-[var(--strand-study)]" />
            <div>
              <h1 className="font-display text-3xl font-extrabold tracking-tight">
                {completedState.outcome === 'skipped'
                  ? 'Unidad omitida'
                  : completedState.outcome === 'tested_out'
                    ? 'Unidad demostrada'
                    : 'Unidad completada'}
              </h1>
              <p className="mt-1 text-sm text-[var(--muted)]">{unit.titleEs}</p>
            </div>
          </div>
          {completedState.outcome === 'skipped' && (
            <p className="text-sm text-[var(--muted)]">
              El curso sigue adelante. Sus palabras quedan en Repaso → práctica libre como «omitida» por si quieres comprobarlas, y
              puedes volver a la unidad desde Curso cuando quieras.
            </p>
          )}
          {completedState.outcome === 'tested_out' && (
            <p className="text-sm text-[var(--muted)]">
              Acertaste la comprobación, así que cuenta como demostrada y sus palabras entran en tu práctica libre.
            </p>
          )}

          {completedState.outcome === 'completed' && completedState.practiceTotal > 0 && (
            <div className="rounded-2xl bg-[var(--bg)] p-4 text-sm">
              <p className="text-xs font-semibold text-[var(--muted)]">Práctica guiada</p>
              <p className="font-display mt-0.5 text-2xl font-extrabold tabular-nums">
                {completedState.practiceCorrect} de {completedState.practiceTotal} a la primera
              </p>
            </div>
          )}

          {enrolledNodes.length > 0 && (
            <div className="border-t border-[var(--border)] pt-4">
              <p className="text-xs font-bold text-[var(--muted)]">
                Añadidas a tu repaso FSRS ({enrolledNodes.length})
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {enrolledNodes.map((n) => (
                  <span
                    key={n.id}
                    className="rounded-full bg-[var(--warm)] px-2.5 py-1 text-xs font-semibold"
                  >
                    <span lang={pack.id} className="font-bold">
                      {n.display}
                    </span>{' '}
                    · {n.glossEs}
                  </span>
                ))}
              </div>
            </div>
          )}

          {completedState.deferredIds.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[var(--warm)]/75 px-4 py-3 text-xs">
              <p className="min-w-0 flex-1">
                {completedState.deferredIds.length === 1
                  ? `1 palabra nueva de esta unidad quedó fuera por tu límite diario (${preferences.maxNewPerDay}/día).`
                  : `${completedState.deferredIds.length} palabras nuevas de esta unidad quedaron fuera por tu límite diario (${preferences.maxNewPerDay}/día).`}
              </p>
              <button
                type="button"
                disabled={saving}
                onClick={async () => {
                  setSaving(true);
                  try {
                    const res = await enrollNodes(
                      completedState.deferredIds,
                      'listening_meaning',
                      'seed',
                      { respectDailyCap: false }
                    );
                    setCompletedState((prev) =>
                      prev
                        ? {
                            ...prev,
                            enrolledIds: [...prev.enrolledIds, ...res.enrolled],
                            deferredIds: [],
                          }
                        : prev
                    );
                  } finally {
                    setSaving(false);
                  }
                }}
                className="inline-flex h-9 items-center gap-1 rounded-full bg-[var(--ink)] px-3.5 text-xs font-bold text-white disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" />
                Añadir igualmente
              </button>
            </div>
          )}
        </section>

        <div className="flex flex-col gap-2.5 sm:flex-row">
          {nextUnit ? (
            <Link
              to="/course/$unitId"
              params={{ unitId: nextUnit.id }}
              className="flex h-14 flex-1 items-center justify-center gap-2 rounded-full bg-[var(--ink)] px-6 text-base font-bold text-white transition hover:opacity-90"
            >
              Siguiente: {nextUnit.code} · {nextUnit.titleEs}
              <ArrowRight className="h-4 w-4 flex-none" />
            </Link>
          ) : (
            <Link
              to="/course"
              className="flex h-14 flex-1 items-center justify-center rounded-full bg-[var(--ink)] text-base font-bold text-white"
            >
              Volver al curso
            </Link>
          )}
          <Link
            to="/"
            className="flex h-14 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)] px-6 text-sm font-bold"
          >
            Ir a Hoy
          </Link>
        </div>
      </div>
    );
  }

  // ============================================================================
  // Token click handler for Dialogue step
  // ============================================================================
  const handleDialogueTokenClick = (token: ContentToken, sentenceId: string) => {
    if (!dialogue) return;
    const sentence = dialogue.sentences.find((entrySentence) => entrySentence.id === sentenceId);
    const mweNodes = (token.mweIds ?? [])
      .map((id) => nodeMap.get(id))
      .filter((n): n is KnowledgeNode => Boolean(n));

    const properNameNote = pack.properNames?.[token.surface];
    const isName =
      Boolean(properNameNote) || (!token.nodeId && /^\p{Lu}/u.test(token.surface));

    if (token.isNonLexical || isName) {
      const isNumber = /\p{N}/u.test(token.surface) && !properNameNote;
      setInspectedNode({
        id: `${NON_LEXICAL_PREFIX}${token.surface}`,
        languageId: pack.id,
        kind: 'lemma',
        canonicalKey: token.surface,
        display: token.surface,
        glossEs: properNameNote
          ? `Nombre propio · ${properNameNote}`
          : isNumber
            ? 'Cifra'
            : 'Nombre propio',
        partOfSpeech: 'no cuenta en la cobertura',
      });
    } else {
      const nodeId = token.nodeId ?? learnerDefinedNodeId(pack.id, token.surface);
      const node =
        nodeMap.get(nodeId) ??
        learnerNode(pack, nodeId, token.surface.toLowerCase(), sentence?.text);
      setInspectedNode(node);
      setLookedUpIds((prev) => new Set([...prev, node.id, ...(token.mweIds ?? [])]));
      void appendEvent({
        kind: 'node_lookup',
        payload: { nodeId: node.id, contentId: dialogue.id, sentenceId, addedToSrs: false },
      });
    }

    setInspectedMwes(mweNodes);
    setInspectedSentenceId(sentenceId);
    setTutorContext(
      sentence
        ? {
            sentence: sentence.text,
            translationEs: sentence.translationEs || undefined,
            focus: token.surface,
            focusNodeId: token.nodeId,
          }
        : undefined
    );
  };

  if (check !== 'idle') {
    return (
      <div className="mx-auto flex w-full max-w-xl flex-col gap-5 py-4">
        <button
          type="button"
          onClick={() => setCheck('idle')}
          className="inline-flex h-10 w-fit items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3.5 text-xs font-bold"
        >
          <ArrowLeft className="h-4 w-4" />
          Volver a la unidad
        </button>
        {check === 'running' ? (
          <ChoiceQuiz
            header={
              <div>
                <h1 className="font-display text-2xl font-extrabold">¿Ya lo sabes? Compruébalo</h1>
                <p className="mt-1 text-sm text-[var(--muted)]">
                  {checkItems.length} preguntas de la unidad {unit.code}. Si aciertas todas, cuenta como demostrada.
                </p>
              </div>
            }
            questions={checkItems.map((item) => practiceItemToQuiz(item, pack.bcp47SpeechTag, pack.id))}
            langTag={pack.id}
            doneLabel="Ver resultado"
            onDone={(answers) => {
              if (answers.every((answer) => answer.correct)) void finishUnit('tested_out');
              else setCheck('failed');
            }}
          />
        ) : (
          <section className="flex flex-col gap-3 rounded-[28px] border-2 border-[var(--ink)] bg-[var(--surface)] p-6">
            <h1 className="font-display text-2xl font-extrabold">Aún hay algo que repasar</h1>
            <p className="text-sm text-[var(--muted)]">
              Fallaste alguna pregunta. Hacer la unidad lleva unos {unit.estimatedMinutes} minutos; también puedes omitirla y
              volver más tarde.
            </p>
            <button
              type="button"
              onClick={() => setCheck('idle')}
              className="inline-flex min-h-12 items-center justify-center rounded-full bg-[var(--ink)] px-6 text-sm font-bold text-white"
            >
              Hacer la unidad
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void finishUnit('skipped')}
              className="inline-flex min-h-12 items-center justify-center rounded-full border border-[var(--border)] px-6 text-sm font-bold disabled:opacity-50"
            >
              Omitir igualmente
            </button>
          </section>
        )}
      </div>
    );
  }

  return (
    <div className="flex min-h-[calc(100dvh-40px)] flex-col gap-5">
      {/* Top bar: back + clickable step pills + skip */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          to="/course"
          onClick={() => stopPlayback()}
          className="inline-flex h-10 items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3.5 text-xs font-bold"
        >
          <ArrowLeft className="h-4 w-4" />
          Curso
        </Link>

        <span className="text-xs font-bold text-[var(--muted)]">
          {mod.code} · Unidad {unit.code}
        </span>
        <Link to="/course/vocabulary" search={{ unit: unit.id }} className="text-xs font-bold underline">Ver vocabulario</Link>

        {!alreadyDone && (
          <button
            type="button"
            disabled={saving}
            onClick={() => {
              audio.stop();
              if (checkItems.length > 0) setCheck('running');
              else void finishUnit('skipped');
            }}
            className="inline-flex h-9 items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--bg)] px-3 text-xs font-semibold text-[var(--muted)] hover:border-[var(--ink)] hover:text-[var(--ink)] disabled:opacity-50"
          >
            <SkipForward className="h-3.5 w-3.5" />
            Ya lo sé
          </button>
        )}
      </div>

      {resumedFrom.current && (
        <p role="status" className="rounded-2xl bg-[var(--warm)] px-4 py-2.5 text-xs font-semibold">
          Retomas donde lo dejaste
          {resumedFrom.current.deviceId !== deviceId ? ' en otro dispositivo' : ''}:{' '}
          {steps.find((step) => step.id === resumedFrom.current?.stepId)?.label ?? 'inicio'}
          {resumedFrom.current.draft ? ' · con tu borrador' : ''}.
        </p>
      )}

      {/* Clickable Step Stepper */}
      <nav aria-label="Pasos de la unidad" className="flex gap-1.5 overflow-x-auto pb-1">
        {steps.map((step, idx) => {
          const isCurrent = idx === stepIdx;
          const isPast = idx < stepIdx;
          return (
            <button
              key={step.id}
              type="button"
              onClick={() => goToStep(idx)}
              className={`inline-flex h-9 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-3 text-xs font-bold transition ${
                isCurrent
                  ? 'bg-[var(--ink)] text-white'
                  : isPast
                    ? 'bg-[var(--strand-study)]/25 text-[var(--ink)] hover:bg-[var(--strand-study)]/40'
                    : 'border border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              <span className="tabular-nums">{idx + 1}.</span>
              {step.label}
            </button>
          );
        })}
      </nav>

      {activeStep?.id !== 'production' && <PlaybackSpeedControl />}
      {audio.error && (
        <p role="status" className="text-xs text-[var(--strand-output)]">
          {audio.error}
        </p>
      )}

      {/* ==================================================================== */}
      {/* STEP 1: THEORY                                                       */}
      {/* ==================================================================== */}
      {activeStep?.id === 'theory' && (
        <div className="flex flex-1 flex-col gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
              Paso 1 · Entender la base
            </p>
            <h1 className="font-display mt-1 text-3xl font-extrabold tracking-tight">
              {unit.titleEs}
            </h1>
            <p className="mt-1 text-sm text-[var(--muted)]">{unit.objectiveEs}</p>
          </div>

          <div className="flex flex-col gap-4">
            {unit.theoryCards.map((card) => (
              <TheoryCardView
                key={card.id}
                card={card}
                languageId={pack.id}
                bcp47SpeechTag={pack.bcp47SpeechTag}
                onPlayClip={(c) => audio.play([c])}
              />
            ))}
          </div>

          <div className="mt-auto pt-3">
            <button
              type="button"
              onClick={goNextStepOrFinish}
              className="flex h-14 w-full items-center justify-center gap-2 rounded-full bg-[var(--ink)] text-base font-bold text-white"
            >
              Siguiente: {steps[stepIdx + 1]?.label ?? 'Continuar'}
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* STEP 2: PRE-TEACH KEY VOCABULARY                                     */}
      {/* ==================================================================== */}
      {activeStep?.id === 'vocab' && (
        <div className="flex flex-1 flex-col gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
              Paso {stepIdx + 1} · Piezas clave ({keyNodes.length})
            </p>
            <h1 className="font-display mt-1 text-2xl font-extrabold tracking-tight">
              Escucha y repite estas palabras antes de practicar
            </h1>
            <p className="mt-1 text-sm text-[var(--muted)]">
              Toca el altavoz de cada ficha, fíjate en el truco de pronunciación y dilo en voz alta una vez.
            </p>
          </div>

          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {keyNodes.map((node) => {
              const hasCard = projection.cards.has(makeCardKey(node.id, 'listening_meaning'));
              const isKnown = projection.nodes.get(node.id)?.status === 'known';
              return (
                <li
                  key={node.id}
                  className="flex flex-col gap-2 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p lang={pack.id} className="font-display text-xl font-extrabold">
                        {node.display}
                      </p>
                      <p className="text-sm font-semibold text-[var(--ink)]/85">{node.glossEs}</p>
                      {node.ipa && (
                        <p lang="da-fonipa" className="font-ipa mt-0.5 text-xs text-[var(--muted)]">
                          {node.ipa}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      aria-label={`Escuchar ${node.display}`}
                      onClick={() =>
                        audio.play([
                          node.audioUrl
                            ? { url: node.audioUrl }
                            : { text: node.surfaceForms?.[0] ?? node.display, langTag: pack.bcp47SpeechTag },
                        ])
                      }
                      className="flex h-11 w-11 flex-none items-center justify-center rounded-full border-2 border-[var(--ink)] bg-[var(--strand-fluency)] text-[var(--ink)] transition active:scale-95"
                    >
                      <Volume2 className="h-5 w-5" />
                    </button>
                  </div>

                  {node.orthographyHints && node.orthographyHints.length > 0 && (
                    <div className="rounded-xl bg-[var(--warm)]/75 px-3 py-1.5 text-xs leading-snug">
                      {node.orthographyHints.map((h, i) => (
                        <p key={i}>
                          <strong className="font-ipa">{h.symbol}</strong> · {h.noteEs}
                        </p>
                      ))}
                    </div>
                  )}

                  {(isKnown || hasCard) && (
                    <p className="text-[11px] font-semibold text-[var(--strand-study)]">
                      {isKnown ? 'Ya marcada como conocida' : 'Ya está en tu repaso FSRS'}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>

          <div className="mt-auto flex gap-2.5 pt-3">
            <button
              type="button"
              onClick={() => goToStep(stepIdx - 1)}
              className="flex h-14 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)] px-5 text-sm font-bold"
            >
              Atrás
            </button>
            <button
              type="button"
              onClick={goNextStepOrFinish}
              className="flex h-14 flex-1 items-center justify-center gap-2 rounded-full bg-[var(--ink)] text-base font-bold text-white"
            >
              Siguiente: {steps[stepIdx + 1]?.label ?? 'Continuar'}
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* STEP 3: GUIDED PRACTICE DRILLS                                       */}
      {/* ==================================================================== */}
      {activeStep?.id === 'practice' && activePractice && (
        <div className="flex flex-1 flex-col gap-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
              Práctica guiada · ejercicio {practiceIdx + 1} de {unit.practiceItems.length}
            </p>
            <button
              type="button"
              onClick={() => goToStep(0)}
              className="text-xs font-bold text-[var(--muted)] underline hover:text-[var(--ink)]"
            >
              Repasar teoría
            </button>
          </div>

          <h1 className="font-display text-2xl font-extrabold tracking-tight">
            {activePractice.promptEs}
          </h1>

          {/* KIND A: LISTEN & CHOOSE */}
          {activePractice.kind === 'listen_choose' && (
            <div className="flex flex-col gap-4">
              <div className="flex flex-col items-center gap-2 py-3">
                <button
                  type="button"
                  aria-label="Escuchar audio del ejercicio"
                  onClick={() =>
                    audio.play([
                      activePractice.audioUrl
                        ? { url: activePractice.audioUrl }
                        : { text: activePractice.audioText, langTag: pack.bcp47SpeechTag },
                    ])
                  }
                  className="flex h-24 w-24 items-center justify-center rounded-full border-2 border-[var(--ink)] bg-[var(--strand-fluency)] text-[var(--ink)] transition active:scale-95"
                >
                  <Volume2 className="h-10 w-10" />
                </button>
                <p className="text-xs text-[var(--muted)]">
                  {activePractice.cueEs ?? 'Toca para escuchar las veces que necesites'}
                </p>
              </div>

              <div className="grid grid-cols-1 gap-2.5">
                {optionOrders.get(activePractice.id)!.map((idx) => {
                  const opt = activePractice.options[idx]!;
                  const isCorrect = idx === activePractice.correctIndex;
                  const isPicked = selectedChoice === idx;
                  let cls = 'border-2 border-[var(--ink)]/20 bg-[var(--surface)] hover:border-[var(--ink)]';
                  if (practiceChecked) {
                    if (isCorrect) {
                      cls = 'border-2 border-[var(--ink)] bg-[var(--strand-study)] text-[var(--ink)]';
                    } else if (isPicked) {
                      cls = 'border-2 border-[var(--ink)] bg-[var(--strand-output)] text-white';
                    } else {
                      cls = 'border border-[var(--border)] bg-[var(--bg)] opacity-55';
                    }
                  }
                  return (
                    <button
                      key={idx}
                      type="button"
                      disabled={Boolean(practiceChecked)}
                      onClick={() => {
                        setSelectedChoice(idx);
                        const ok = idx === activePractice.correctIndex;
                        setPracticeChecked({ correct: ok });
                        setPracticeResults((prev) =>
                          prev[activePractice.id] === undefined
                            ? { ...prev, [activePractice.id]: ok }
                            : prev
                        );
                      }}
                      className={`flex min-h-16 flex-col items-start justify-center rounded-2xl px-4 py-3 text-left transition ${cls}`}
                    >
                      <span lang={pack.id} className="font-display text-xl font-extrabold">
                        {opt.label}
                      </span>
                      {opt.sublabelEs && (
                        <span className="text-xs opacity-80">{opt.sublabelEs}</span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* KIND B: FILL IN THE BLANK CHOICE */}
          {activePractice.kind === 'fill_choice' && (
            <div className="flex flex-col gap-4">
              <div className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5">
                <p lang={pack.id} className="font-display text-2xl font-extrabold leading-relaxed">
                  {activePractice.before}
                  <span
                    className={`mx-1 inline-block min-w-[72px] rounded-xl border-b-2 px-2.5 py-0.5 text-center ${
                      practiceChecked
                        ? practiceChecked.correct
                          ? 'border-[var(--strand-study)] bg-[var(--strand-study)]/25'
                          : 'border-[var(--strand-output)] bg-[var(--strand-output)]/15'
                        : 'border-[var(--ink)] bg-[var(--warm)]'
                    }`}
                  >
                    {selectedChoice !== null ? activePractice.options[selectedChoice] : '___'}
                  </span>
                  {activePractice.after}
                </p>
                <p className="mt-2 text-sm text-[var(--muted)]">{activePractice.translationEs}</p>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                {optionOrders.get(activePractice.id)!.map((idx) => {
                  const opt = activePractice.options[idx]!;
                  const isCorrect = idx === activePractice.correctIndex;
                  const isPicked = selectedChoice === idx;
                  let cls = 'border-2 border-[var(--ink)]/20 bg-[var(--surface)] hover:border-[var(--ink)]';
                  if (practiceChecked) {
                    if (isCorrect) {
                      cls = 'border-2 border-[var(--ink)] bg-[var(--strand-study)] text-[var(--ink)]';
                    } else if (isPicked) {
                      cls = 'border-2 border-[var(--ink)] bg-[var(--strand-output)] text-white';
                    } else {
                      cls = 'border border-[var(--border)] bg-[var(--bg)] opacity-55';
                    }
                  }
                  return (
                    <button
                      key={idx}
                      type="button"
                      disabled={Boolean(practiceChecked)}
                      onClick={() => {
                        setSelectedChoice(idx);
                        const ok = idx === activePractice.correctIndex;
                        setPracticeChecked({ correct: ok });
                        setPracticeResults((prev) =>
                          prev[activePractice.id] === undefined
                            ? { ...prev, [activePractice.id]: ok }
                            : prev
                        );
                        audio.play([
                          activePractice.audioUrl
                            ? { url: activePractice.audioUrl }
                            : { text: activePractice.audioText, langTag: pack.bcp47SpeechTag },
                        ]);
                      }}
                      className={`font-display flex h-14 items-center justify-center rounded-2xl px-4 text-lg font-extrabold transition ${cls}`}
                    >
                      <span lang={pack.id}>{opt}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* KIND C: BUILD SENTENCE BY TAPPING BLOCKS */}
          {activePractice.kind === 'build_sentence' &&
            (() => {
              const orderMap = shuffledIndices(activePractice.tokens.length, activePractice.id);
              const allPlaced = builtOrder.length === activePractice.tokens.length;

              return (
                <div className="flex flex-col gap-4">
                  <div className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5">
                    <p className="text-sm font-semibold text-[var(--muted)]">
                      {activePractice.translationEs}
                    </p>

                    {/* Answer tray */}
                    <div className="mt-4 flex min-h-16 flex-wrap items-center gap-2 rounded-2xl border-2 border-dashed border-[var(--border)] bg-[var(--bg)] p-3">
                      {activePractice.anchorPrefix?.map((tok, i) => (
                        <span
                          key={`anchor-${i}`}
                          lang={pack.id}
                          className="inline-flex h-10 items-center rounded-xl border-2 border-[var(--ink)] bg-[var(--warm)] px-3 text-base font-extrabold"
                        >
                          {tok}
                        </span>
                      ))}
                      {builtOrder.map((origIdx, pos) => (
                        <button
                          key={`placed-${origIdx}`}
                          type="button"
                          disabled={Boolean(practiceChecked)}
                          lang={pack.id}
                          onClick={() =>
                            setBuiltOrder((prev) => prev.filter((_, idx) => idx !== pos))
                          }
                          className="inline-flex h-10 items-center rounded-xl border-2 border-[var(--ink)] bg-[var(--surface)] px-3 text-base font-bold transition hover:bg-[var(--warm)] disabled:cursor-default"
                        >
                          {activePractice.tokens[origIdx]}
                        </button>
                      ))}
                      {builtOrder.length === 0 && (
                        <span className="text-xs text-[var(--muted)]">
                          Toca las piezas de abajo en el orden correcto…
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Available chips */}
                  <div className="flex flex-wrap gap-2">
                    {orderMap.map((origIdx) => {
                      const used = builtOrder.includes(origIdx);
                      return (
                        <button
                          key={`chip-${origIdx}`}
                          type="button"
                          disabled={used || Boolean(practiceChecked)}
                          lang={pack.id}
                          onClick={() => {
                            const token = activePractice.tokens[origIdx]!;
                            const url = pack.courseTokenAudioUrl?.(token);
                            setBuiltOrder((prev) => [...prev, origIdx]);
                            audio.play([url ? { url } : { text: token, langTag: pack.bcp47SpeechTag }]);
                          }}
                          className={`inline-flex h-11 items-center rounded-xl border-2 px-4 text-base font-bold transition ${
                            used
                              ? 'border-[var(--border)] bg-[var(--bg)] text-transparent select-none'
                              : 'border-[var(--ink)]/30 bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--ink)]'
                          }`}
                        >
                          {activePractice.tokens[origIdx]}
                        </button>
                      );
                    })}
                  </div>

                  {!practiceChecked && (
                    <div className="flex items-center gap-2">
                      {builtOrder.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setBuiltOrder([])}
                          className="inline-flex h-12 items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 text-xs font-bold"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          Reiniciar
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={!allPlaced}
                        onClick={() => {
                          const builtText = builtOrder
                            .map((i) => activePractice.tokens[i])
                            .join(' ');
                          const targetText = activePractice.tokens.join(' ');
                          const ok =
                            pack.normalizeAnswer(builtText) === pack.normalizeAnswer(targetText);
                          setPracticeChecked({ correct: ok });
                          setPracticeResults((prev) =>
                            prev[activePractice.id] === undefined
                              ? { ...prev, [activePractice.id]: ok }
                              : prev
                          );
                          audio.play([
                            activePractice.audioUrl
                              ? { url: activePractice.audioUrl }
                              : { text: activePractice.audioText, langTag: pack.bcp47SpeechTag },
                          ]);
                        }}
                        className="ml-auto h-12 rounded-full bg-[var(--ink)] px-6 text-sm font-bold text-white disabled:opacity-40"
                      >
                        Comprobar
                      </button>
                    </div>
                  )}
                </div>
              );
            })()}

          {/* Feedback & Continue bar */}
          {practiceChecked && (
            <div className="mt-auto flex flex-col gap-3 pt-4" role="status" aria-live="polite">
              <div
                className={`flex flex-col gap-2 rounded-2xl border-2 p-4 ${
                  practiceChecked.correct
                    ? 'border-[var(--strand-study)] bg-[var(--strand-study)]/15'
                    : 'border-[var(--strand-output)] bg-[var(--strand-output)]/10'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="flex items-center gap-1.5 text-sm font-extrabold">
                    {practiceChecked.correct ? (
                      <>
                        <Check className="h-4 w-4 text-[var(--strand-study)]" />
                        ¡Exacto!
                      </>
                    ) : (
                      <>
                        <AlertCircle className="h-4 w-4 text-[var(--strand-output)]" />
                        Fíjate en la forma correcta
                      </>
                    )}
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      audio.play([
                        activePractice.audioUrl
                          ? { url: activePractice.audioUrl }
                          : { text: activePractice.audioText, langTag: pack.bcp47SpeechTag },
                      ])
                    }
                    className="inline-flex h-8 items-center gap-1 rounded-full border border-[var(--ink)]/30 bg-[var(--surface)] px-3 text-xs font-bold"
                  >
                    <Volume2 className="h-3.5 w-3.5" />
                    Oír
                  </button>
                </div>

                {!practiceChecked.correct && (
                  <p lang={pack.id} className="text-base font-extrabold">
                    {activePractice.audioText}
                  </p>
                )}
                <p className="text-xs leading-relaxed text-[var(--ink)]/85">
                  {activePractice.explanationEs}
                </p>
              </div>

              <div className="flex gap-2">
                {!practiceChecked.correct && (
                  <button
                    type="button"
                    onClick={resetPracticeItemState}
                    className="flex h-13 items-center justify-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-5 text-sm font-bold"
                  >
                    <RotateCcw className="h-4 w-4" />
                    Reintentar
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    audio.stop();
                    resetPracticeItemState();
                    if (practiceIdx + 1 < unit.practiceItems.length) {
                      setPracticeIdx((i) => i + 1);
                    } else {
                      goNextStepOrFinish();
                    }
                  }}
                  className="flex h-13 flex-1 items-center justify-center gap-2 rounded-full bg-[var(--ink)] text-base font-bold text-white"
                >
                  {practiceIdx + 1 < unit.practiceItems.length
                    ? 'Siguiente ejercicio'
                    : stepIdx + 1 < steps.length
                      ? `Ir a ${steps[stepIdx + 1]!.label}`
                      : 'Completar unidad'}
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ==================================================================== */}
      {/* STEP 4: DIALOGUE IN CONTEXT                                          */}
      {/* ==================================================================== */}
      {activeStep?.id === 'dialogue' && dialogue && (
        <div className="flex flex-1 flex-col gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
              Paso {stepIdx + 1} · Diálogo en contexto
            </p>
            <h1 lang={pack.id} className="font-display mt-1 text-3xl font-extrabold tracking-tight">
              {dialogue.title}
            </h1>
            <p className="mt-1 text-sm text-[var(--muted)]">
              Ya conoces la regla y las piezas clave. Escucha primero el diálogo, toca cualquier palabra si tienes dudas y repite en voz alta.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3.5">
            <button
              type="button"
              onClick={() => {
                if (audio.isPlaying) {
                  audio.stop();
                } else {
                  audio.play(
                    dialogue.sentences.map((s) => sentenceClip(s, pack.bcp47SpeechTag, preferSlow)),
                    { onStart: (index) => markHeard(index) }
                  );
                }
              }}
              className="inline-flex h-10 items-center gap-2 rounded-full border-2 border-[var(--ink)] bg-[var(--strand-fluency)] px-4 text-xs font-bold"
            >
              {audio.isPlaying ? <Square className="h-3.5 w-3.5" /> : <Volume2 className="h-4 w-4" />}
              {audio.isPlaying ? 'Detener' : 'Escuchar todo'}
            </button>

            {!audio.isPlaying && sentenceIdx > 0 && sentenceIdx < dialogue.sentences.length && (
              <button
                type="button"
                onClick={() =>
                  audio.play(
                    dialogue.sentences.slice(sentenceIdx).map((s) => sentenceClip(s, pack.bcp47SpeechTag, preferSlow)),
                    { onStart: (index) => markHeard(sentenceIdx + index) }
                  )
                }
                className="inline-flex h-10 items-center gap-2 rounded-full border border-[var(--ink)] px-4 text-xs font-bold"
              >
                Seguir desde la frase {sentenceIdx + 1}
              </button>
            )}

            <button
              type="button"
              onClick={() => setPreferSlow((v) => !v)}
              className={`inline-flex h-10 items-center rounded-full border px-3.5 text-xs font-bold ${
                preferSlow
                  ? 'border-[var(--ink)] bg-[var(--warm)] text-[var(--ink)]'
                  : 'border-[var(--border)] bg-[var(--bg)] text-[var(--muted)]'
              }`}
            >
              {preferSlow ? 'Voz cuidada (activa)' : 'Voz normal'}
            </button>

            <button
              type="button"
              disabled={recorder.isRequesting}
              onClick={
                recorder.isRecording
                  ? recorder.stopRecording
                  : () => void recorder.startRecording()
              }
              className={`ml-auto inline-flex h-10 items-center gap-1.5 rounded-full px-3.5 text-xs font-bold ${
                recorder.isRecording
                  ? 'bg-[var(--strand-output)] text-white'
                  : 'border border-[var(--border)] bg-[var(--bg)]'
              }`}
            >
              {recorder.isRecording ? <Square className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
              {recorder.isRecording ? 'Parar' : 'Grabarme'}
            </button>
          </div>

          {recorder.error && (
            <p role="status" className="text-xs text-[var(--strand-output)]">
              {recorder.error}
            </p>
          )}

          {recorder.recordedUrl && (
            <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-[var(--border)] bg-[var(--warm)]/60 px-4 py-2.5 text-xs">
              <span className="font-bold">Tu grabación:</span>
              <audio controls src={recorder.recordedUrl} className="h-8 flex-1" />
            </div>
          )}

          <div className="flex flex-col gap-2.5">
            {dialogue.sentences.map((s) => {
              const showTrans = shownTransIds.has(s.id);
              const spaces = computeSpacing(s.text, s.tokens);
              return (
                <div
                  key={s.id}
                  className="flex items-start gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3.5"
                >
                  <button
                    type="button"
                    aria-label="Escuchar frase"
                    onClick={() =>
                      audio.play([sentenceClip(s, pack.bcp47SpeechTag, preferSlow)], { onStart: () => markHeard(s.idx) })
                    }
                    className="flex h-9 w-9 flex-none items-center justify-center rounded-full border border-[var(--ink)] bg-[var(--strand-fluency)]"
                  >
                    <Volume2 className="h-4 w-4" />
                  </button>
                  <div className="min-w-0 flex-1">
                    <p lang={pack.id} className="text-base font-semibold leading-relaxed">
                      {s.tokens.map((tok, tIdx) => {
                        const spaceBefore = spaces[tIdx] ? ' ' : '';
                        if (tok.isPunctuation) {
                          return (
                            <span key={tIdx}>
                              {spaceBefore}
                              {tok.surface}
                            </span>
                          );
                        }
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
                              onClick={() => handleDialogueTokenClick(tok, s.id)}
                              className={`inline rounded px-0 py-0.5 align-baseline transition ${
                                isSelected
                                  ? 'bg-[var(--surface)] ring-2 ring-[var(--ink)] ring-offset-1'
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
                    {s.translationEs && (
                      <div className="mt-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            setShownTransIds((prev) => {
                              const nextSet = new Set(prev);
                              if (nextSet.has(s.id)) nextSet.delete(s.id);
                              else nextSet.add(s.id);
                              return nextSet;
                            })
                          }
                          className="rounded-full bg-[var(--bg)] px-2.5 py-0.5 text-xs font-semibold text-[var(--muted)] hover:text-[var(--ink)]"
                        >
                          {showTrans ? 'Ocultar traducción' : 'Ver traducción'}
                        </button>
                        {showTrans && (
                          <p className="mt-1.5 text-xs text-[var(--muted)]">{s.translationEs}</p>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {inspectedNode && (
            <NodeInspectorSheet
              node={inspectedNode}
              mweNodes={inspectedMwes}
              contentId={dialogue.id}
              sentenceId={inspectedSentenceId}
              onClose={() => setInspectedNode(null)}
              onSelectNode={(n) => {
                if (!n.id.startsWith(NON_LEXICAL_PREFIX)) {
                  setLookedUpIds((prev) => new Set([...prev, n.id]));
                }
                setInspectedNode(n);
                setTutorContext(
                  (previous) =>
                    previous && {
                      ...previous,
                      focus: n.kind === 'mwe' ? n.display.replace(/[…?!.]+$/u, '') : previous.focus,
                      focusNodeId: n.id,
                    }
                );
              }}
              tutor={tutorContext}
            />
          )}

          <div className="mt-auto flex flex-wrap gap-2.5 pt-3">
            <Link
              to="/reader/$contentId"
              params={{ contentId: dialogue.id }}
              className="flex h-13 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)] px-5 text-sm font-bold"
            >
              Abrir en Lector
            </Link>
            <button
              type="button"
              onClick={goNextStepOrFinish}
              className="flex h-13 flex-1 items-center justify-center gap-2 rounded-full bg-[var(--ink)] text-sm font-bold text-white"
            >
              Siguiente: {steps[stepIdx + 1]?.label ?? 'Completar unidad'}
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* STEP 5: SCAFFOLDED PRODUCTION                                        */}
      {/* ==================================================================== */}
      {activeStep?.id === 'production' && unit.production && (
        <div className="flex flex-1 flex-col gap-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
              Último paso · Tu turno (con apoyo)
            </p>
            <button
              type="button"
              onClick={() => goToStep(0)}
              className="text-xs font-bold text-[var(--muted)] underline hover:text-[var(--ink)]"
            >
              Repasar teoría
            </button>
          </div>

          <h1 className="font-display text-2xl font-extrabold tracking-tight">
            {unit.production.promptEs}
          </h1>

          <WritingPractice
            large
            contentId={dialogue?.id}
            prompt={unit.production.promptEs}
            placeholder={unit.production.placeholderEs}
            starterFrames={unit.production.starterFrames}
            wordBank={unit.production.wordBank}
            onSubmitted={() => setProdSubmitted(true)}
            key={restoredDraft ?? ''}
            initialText={restoredDraft}
            onDraftChange={(text) => {
              draftRef.current = text;
            }}
          />
          {otherDraft && (
            <div className="rounded-2xl border border-dashed border-[var(--ink)] bg-[var(--bg)] p-3 text-xs">
              <p className="font-bold">Otro dispositivo guardó un borrador distinto:</p>
              <p lang={pack.id} className="mt-1 whitespace-pre-line">{otherDraft.text}</p>
              <button
                type="button"
                onClick={() => {
                  const current = draftRef.current;
                  setRestoredDraft(otherDraft.text);
                  draftRef.current = otherDraft.text;
                  setOtherDraft(current.trim() ? { ...otherDraft, text: current } : undefined);
                }}
                className="mt-2 inline-flex min-h-11 items-center rounded-full border border-[var(--ink)] px-4 font-bold"
              >
                Usar este borrador
              </button>
            </div>
          )}

          <div className="mt-auto flex flex-col gap-2 pt-4">
            {pendingSteps.length > 0 && (
              <p className="text-xs text-[var(--muted)]">
                Sin hacer: {pendingSteps.join(' y ')}.{' '}
                {lastStepWork.worked ? 'Solo contará lo que has hecho.' : 'Quedará como omitida, no como completada.'}
              </p>
            )}
            <button
              type="button"
              disabled={saving}
              onClick={() => void finishUnit('completed')}
              className="flex h-14 w-full items-center justify-center gap-2 rounded-full bg-[var(--ink)] text-base font-bold text-white disabled:opacity-50"
            >
              <Check className="h-4 w-4" />
              {saving
                ? 'Guardando…'
                : !lastStepWork.worked
                  ? alreadyDone
                    ? 'Volver al curso'
                    : 'Omitir unidad'
                  : prodSubmitted
                    ? 'Completar unidad'
                    : 'Completar unidad sin escribir'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
