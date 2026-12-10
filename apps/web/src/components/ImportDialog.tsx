import { Link } from '@tanstack/react-router';
import { FileAudio, Globe, Sparkles, Type, X } from 'lucide-react';
import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import {
  computeContentCoverage,
  estimateSentenceTimings,
  learnerDefinedSurface,
  isLearnerDefinedNodeId,
  MAX_MEDIA_BYTES,
  type ContentItem,
} from '@lenguage/core';
import { createMediaId, readAudioDuration } from '../audio/media.ts';
import { useLearner } from '../state/LearnerProvider.tsx';
import { importArticleFromUrl } from '../sync/syncEngine.ts';

type Mode = 'text' | 'url' | 'audio';

const MODES: { id: Mode; label: string; icon: typeof Type }[] = [
  { id: 'text', label: 'Pegar texto', icon: Type },
  { id: 'url', label: 'Desde URL', icon: Globe },
  { id: 'audio', label: 'Audio + transcripción', icon: FileAudio },
];

const BAND_LABEL = {
  scaffold: 'Arranque A0',
  optimal: 'A tu nivel',
  fluency: 'Para fluidez',
  stretch: 'Reto: muchas palabras nuevas',
  unassessable: 'Sin palabras evaluables',
} as const;

function formatDuration(ms: number): string {
  const seconds = Math.round(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

function describeImportError(error: unknown, hasAudio: boolean): string {
  const name = error instanceof Error ? error.name : '';
  const message = error instanceof Error ? error.message : String(error ?? '');
  if (
    name === 'QuotaExceededError' ||
    /quota|storage|space|disk|exceeded/i.test(name + ' ' + message)
  ) {
    return hasAudio
      ? 'No hay suficiente espacio en el dispositivo para guardar este audio. Prueba con un archivo más ligero o libera espacio.'
      : 'No hay suficiente espacio de almacenamiento en el dispositivo para guardar este texto.';
  }
  if (message.trim()) {
    return `No se pudo guardar la importación: ${message}`;
  }
  return 'No se pudo guardar la importación. Inténtalo de nuevo.';
}

/** Imports authentic Danish (pasted text, a web article or a recording with its transcript). */
export function ImportDialog({ onClose, onImported }: { onClose: () => void; onImported: (contentId: string) => void }) {
  const { pack, projection, saveImportedContent } = useLearner();
  const [mode, setMode] = useState<Mode>('text');
  const [title, setTitle] = useState('');
  const [source, setSource] = useState('');
  const [body, setBody] = useState('');
  const [url, setUrl] = useState('');
  const [sourceUrl, setSourceUrl] = useState<string | undefined>();
  const [audio, setAudio] = useState<{ file: File; durationMs: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draftId] = useState(() => `${pack.id.split('-')[0]!.toLowerCase()}-import-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`);
  const [draftTime] = useState(() => new Date());

  // QA-36: Close on Escape when not actively saving/fetching.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [busy, onClose]);

  const deferredBody = useDeferredValue(body);
  const draft = useMemo(() => {
    if (!deferredBody.trim()) return null;
    return pack.tokenizeImportedText(title, deferredBody, {
      id: draftId,
      now: draftTime,
      subtitleEs: source,
      sourceUrl,
      sourceType: mode === 'audio' ? 'imported_podcast' : 'imported_article',
    });
  }, [deferredBody, title, source, sourceUrl, mode, pack, draftId, draftTime]);

  const preview = useMemo(() => {
    if (!draft) return null;
    const coverage = computeContentCoverage(draft, projection, pack.edges);
    const counts = new Map<string, number>();
    for (const sentence of draft.sentences) {
      for (const token of sentence.tokens) {
        if (token.nodeId && isLearnerDefinedNodeId(token.nodeId) && projection.nodes.get(token.nodeId)?.status !== 'known') {
          counts.set(token.nodeId, (counts.get(token.nodeId) ?? 0) + 1);
        }
      }
    }
    const newWords = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => learnerDefinedSurface(id));
    return { coverage, newWords };
  }, [draft, projection, pack.edges]);

  const fetchUrl = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await importArticleFromUrl(url.trim());
      if ('error' in result) {
        setError(result.error);
        return;
      }
      setBody(result.text);
      setTitle((current) => current || result.title);
      setSource((current) => current || result.siteName || new URL(result.url).hostname);
      setSourceUrl(result.url);
    } catch {
      setError('No se pudo descargar el artículo. Comprueba la dirección y la conexión.');
    } finally {
      setBusy(false);
    }
  };

  const pickAudio = async (file: File | undefined) => {
    setError(null);
    setAudio(null);
    if (!file) return;
    if (file.size > MAX_MEDIA_BYTES) {
      setError(`El archivo supera ${Math.round(MAX_MEDIA_BYTES / 1024 / 1024)} MB. Recorta el episodio o expórtalo con menos calidad.`);
      return;
    }
    try {
      setAudio({ file, durationMs: await readAudioDuration(file) });
      setTitle((current) => current || file.name.replace(/\.[^.]+$/, ''));
    } catch {
      setError('Este navegador no puede leer ese archivo de audio. Prueba con MP3 o M4A.');
    }
  };

  // QA-35: Always catch storage/validation failures and reset busy state in finally.
  const save = async () => {
    if (busy || !draft || !draft.sentences.length) return;
    if (mode === 'audio' && !audio) {
      setError('Elige el archivo de audio del episodio.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      let item: ContentItem = { ...draft, title: title.trim() || draft.title };
      let media: { id: string; blob: Blob; mimeType: string } | undefined;
      if (mode === 'audio' && audio) {
        const mimeType = audio.file.type || 'audio/mpeg';
        media = { id: createMediaId(), blob: audio.file, mimeType };
        const hasSubtitleTimings = item.timingSource === 'subtitles';
        item = {
          ...item,
          audioMediaId: media.id,
          audioMimeType: mimeType,
          durationMs: Math.round(audio.durationMs),
          timingSource: hasSubtitleTimings ? 'subtitles' : 'estimated',
          estimatedMinutes: Math.max(1, Math.round(audio.durationMs / 60_000)),
          sentences: hasSubtitleTimings ? item.sentences : estimateSentenceTimings(item.sentences, audio.durationMs),
        };
      }
      await saveImportedContent(item, media);
      onImported(item.id);
    } catch (err) {
      setError(describeImportError(err, mode === 'audio' && Boolean(audio)));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 sm:items-center"
      onClick={(event) => {
        if (event.target === event.currentTarget && !busy) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="import-title"
        className="flex max-h-[92dvh] w-full max-w-xl flex-col overflow-y-auto rounded-3xl border-2 border-[var(--ink)] bg-[var(--surface)] p-5 shadow-xl"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-[var(--strand-study)]" />
            <h3 id="import-title" className="font-display text-xl font-extrabold">Importar danés real</h3>
          </div>
          <button
            type="button"
            aria-label="Cerrar"
            disabled={busy}
            onClick={onClose}
            className="flex h-10 w-10 items-center justify-center rounded-full border border-[var(--border)] disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-3 grid grid-cols-3 gap-1 rounded-full border border-[var(--border)] bg-[var(--bg)] p-1" role="group" aria-label="Tipo de importación">
          {MODES.map(({ id, label, icon: Icon }) => (
            <button key={id} type="button" aria-pressed={mode === id} disabled={busy} onClick={() => {
              setMode(id);
              setError(null);
            }}
              className={`flex min-h-10 items-center justify-center gap-1 rounded-full px-2 text-xs font-bold ${mode === id ? 'bg-[var(--ink)] text-white' : 'text-[var(--muted)]'}`}>
              <Icon className="h-3.5 w-3.5 flex-none" /> {label}
            </button>
          ))}
        </div>

        <p className="mt-2 text-xs text-[var(--muted)]">
          {mode === 'text' && 'Pega un artículo de DR Ligetil, un texto de clase o cualquier texto en danés.'}
          {mode === 'url' && 'Klang descarga la página desde el servidor y extrae el texto del artículo. Revísalo antes de guardar.'}
          {mode === 'audio' && 'Elige un episodio (por ejemplo de Dansk i ørerne) y pega su transcripción. Los tiempos de cada frase empiezan estimados; en el Lector puedes ajustarlos tocando al ritmo del audio.'}
        </p>

        <div className="mt-3 flex flex-col gap-3">
          {mode === 'url' && (
            <form className="flex gap-2" onSubmit={(event) => {
              event.preventDefault();
              if (url.trim()) void fetchUrl();
            }}>
              <input type="url" required aria-label="Dirección del artículo" placeholder="https://www.dr.dk/ligetil/…" value={url}
                onChange={(event) => setUrl(event.target.value)}
                className="h-11 min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-sm" />
              <button type="submit" disabled={busy || !url.trim()} className="h-11 rounded-full bg-[var(--ink)] px-4 text-xs font-bold text-white disabled:opacity-50">
                {busy ? 'Trayendo…' : 'Traer texto'}
              </button>
            </form>
          )}

          {mode === 'audio' && (
            <>
              <label className="flex flex-col gap-1 text-xs font-bold">
                Archivo de audio
                <input type="file" accept="audio/*" onChange={(event) => void pickAudio(event.target.files?.[0])}
                  className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-2 text-sm font-normal" />
                {audio && <span className="font-normal text-[var(--muted)]">{audio.file.name} · {formatDuration(audio.durationMs)}</span>}
              </label>
              <label className="flex flex-col gap-1 text-xs font-bold">
                Subtítulos opcionales (.srt o .vtt)
                <input
                  type="file"
                  accept=".srt,.vtt,text/vtt,application/x-subrip"
                  onChange={async (event) => {
                    const file = event.target.files?.[0];
                    if (!file) return;
                    const text = await file.text();
                    setBody(text);
                    setTitle((current) => current || file.name.replace(/\.[^.]+$/, ''));
                  }}
                  className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-2 text-sm font-normal"
                />
              </label>
            </>
          )}

          <label className="flex flex-col gap-1 text-xs font-bold">
            Título
            <input type="text" placeholder="Ej. Ny metro åbner" value={title} onChange={(event) => setTitle(event.target.value)}
              className="h-11 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-sm font-normal" />
          </label>

          <label className="flex flex-col gap-1 text-xs font-bold">
            Fuente
            <input type="text" placeholder={mode === 'audio' ? 'Dansk i ørerne · episodio 12' : 'DR Ligetil'} value={source} onChange={(event) => setSource(event.target.value)}
              className="h-11 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-sm font-normal" />
          </label>

          {(mode !== 'url' || body) && (
            <label className="flex flex-col gap-1 text-xs font-bold">
              {mode === 'audio' ? 'Transcripción o subtítulos (SRT / VTT)' : 'Texto en danés (o SRT / VTT)'}
              <textarea rows={7} lang={pack.id} placeholder="Pega aquí el texto o subtítulos SRT/VTT en danés…" value={body} onChange={(event) => setBody(event.target.value)}
                className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3 text-sm font-normal leading-relaxed" />
              {draft?.timingSource === 'subtitles' && (
                <span className="font-normal text-[var(--strand-study)]">
                  Subtítulos detectados: se conservarán los tiempos exactos de {draft.sentences.length} frases.
                </span>
              )}
            </label>
          )}
        </div>

        {error && <p role="alert" className="mt-3 text-xs font-semibold text-[var(--strand-output)]">{error}</p>}

        {preview && draft && (
          <section aria-label="Cobertura del texto" className="mt-4 rounded-2xl border border-[var(--border)] bg-[var(--bg)] p-3 text-xs">
            {preview.coverage.band === 'unassessable' ? (
              <>
                <p className="font-display text-base font-extrabold">Sin palabras evaluables</p>
                <p className="mt-1 text-[var(--muted)]">
                  El texto solo tiene cifras, nombres o símbolos, así que no se puede medir cuántas palabras conoces.
                  {draft.sentences.length} {draft.sentences.length === 1 ? 'frase' : 'frases'} · ~{draft.estimatedMinutes} min.
                </p>
                {preview.coverage.figureTokens > 0 && (
                  <Link to="/ear" className="mt-2 inline-flex min-h-11 items-center rounded-full border border-[var(--ink)] px-4 font-bold">
                    Practicar horas y precios de oído
                  </Link>
                )}
              </>
            ) : (
            <>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="font-display text-base font-extrabold">{preview.coverage.knownPct} % de palabras conocidas</p>
              <span className="font-semibold text-[var(--muted)]">{BAND_LABEL[preview.coverage.band]}</span>
            </div>
            <p className="mt-1 text-[var(--muted)]">
              {preview.coverage.familiarPct} % conocidas o en repaso · {preview.newWords.length} palabras distintas fuera de tu vocabulario · {draft.sentences.length} frases · ~{draft.estimatedMinutes} min.
              Los nombres propios y las cifras no cuentan.
            </p>
            {preview.newWords.length > 0 && (
              <p className="mt-2 flex flex-wrap gap-1">
                {preview.newWords.slice(0, 14).map((word) => (
                  <span key={word} lang={pack.id} className="rounded-full bg-[var(--surface)] px-2 py-0.5 font-semibold">{word}</span>
                ))}
                {preview.newWords.length > 14 && <span className="px-1 text-[var(--muted)]">+{preview.newWords.length - 14}</span>}
              </p>
            )}
            <p className="mt-2 text-[var(--muted)]">Para leer con fluidez conviene un 95–98 % de palabras conocidas.</p>
            </>
            )}
          </section>
        )}

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="h-11 rounded-full border border-[var(--border)] px-4 text-sm font-semibold disabled:opacity-40"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={busy || !draft?.sentences.length || (mode === 'audio' && !audio)}
            onClick={() => void save()}
            className="h-11 rounded-full bg-[var(--ink)] px-5 text-sm font-bold text-white disabled:opacity-40"
          >
            {busy ? 'Guardando…' : 'Guardar y abrir'}
          </button>
        </div>
      </div>
    </div>
  );
}
