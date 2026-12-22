import { Link, useParams } from '@tanstack/react-router';
import {
  ArrowLeft,
  Bookmark,
  Check,
  Eye,
  EyeOff,
  Languages,
  Mic,
  Play,
  Plus,
  RotateCcw,
  Sparkles,
  Square,
  Timer,
  Volume2,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  computeContentCoverage,
  isLearnerDefinedNodeId,
  learnerDefinedNodeId,
  makeCardKey,
  type ComprehensionStage,
  type ContentToken,
  type KnowledgeNode,
  type NodeId,
} from '@lenguage/core';
import { useMediaUrl } from '../audio/media.ts';
import { contentSentenceClip, stopPlayback } from '../audio/playback.ts';
import { useAudioPlayback, useVoiceRecorder } from '../audio/speechEngine.ts';
import { NON_LEXICAL_PREFIX, NodeInspectorSheet } from '../components/NodeInspectorSheet.tsx';
import { PlaybackSpeedControl } from '../components/PlaybackSpeedControl.tsx';
import { ChoiceChips } from '../components/ChoiceChips.tsx';
import { TakesPanel } from '../components/TakesPanel.tsx';
import { TimingEditor } from '../components/TimingEditor.tsx';
import type { TutorContext } from '../components/TutorPanel.tsx';
import { WritingPractice } from '../components/WritingPractice.tsx';
import { learnerNode, useLearner } from '../state/LearnerProvider.tsx';
import { shuffledOrder } from '../state/quiz.ts';

