import { Link } from '@tanstack/react-router';
import { AudioWaveform, BookOpen, Volume2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useAudioPlayback } from '../audio/speechEngine.ts';
import { PlaybackSpeedControl } from '../components/PlaybackSpeedControl.tsx';
import { useLearner } from '../state/LearnerProvider.tsx';
import { courseVocabulary, shuffledVocabulary, studiedVocabulary, type VocabularyWord } from '../state/vocabulary.ts';

const primary = 'inline-flex min-h-12 items-center justify-center rounded-full bg-[var(--ink)] px-5 font-bold text-white disabled:opacity-45';
const secondary = 'inline-flex min-h-12 items-center justify-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 font-bold';
const panel = 'flex flex-col gap-3 rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5';
const ROUND_SIZE = 8;

function FreePractice({ words, onExit }: { words: VocabularyWord[]; onExit: () => void }) {
  const { pack } = useLearner();
  const audio = useAudioPlayback();
  const [deck, setDeck] = useState(() => shuffledVocabulary(words));
  const [start, setStart] = useState(0);
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [correct, setCorrect] = useState(0);
  const end = Math.min(start + ROUND_SIZE, deck.length);
  const word = deck[index];
  const advance = (remembered: boolean) => {
    audio.stop();
    if (remembered) setCorrect(correct + 1);
    setRevealed(false);
    setIndex(index + 1);
  };
  if (index >= end || !word) {
    return (
      <section className={panel}>
        <h1 className="font-display text-3xl font-extrabold">Ronda completada</h1>
        <p>Has recordado {correct} de {end - start} palabras y expresiones.</p>
        <button type="button" className={primary} onClick={() => {
          if (end === deck.length) {
            setDeck(shuffledVocabulary(words));
            setIndex(0);
            setStart(0);
          } else {
            setStart(end);
          }
          setCorrect(0);
        }}>Seguir practicando</button>
        <button type="button" className={secondary} onClick={onExit}>Volver a Repaso</button>
      </section>
    );
  }
  return (
    <section className={panel}>
      <div className="flex items-center justify-between">
        <h1 className="font-display text-2xl font-extrabold">Práctica libre</h1>
        <button type="button" className="text-sm font-bold underline" onClick={onExit}>Salir</button>
      </div>
      <p className="text-sm text-[var(--muted)]">Palabra {index - start + 1} de {end - start}</p>
      <PlaybackSpeedControl />
      <div className="flex items-center gap-3 py-4">
        <button type="button" aria-label={`Escuchar ${word.display}`} className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-[var(--strand-fluency)]"
          onClick={() => audio.play([word.audioUrl ? { url: word.audioUrl } : { text: word.display, langTag: pack.bcp47SpeechTag }])}>
          <Volume2 className="h-5 w-5" />
        </button>
        <strong className="text-2xl" lang={pack.id}>{word.display}</strong>
      </div>
      {audio.error && <p role="status">{audio.error}</p>}
      {revealed ? <>
        <p className="text-xl">{word.glossEs}</p>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" className={secondary} onClick={() => advance(false)}>Me costó</button>
          <button type="button" className={primary} onClick={() => advance(true)}>La recordé</button>
        </div>
      </> : <button type="button" className={primary} onClick={() => setRevealed(true)}>Mostrar significado</button>}
    </section>
  );
}

export function ReviewPage() {
  const { pack, nodeMap, events, historyLoaded, rescuePlan } = useLearner();
  const groups = useMemo(() => courseVocabulary(pack), [pack]);
  const studied = useMemo(() => studiedVocabulary(groups, events, nodeMap), [groups, events, nodeMap]);
  const [scope, setScope] = useState('');
  const [round, setRound] = useState<VocabularyWord[] | null>(null);
  if (!historyLoaded) return <p role="status">Cargando tu historial…</p>;
  if (round) return <FreePractice words={round} onExit={() => setRound(null)} />;
  const words = scope === '' ? studied.all : scope === 'saved' ? studied.saved : studied.units.find(group => group.unit.id === scope)?.words ?? [];
  return (
    <div className="flex flex-col gap-5">
      <h1 className="font-display text-4xl font-extrabold">Repaso</h1>
      <section className={panel}>
        <h2 className="font-display text-2xl font-bold">Repasar pendientes</h2>
        <p>{rescuePlan.dueCount ? `${rescuePlan.dueCount} ${rescuePlan.dueCount === 1 ? 'tarjeta pendiente' : 'tarjetas pendientes'} · hasta 8 por ronda` : 'Estás al día. Puedes hacer una práctica libre.'}</p>
        {rescuePlan.dueCount > 0 && <Link to="/review/pending" className={primary}>Repasar pendientes</Link>}
      </section>
      <section className={panel}>
        <h2 className="font-display text-2xl font-bold">Practicar lo estudiado</h2>
        <p>Practica a tu ritmo. Las fechas de tus próximos repasos se mantienen.</p>
        {studied.all.length ? <>
          <label className="grid gap-1 text-sm font-bold">Vocabulario para esta ronda
            <select className="h-12 min-w-0 rounded-xl border border-[var(--border)] px-3" value={scope} onChange={e => setScope(e.target.value)}>
              <option value="">Todo lo estudiado</option>
              {studied.units.map(({ unit }) => <option key={unit.id} value={unit.id}>{unit.code} · {unit.titleEs}</option>)}
              {studied.saved.length > 0 && <option value="saved">Palabras guardadas</option>}
            </select>
          </label>
          <button type="button" className={primary} disabled={!words.length} onClick={() => setRound(words)}>Empezar práctica libre</button>
        </> : <p>Completa una unidad o guarda una palabra desde el lector para practicarla aquí. <Link className="underline" to="/course">Ir al curso</Link></p>}
      </section>
      <div className="flex flex-wrap gap-2">
        <Link to="/course/vocabulary" className={secondary}><BookOpen size={18} />Consultar vocabulario</Link>
        <Link to="/ear" className={secondary}><AudioWaveform size={18} />Practicar oído</Link>
      </div>
    </div>
  );
}
