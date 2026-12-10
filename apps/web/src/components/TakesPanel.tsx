import { Lock, Save, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { stopPlayback } from '../audio/playback.ts';
import {
  deleteTake,
  listTakes,
  saveTake,
  type PronunciationFocus,
  type StoredTakeRow,
} from '../db/localDb.ts';

interface FocusMeta {
  id: PronunciationFocus;
  label: string;
  guideEs: string;
}

const PRONUNCIATION_FOCUSES: FocusMeta[] = [
  {
    id: 'rhythm',
    label: 'Ritmo',
    guideEs: 'Agrupa las palabras átonas alrededor de la sílaba tónica sin separar cada palabra como si estuviera aislada.',
  },
  {
    id: 'stod',
    label: 'Stød',
    guideEs: 'Un micro-crujido breve al final de la vocal larga o consonante sonora, no una pausa larga ni un corte seco.',
  },
  {
    id: 'vowel',
    label: 'Vocal',
    guideEs: 'Para «y» y «ø», mantén la lengua adelante (como en «i» o «e») y redondea firmemente los labios.',
  },
  {
    id: 'soft_d',
    label: 'd blanda',
    guideEs: 'Punta de la lengua quieta detrás de los dientes inferiores y dorso elevado: nada de la «d» española.',
  },
];

const FOCUS_LABEL: Record<PronunciationFocus, string> = {
  rhythm: 'Ritmo',
  stod: 'Stød',
  vowel: 'Vocal',
  soft_d: 'd blanda',
};

interface TakesPanelProps {
  contentId: string;
  sentenceId: string;
  sentenceText: string;
  recordedBlob: Blob | null;
}

/**
 * Local-only pronunciation takes for the active sentence.
 * Takes are saved ONLY when the learner clicks «Guardar toma», never synced or sent anywhere.
 */
export function TakesPanel({ contentId, sentenceId, sentenceText, recordedBlob }: TakesPanelProps) {
  const [focus, setFocus] = useState<PronunciationFocus>('rhythm');
  const [takes, setTakes] = useState<StoredTakeRow[]>([]);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setTakes(await listTakes(sentenceId));
    } catch {
      setTakes([]);
    }
  }, [sentenceId]);

  useEffect(() => {
    setSavedNotice(null);
    void load();
  }, [load]);

  // Create and revoke object URLs cleanly whenever `takes` changes.
  const takeUrls = useMemo(() => {
    const map = new Map<string, string>();
    for (const take of takes) {
      map.set(take.id, URL.createObjectURL(take.blob));
    }
    return map;
  }, [takes]);

  useEffect(() => {
    return () => {
      for (const url of takeUrls.values()) URL.revokeObjectURL(url);
    };
  }, [takeUrls]);

  const activeFocus = PRONUNCIATION_FOCUSES.find((f) => f.id === focus) ?? PRONUNCIATION_FOCUSES[0]!;
  const firstTake = takes.length >= 2 ? takes[0] : undefined;
  const latestTake = takes.length >= 2 ? takes[takes.length - 1] : undefined;

  const handleSave = async () => {
    if (!recordedBlob || saving) return;
    setSaving(true);
    try {
      await saveTake({ contentId, sentenceId, blob: recordedBlob, focus });
      setSavedNotice('Toma guardada solo en este dispositivo.');
      await load();
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    await deleteTake(id);
    await load();
  };

  return (
    <section
      aria-label="Tomas locales de pronunciación"
      className="flex flex-col gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-sm font-extrabold">Un solo aspecto por intento</h2>
          <p className="text-[var(--muted)]">Frase activa: «{sentenceText}»</p>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full bg-[var(--warm)] px-2.5 py-1 text-[11px] font-semibold text-[var(--ink)]">
          <Lock className="h-3 w-3" /> Solo en este dispositivo · nunca se sube
        </span>
      </div>

      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Aspecto de pronunciación">
        {PRONUNCIATION_FOCUSES.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={focus === item.id}
            onClick={() => setFocus(item.id)}
            className={`min-h-11 rounded-full border px-3.5 text-xs font-bold transition ${
              focus === item.id
                ? 'border-[var(--ink)] bg-[var(--ink)] text-white'
                : 'border-[var(--border)] bg-[var(--bg)] text-[var(--ink)]'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      <p className="rounded-xl bg-[var(--bg)] px-3 py-2 leading-relaxed text-[var(--ink)]">
        <strong>{activeFocus.label}:</strong> {activeFocus.guideEs}
      </p>

      {recordedBlob && (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-[var(--ink)] px-4 font-bold text-white disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? 'Guardando…' : `Guardar esta toma (${activeFocus.label})`}
          </button>
          {savedNotice && <span role="status" className="font-semibold text-[var(--ink)]">{savedNotice}</span>}
        </div>
      )}

      {firstTake && latestTake && (
        <div className="rounded-xl border border-[var(--ink)]/20 bg-[var(--warm)]/60 p-3">
          <p className="font-bold text-[var(--ink)]">Comparar primera y última toma ({takes.length} guardadas)</p>
          <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div>
              <p className="mb-1 text-[11px] font-semibold text-[var(--muted)]">
                1.ª toma · {FOCUS_LABEL[firstTake.focus]} ·{' '}
                {new Date(firstTake.createdAt).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })}
              </p>
              <audio
                aria-label="Primera toma guardada"
                controls
                src={takeUrls.get(firstTake.id)}
                onPlay={stopPlayback}
                className="h-9 w-full"
              />
            </div>
            <div>
              <p className="mb-1 text-[11px] font-semibold text-[var(--muted)]">
                Última toma · {FOCUS_LABEL[latestTake.focus]} ·{' '}
                {new Date(latestTake.createdAt).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })}
              </p>
              <audio
                aria-label="Última toma guardada"
                controls
                src={takeUrls.get(latestTake.id)}
                onPlay={stopPlayback}
                className="h-9 w-full"
              />
            </div>
          </div>
        </div>
      )}

      {takes.length > 0 && (
        <ul className="divide-y divide-[var(--border)]">
          {takes.map((take, idx) => (
            <li key={take.id} className="flex flex-wrap items-center gap-2 py-2">
              <span className="min-w-0 flex-1 font-semibold">
                Toma {idx + 1} · {FOCUS_LABEL[take.focus]} ·{' '}
                <span className="font-normal text-[var(--muted)]">
                  {new Date(take.createdAt).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' })}
                </span>
              </span>
              <audio
                aria-label={`Toma guardada ${idx + 1}`}
                controls
                src={takeUrls.get(take.id)}
                onPlay={stopPlayback}
                className="h-8 max-w-[170px]"
              />
              <button
                type="button"
                aria-label={`Borrar toma ${idx + 1}`}
                onClick={() => void handleDelete(take.id)}
                className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-[var(--border)] text-[var(--muted)] hover:text-[var(--ink)]"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