const ATTACHED_CLOSING_PUNCT = /^[.,!?:;…)\]}»”"']+$/u;
const ATTACHED_OPENING_PUNCT = /^[(\[{«“"¿¡]+$/u;

/** Whether each token was preceded by whitespace in the original sentence. */
const spacingCache = new WeakMap<readonly ContentToken[], boolean[]>();
function spacing(text: string, tokens: readonly ContentToken[]): boolean[] {
  const cached = spacingCache.get(tokens);
  if (cached) return cached;
  let cursor = 0;
  const result = tokens.map((token, index) => {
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
    // Never insert visual space right before closing punctuation (.,!?:;… etc.).
    if (token.isPunctuation && ATTACHED_CLOSING_PUNCT.test(token.surface)) {
      return false;
    }
    return spaced;
  });
  spacingCache.set(tokens, result);
  return result;
}

export function ReaderPage() {
  const { contentId } = useParams({ from: '/reader/$contentId' });
  return <ReaderContent key={contentId} contentId={contentId} />;
}

function readSavedPosition(contentId: string, maxIdx: number): number {
  if (typeof window === 'undefined' || maxIdx <= 0) return 0;
  try {
    const raw = window.localStorage.getItem(`klang.readerPosition.${contentId}`);
    const parsed = raw ? Number.parseInt(raw, 10) : 0;
    return Number.isFinite(parsed) && parsed >= 0 && parsed < maxIdx ? parsed : 0;
  } catch {
    return 0;
  }
}

function ReaderContent({ contentId }: { contentId: string }) {
  const {
    pack,
    allContents,
    nodeMap,
    projection,
    preferences,
    remainingNewToday,
    appendEvent,
    enrollNodes,
    completeContentWithImplicitExposures,
    updateImportedContent,
    translateContentSentences,
  } = useLearner();

  const content = useMemo(
    () => allContents.find((c) => c.id === contentId),
    [allContents, contentId]
  );

  const [activeIdx, setActiveIdx] = useState(() =>
    readSavedPosition(contentId, content?.sentences.length ?? 0)
  );
  const [pauseSeconds, setPauseSeconds] = useState<0 | 1 | 2 | 4>(0);
  const [listenPasses, setListenPasses] = useState(0);
  const [gistAnswers, setGistAnswers] = useState<Record<string, number>>({});
  const gistOrders = useMemo(
    () => new Map((content?.gistQuestions ?? []).map((q) => [q.id, shuffledOrder(q.options.length)])),
    [content?.id] // eslint-disable-line react-hooks/exhaustive-deps
  );
  const [gistReported, setGistReported] = useState<number | null>(null);
  const [activeCollection, setActiveCollection] = useState('Favoritas');
  const [issueKind, setIssueKind] = useState<'audio_mismatch' | 'translation' | 'other'>('audio_mismatch');
  const [issueNote, setIssueNote] = useState('');
  const [issueSaved, setIssueSaved] = useState(false);
  const [interruptedIdx, setInterruptedIdx] = useState<number | null>(null);
  const activeIdxRef = useRef(activeIdx);
  activeIdxRef.current = activeIdx;
  const [preferSlowRecording, setPreferSlowRecording] = useState(false);
  const [hideText, setHideText] = useState(false);
  const [revealedSentenceIds, setRevealedSentenceIds] = useState<Set<string>>(new Set());
  const [shadowingMode, setShadowingMode] = useState(false);
  const [showTranslationIds, setShowTranslationIds] = useState<Set<string>>(new Set());

  const [inspectedNode, setInspectedNode] = useState<KnowledgeNode | null>(null);
  const [inspectedMwes, setInspectedMwes] = useState<KnowledgeNode[]>([]);
  const [inspectedSentenceId, setInspectedSentenceId] = useState<string | undefined>();
  const [tutorContext, setTutorContext] = useState<TutorContext | undefined>();
  const [lookedUpIds, setLookedUpIds] = useState<Set<NodeId>>(new Set());

  const [completedBanner, setCompletedBanner] = useState<string | null>(null);
  const [completing, setCompleting] = useState(false);
  const [completedInVisit, setCompletedInVisit] = useState(false);
  const [editingTimings, setEditingTimings] = useState(false);

  // Seed enrollment notice (QA-07)
  const [enrollingSeeds, setEnrollingSeeds] = useState(false);
  const [seedCapNotice, setSeedCapNotice] = useState<string | null>(null);
  const [deferredSeedIds, setDeferredSeedIds] = useState<NodeId[]>([]);

  // Translation state for imported texts (QA-44)
  const [translatingAll, setTranslatingAll] = useState(false);
  const [translatingSentenceId, setTranslatingSentenceId] = useState<string | null>(null);
  const [translationSlow, setTranslationSlow] = useState(false);
  const [translationError, setTranslationError] = useState<string | null>(null);
  const [translationNotice, setTranslationNotice] = useState<string | null>(null);

  const startedAtRef = useRef(Date.now());
  const completingRef = useRef(false);
  const enrollingSeedsRef = useRef(false);
  const translatingRef = useRef(false);
  const recordedAudio = useRef<HTMLAudioElement>(null);
  const recorder = useVoiceRecorder();
  const audio = useAudioPlayback();
  const recording = useMediaUrl(content?.audioMediaId);

  useEffect(() => {
    if (!content || typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(`klang.readerPosition.${content.id}`, String(activeIdx));
    } catch {
      // ignore storage quota / private mode failures
    }
  }, [content, activeIdx]);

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

  const isImported =
    content.sourceType === 'imported_article' || content.sourceType === 'imported_podcast';
  const untranslatedCount = content.sentences.filter(
    (s) => s.text.trim().length > 0 && !s.translationEs.trim()
  ).length;

  const coverage = computeContentCoverage(content, projection, pack.edges);
  const seedNodes = (content.seedNodeIds ?? [])
    .map((id) => nodeMap.get(id))
    .filter((n): n is KnowledgeNode => Boolean(n));
  const unenrolledSeedIds = seedNodes
    .filter((n) => !projection.cards.has(makeCardKey(n.id, 'listening_meaning')))
    .map((n) => n.id);

  const hasRecording = Boolean(content.audioMediaId);
  const usesDeviceVoice =
    content.sentences.some((s) => !s.audioUrl && !s.slowAudioUrl) && !(hasRecording && recording.url);
  const hasAlternativeRecording = content.sentences.some((s) => s.audioUrl && s.slowAudioUrl);
  const micBusy = recorder.isRecording || recorder.isRequesting;

  const playSentence = (idx: number, chainNext = false, loop = false) => {
    if (micBusy) return;
    const sentences = content.sentences.slice(idx, chainNext ? undefined : idx + 1);
    if (!sentences.length) return;
    recordedAudio.current?.pause();
    if (idx !== activeIdx) recorder.clearRecording();
    setActiveIdx(idx);
    setInterruptedIdx(null);
    audio.play(
      sentences.map((s) => contentSentenceClip(s, pack.bcp47SpeechTag, recording.url, preferSlowRecording)),
      {
        loop,
        pauseBetweenMs: chainNext && !loop ? pauseSeconds * 1000 : 0,
        onStart: (offset) => setActiveIdx(idx + offset),
        onInterrupted: () => setInterruptedIdx(activeIdxRef.current),
        onEnd: chainNext ? () => setListenPasses((n) => n + 1) : undefined,
      }
    );
  };

  const togglePlayAll = () => {
    if (audio.isPlaying) {
      audio.stop();
    } else {
      playSentence(activeIdx, !shadowingMode, shadowingMode);
    }
  };

  const recordLookedUp = (ids: readonly (NodeId | undefined)[]) => {
    const valid = ids.filter((id): id is NodeId => Boolean(id) && !id!.startsWith(NON_LEXICAL_PREFIX));
    if (valid.length === 0) return;
    setLookedUpIds((prev) => {
      const next = new Set(prev);
      for (const id of valid) next.add(id);
      return next;
    });
  };

  const handleTokenClick = async (token: ContentToken, sentenceId: string) => {
    const sentence = content.sentences.find((entry) => entry.id === sentenceId);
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
      // Still track any MWEs associated with this token
      recordLookedUp(token.mweIds ?? []);
    } else {
      const nodeId = token.nodeId ?? learnerDefinedNodeId(pack.id, token.surface);
      const existingNode = nodeMap.get(nodeId);
      const node =
        existingNode ??
        {
          ...learnerNode(pack, nodeId, token.surface.toLowerCase(), sentence?.text),
          partOfSpeech:
            content.sourceType === 'seed_dialogue'
              ? 'fuera del glosario inicial'
              : 'palabra de un texto importado',
        };
      setInspectedNode(node);

      // QA-06: Track the inspected word AND its expressions immediately as looked-up.
      recordLookedUp([node.id, ...(token.mweIds ?? [])]);

      // Log pure consultation (addedToSrs = false -> NEVER auto-penalizes!)
      void appendEvent({
        kind: 'node_lookup',
        payload: { nodeId: node.id, contentId: content.id, sentenceId, addedToSrs: false },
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

  const handleComplete = async () => {
    if (completingRef.current || completedInVisit) return;
    completingRef.current = true;
    setCompleting(true);
    try {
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

      setCompletedInVisit(true);
      setCompletedBanner(
        `Registrado en «${mode === 'input' ? 'Comprender' : 'Fluidez'}» · ${implicitCount} palabras reforzadas en tu memoria.`
      );
    } finally {
      completingRef.current = false;
      setCompleting(false);
    }
  };

  const handleEnrollSeeds = async (ids: NodeId[], respectDailyCap: boolean) => {
    if (enrollingSeedsRef.current || ids.length === 0) return;
    enrollingSeedsRef.current = true;
    setEnrollingSeeds(true);
    setSeedCapNotice(null);
    try {
      const res = await enrollNodes(ids, 'listening_meaning', 'seed', { respectDailyCap });
      if (res.deferred.length > 0) {
        setDeferredSeedIds(res.deferred);
        if (res.enrolled.length > 0) {
          setSeedCapNotice(
            `Se añadieron ${res.enrolled.length} palabras al repaso; ${res.deferred.length} quedan para mañana por tu límite diario (${preferences.maxNewPerDay}/día).`
          );
        } else {
          setSeedCapNotice(
            `Has alcanzado tu límite de ${preferences.maxNewPerDay} palabras nuevas hoy.`
          );
        }
      } else {
        setDeferredSeedIds([]);
      }
    } finally {
      enrollingSeedsRef.current = false;
      setEnrollingSeeds(false);
    }
  };

  const handleTranslate = async (sentenceIds?: string[]) => {
    if (translatingRef.current) return;
    translatingRef.current = true;
    setTranslationError(null);
    setTranslationNotice(null);
    setTranslationSlow(false);
    if (sentenceIds && sentenceIds.length === 1) {
      setTranslatingSentenceId(sentenceIds[0]!);
    } else {
      setTranslatingAll(true);
    }

    try {
      const res = await translateContentSentences(content.id, sentenceIds, {
        onSlow: () => setTranslationSlow(true),
      });
      if (sentenceIds && sentenceIds.length > 0) {
        setShowTranslationIds((prev) => {
          const next = new Set(prev);
          for (const id of sentenceIds) next.add(id);
          return next;
        });
      } else if (res.translatedCount > 0) {
        setTranslationNotice(
          res.translatedCount === 1
            ? '1 frase traducida y guardada en este dispositivo.'
            : `${res.translatedCount} frases traducidas y guardadas en este dispositivo.`
        );
      }
    } catch (error) {
      setTranslationError(
        error instanceof Error
          ? error.message
          : 'No se pudieron traducir las frases. Comprueba la conexión o la configuración del servidor.'
      );
    } finally {
      translatingRef.current = false;
      setTranslatingAll(false);
      setTranslatingSentenceId(null);
      setTranslationSlow(false);
    }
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

        <div className="flex flex-wrap items-center gap-2">
          {isImported && untranslatedCount > 0 && (
            <button
              type="button"
              disabled={translatingAll || Boolean(translatingSentenceId)}
              onClick={() => void handleTranslate()}
              className="inline-flex h-10 items-center gap-1.5 rounded-full border border-[var(--ink)] bg-[var(--warm)] px-3.5 text-xs font-bold text-[var(--ink)] transition disabled:opacity-50"
            >
              {translatingAll ? (
                <Sparkles className="h-4 w-4 animate-pulse" />
              ) : (
                <Languages className="h-4 w-4" />
              )}
              {translatingAll
                ? translationSlow
                  ? 'Tardando…'
                  : 'Traduciendo…'
                : 'Traducir frases'}
            </button>
          )}

          <button
            type="button"
            aria-pressed={hideText}
            onClick={() => {
              setRevealedSentenceIds(new Set());
              setHideText((v) => !v);
            }}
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

      {(translationError || translationNotice || (translationSlow && (translatingAll || translatingSentenceId))) && (
        <div className="flex flex-col gap-1">
          {translationSlow && (translatingAll || translatingSentenceId) && (
            <p role="status" className="text-xs text-[var(--muted)]">
              La traducción está tardando más de lo normal…
            </p>
          )}
          {translationNotice && (
            <p role="status" className="rounded-2xl bg-[var(--warm)] px-4 py-2 text-xs font-semibold text-[var(--ink)]">
              {translationNotice}
            </p>
          )}
          {translationError && (
            <p role="alert" className="rounded-2xl border border-[var(--strand-output)]/40 bg-[var(--strand-output)]/10 px-4 py-2 text-xs font-semibold text-[var(--ink)]">
              {translationError}
            </p>
          )}
        </div>
      )}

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

        <ChoiceChips
          legend="Colección"
          variant="segmented"
          value={activeCollection}
          options={[
            { value: 'Favoritas', label: 'Favoritas' },
            { value: 'Calle', label: 'Calle' },
            { value: 'Examen', label: 'Examen' },
          ]}
          onChange={setActiveCollection}
        />

        {!shadowingMode && content.sentences.length > 1 && (
          <ChoiceChips
            legend="Pausa entre frases"
            variant="segmented"
            value={String(pauseSeconds)}
            disabled={micBusy}
            options={[
              { value: '0', label: '0 s' },
              { value: '1', label: '1 s' },
              { value: '2', label: '2 s' },
              { value: '4', label: '4 s' },
            ]}
            onChange={(value) => {
              const next = Number(value) as 0 | 1 | 2 | 4;
              setPauseSeconds(next);
            }}
          />
        )}

        {hasAlternativeRecording && (
          <ChoiceChips
            legend="Versión de audio"
            variant="segmented"
            value={preferSlowRecording ? 'careful' : 'normal'}
            disabled={micBusy}
            options={[
              { value: 'normal', label: 'Ritmo normal' },
              { value: 'careful', label: 'Ritmo cuidado' },
            ]}
            onChange={(choice) => {
              audio.stop();
              setPreferSlowRecording(choice === 'careful');
            }}
          />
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
      {interruptedIdx !== null && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--ink)]/30 bg-[var(--warm)] px-4 py-2.5 text-xs"
        >
          <span className="font-semibold text-[var(--ink)]">
            Audio pausado al salir de la pestaña o cambiar la salida de audio.
          </span>
          <button
            type="button"
            onClick={() => playSentence(interruptedIdx, !shadowingMode, shadowingMode)}
            className="inline-flex min-h-11 items-center rounded-full bg-[var(--ink)] px-4 font-bold text-white"
          >
            Seguir desde la frase {interruptedIdx + 1}
          </button>
        </div>
      )}
      {audio.error && <p role="status" className="text-xs text-[var(--strand-output)]">{audio.error}</p>}
      {recorder.error && <p className="text-xs font-semibold text-[var(--strand-output)]">{recorder.error}</p>}

      {shadowingMode && content.sentences[activeIdx] && (
        <TakesPanel
          contentId={content.id}
          sentenceId={content.sentences[activeIdx]!.id}
          sentenceText={content.sentences[activeIdx]!.text}
          recordedBlob={recorder.recordedBlob}
        />
      )}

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
                Conviene añadir estas palabras al repaso antes o después de escuchar el diálogo.
                {' '}
                {remainingNewToday > 0
                  ? `Quedan ${remainingNewToday} nuevas en tu cuota de hoy.`
                  : `Límite diario (${preferences.maxNewPerDay}) alcanzado hoy.`}
              </p>
            </div>
            <button
              type="button"
              disabled={enrollingSeeds}
              onClick={() => void handleEnrollSeeds(unenrolledSeedIds, true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[var(--ink)] px-3.5 text-xs font-bold text-white disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" />
              Añadir {unenrolledSeedIds.length} al repaso
            </button>
          </div>
          {seedCapNotice && (
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--surface)] px-3 py-2 text-xs">
              <span>{seedCapNotice}</span>
              {deferredSeedIds.length > 0 && (
                <button
                  type="button"
                  disabled={enrollingSeeds}
                  onClick={() => void handleEnrollSeeds(deferredSeedIds, false)}
                  className="rounded-full border border-[var(--ink)] px-2.5 py-1 font-bold disabled:opacity-50"
                >
                  Añadir igualmente
                </button>
              )}
            </div>
          )}
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {seedNodes.map((n) => (
              <button
                key={n.id}
                type="button"
                onClick={() => {
                  recordLookedUp([n.id]);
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
            const isSentenceHidden = hideText && !revealedSentenceIds.has(sentence.id);
            const spaces = spacing(sentence.text, sentence.tokens);
            const isTranslatingThis = translatingSentenceId === sentence.id;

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
                    {isSentenceHidden ? (
                      <button
                        type="button"
                        onClick={() =>
                          setRevealedSentenceIds((prev) => new Set([...prev, sentence.id]))
                        }
                        className="rounded-xl border border-dashed border-[var(--ink)]/30 px-3 py-2 text-left text-xs font-semibold text-[var(--muted)] hover:border-[var(--ink)]"
                      >
                        Frase oculta (escucha primero · toca para ver solo esta frase)
                      </button>
                    ) : (
                      <p lang={pack.id} className="text-lg leading-relaxed font-medium">
                        {sentence.tokens.map((tok, tIdx) => {
                          const spaceBefore = spaces[tIdx] ? ' ' : '';
                          if (tok.isPunctuation) {
                            return <span key={tIdx}>{spaceBefore}{tok.surface}</span>;
                          }
                          const isNewWord = Boolean(
                            tok.nodeId &&
                              isLearnerDefinedNodeId(tok.nodeId) &&
                              (projection.nodes.get(tok.nodeId)?.status ?? 'unseen') === 'unseen'
                          );
                          const hasMwe = (tok.mweIds?.length ?? 0) > 0;
                          const isEssential = Boolean(
                            tok.nodeId && sentence.essentialNodeIds?.includes(tok.nodeId)
                          );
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
                                className={`inline rounded px-0 py-0.5 align-baseline transition ${
                                  isSelected
                                    ? 'bg-[var(--surface)] ring-2 ring-[var(--ink)] ring-offset-1'
                                    : hasMwe
                                      ? 'underline decoration-[var(--strand-study)] decoration-2 underline-offset-4 hover:bg-[var(--warm)]'
                                      : isEssential
                                        ? 'rounded bg-[var(--warm)]/80 px-1 font-bold hover:bg-[var(--warm)]'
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

                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      {hideText && !isSentenceHidden && (
                        <button
                          type="button"
                          onClick={() =>
                            setRevealedSentenceIds((prev) => {
                              const next = new Set(prev);
                              next.delete(sentence.id);
                              return next;
                            })
                          }
                          className="rounded-full bg-[var(--bg)] px-3 py-1 text-xs font-semibold text-[var(--muted)] hover:text-[var(--ink)]"
                        >
                          Ocultar frase
                        </button>
                      )}

                      {sentence.translationEs ? (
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
                      ) : (
                        isImported &&
                        sentence.text.trim() && (
                          <button
                            type="button"
                            disabled={translatingAll || Boolean(translatingSentenceId)}
                            onClick={() => void handleTranslate([sentence.id])}
                            className="inline-flex items-center gap-1 rounded-full bg-[var(--bg)] px-3 py-1 text-xs font-semibold text-[var(--muted)] hover:text-[var(--ink)] disabled:opacity-50"
                          >
                            <Languages className="h-3.5 w-3.5" />
                            {isTranslatingThis ? 'Traduciendo…' : 'Traducir'}
                          </button>
                        )
                      )}

                      {(() => {
                        const savedInCollection = (projection.collections.get(activeCollection) ?? []).some(
                          (entry) => entry.contentId === content.id && entry.sentenceId === sentence.id
                        );
                        return (
                          <button
                            type="button"
                            aria-pressed={savedInCollection}
                            onClick={() =>
                              void appendEvent({
                                kind: 'sentence_saved',
                                payload: {
                                  collection: activeCollection,
                                  contentId: content.id,
                                  sentenceId: sentence.id,
                                  saved: !savedInCollection,
                                },
                              })
                            }
                            className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold transition ${
                              savedInCollection
                                ? 'bg-[var(--ink)] text-white'
                                : 'bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--ink)]'
                            }`}
                          >
                            <Bookmark className="h-3.5 w-3.5" />
                            {savedInCollection ? `En ${activeCollection}` : `Guardar (${activeCollection})`}
                          </button>
                        );
                      })()}
                    </div>

                    {showTrans && sentence.translationEs && (
                      <p className="mt-2 text-sm text-[var(--muted)]">{sentence.translationEs}</p>
                    )}

                    {!isSentenceHidden && sentence.reductionNoteEs && (
                      <details className="mt-2 rounded-xl bg-[var(--warm)]/70 px-3 py-1.5 text-xs">
                        <summary className="cursor-pointer font-bold text-[var(--ink)]">
                          Cómo suena al hablar seguido
                        </summary>
                        <p className="mt-1 leading-relaxed text-[var(--ink)]/90">{sentence.reductionNoteEs}</p>
                      </details>
                    )}
                  </div>
                </div>
              </div>
            );
          })}

          {/* Whole-message comprehension check & unaided gist self-report (9.2) */}
          {(content.gistQuestions && content.gistQuestions.length > 0) && (
            <section className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5">
              <h2 className="font-display text-lg font-extrabold">Comprueba el mensaje</h2>
              <p className="mt-1 text-xs text-[var(--muted)]">
                Intenta responder tras escuchar {hideText ? 'sin ver el texto' : 'el diálogo completo'}.
              </p>
              <div className="mt-3 flex flex-col gap-4">
                {content.gistQuestions.map((q) => {
                  const chosen = gistAnswers[q.id];
                  const stage: ComprehensionStage = hideText
                    ? listenPasses >= 2
                      ? 'second_listen'
                      : 'audio_only'
                    : 'with_text';
                  return (
                    <div key={q.id} className="flex flex-col gap-2">
                      <p className="text-sm font-bold">{q.promptEs}</p>
                      <div className="flex flex-col gap-1.5">
                        {gistOrders.get(q.id)!.map((optIdx) => {
                          const opt = q.options[optIdx]!;
                          const selected = chosen === optIdx;
                          const isRight = optIdx === q.correctIndex;
                          let style = 'border-[var(--border)] bg-[var(--bg)] text-[var(--ink)]';
                          if (chosen !== undefined) {
                            if (isRight) style = 'border-[var(--strand-input)] bg-[var(--strand-input)]/15 text-[var(--ink)]';
                            else if (selected) style = 'border-[var(--strand-output)] bg-[var(--strand-output)]/15 text-[var(--ink)]';
                          }
                          return (
                            <button
                              key={optIdx}
                              type="button"
                              disabled={chosen !== undefined}
                              onClick={() => {
                                setGistAnswers((prev) => ({ ...prev, [q.id]: optIdx }));
                                void appendEvent({
                                  kind: 'comprehension_check',
                                  payload: {
                                    contentId: content.id,
                                    questionId: q.id,
                                    correct: optIdx === q.correctIndex,
                                    stage,
                                  },
                                });
                              }}
                              className={`min-h-11 rounded-2xl border-2 px-3.5 py-2 text-left text-xs font-semibold transition ${style}`}
                            >
                              {opt}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="mt-4 border-t border-[var(--border)] pt-3">
                <p className="text-xs font-bold">¿Cuánto entendiste sin mirar el texto?</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {[
                    { pct: 25, label: 'Poco (~25 %)', understood: false },
                    { pct: 50, label: 'La idea (~50 %)', understood: false },
                    { pct: 75, label: 'Casi todo (~75 %)', understood: true },
                    { pct: 95, label: 'Todo (~95 %)', understood: true },
                  ].map((choice) => (
                    <button
                      key={choice.pct}
                      type="button"
                      onClick={() => {
                        setGistReported(choice.pct);
                        void appendEvent({
                          kind: 'gist_self_report',
                          payload: {
                            contentId: content.id,
                            understood: choice.understood,
                            unaidedPct: choice.pct,
                          },
                        });
                      }}
                      className={`inline-flex min-h-11 items-center rounded-full border px-3.5 text-xs font-bold transition ${
                        gistReported === choice.pct
                          ? 'border-[var(--ink)] bg-[var(--ink)] text-white'
                          : 'border-[var(--border)] bg-[var(--bg)] text-[var(--ink)]'
                      }`}
                    >
                      {choice.label}
                    </button>
                  ))}
                </div>
                {gistReported !== null && (
                  <p role="status" className="mt-1.5 text-xs text-[var(--muted)]">
                    Guardado ({gistReported} % sin texto).
                  </p>
                )}
              </div>
            </section>
          )}

          {/* Complete & Credit Implicit Exposures */}
          <div className="flex flex-col gap-2 pt-2">
            <button
              type="button"
              disabled={completing || completedInVisit}
              onClick={() => void handleComplete()}
              className="flex h-13 items-center justify-center gap-2 rounded-full bg-[var(--ink)] text-sm font-bold text-white transition hover:opacity-90 disabled:opacity-50"
            >
              <Check className="h-4 w-4" />
              {completing
                ? 'Guardando…'
                : completedInVisit
                  ? 'Completada en esta visita'
                  : shadowingMode
                    ? 'Terminar práctica de shadowing'
                    : 'Marcar como completada'}
            </button>
            {completedBanner && (
              <p role="status" className="rounded-2xl bg-[var(--warm)] px-4 py-2.5 text-xs font-semibold text-[var(--ink)]">
                {completedBanner}
              </p>
            )}
            {content.seriesId && content.episodeNumber && (() => {
              const nextEpisode = allContents.find(
                (c) => c.seriesId === content.seriesId && c.episodeNumber === content.episodeNumber! + 1
              );
              if (!nextEpisode) return null;
              return (
                <Link
                  to="/reader/$contentId"
                  params={{ contentId: nextEpisode.id }}
                  className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full border-2 border-[var(--ink)] bg-[var(--warm)] px-5 text-sm font-bold text-[var(--ink)]"
                >
                  Siguiente episodio: {nextEpisode.title} →
                </Link>
              );
            })()}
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

          {/* Editorial content issue report (15.2) */}
          <details className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-4 text-xs">
            <summary className="cursor-pointer font-bold text-[var(--muted)] hover:text-[var(--ink)]">
              Avisar de un error en el audio o la traducción
            </summary>
            <form
              className="mt-3 flex flex-col gap-2.5"
              onSubmit={async (e) => {
                e.preventDefault();
                await appendEvent({
                  kind: 'content_issue_reported',
                  payload: {
                    contentId: content.id,
                    sentenceId: content.sentences[activeIdx]?.id,
                    kind: issueKind,
                    ...(issueNote.trim() ? { note: issueNote.trim() } : {}),
                  },
                });
                setIssueNote('');
                setIssueSaved(true);
              }}
            >
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Tipo de aviso">
                {([
                  { id: 'audio_mismatch', label: 'Audio distinto al texto' },
                  { id: 'translation', label: 'Traducción rara' },
                  { id: 'other', label: 'Otro error' },
                ] as const).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={issueKind === opt.id}
                    onClick={() => {
                      setIssueKind(opt.id);
                      setIssueSaved(false);
                    }}
                    className={`min-h-11 rounded-full border px-3 font-bold ${
                      issueKind === opt.id
                        ? 'border-[var(--ink)] bg-[var(--ink)] text-white'
                        : 'border-[var(--border)] bg-[var(--bg)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <input
                type="text"
                maxLength={600}
                value={issueNote}
                onChange={(e) => {
                  setIssueNote(e.target.value);
                  setIssueSaved(false);
                }}
                placeholder="Detalle opcional (se asocia a la frase activa)…"
                className="h-11 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-sm"
              />
              <div className="flex items-center gap-3">
                <button
                  type="submit"
                  className="inline-flex min-h-11 items-center rounded-full bg-[var(--ink)] px-4 font-bold text-white"
                >
                  Guardar aviso
                </button>
                {issueSaved && <span role="status" className="font-semibold text-[var(--ink)]">Aviso guardado.</span>}
              </div>
            </form>
          </details>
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
                recordLookedUp([n.id]);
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
              onAddedToSrs={(nodeId) => recordLookedUp([nodeId])}
              tutor={tutorContext}
            />
          ) : (
            <div className="hidden rounded-3xl border border-dashed border-[var(--border)] bg-[var(--surface)] p-5 text-xs text-[var(--muted)] md:block">
              <p className="font-display text-base font-extrabold text-[var(--ink)]">
                Ficha de palabras y pronunciación
              </p>
              <p className="mt-1 leading-relaxed">
                Toca cualquier palabra o expresión subrayada en verde para ver su pronunciación (IPA), pistas de sonido, descomposición de compuestos y notas gramaticales.
              </p>
              <p className="mt-2 font-semibold text-[var(--ink)]">
                Consultar una palabra nunca penaliza tu repaso.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
