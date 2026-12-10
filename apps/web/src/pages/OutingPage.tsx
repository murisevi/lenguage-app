import { Link, useSearch } from '@tanstack/react-router';
import { ArrowLeft, CheckCircle2, Compass, Volume2 } from 'lucide-react';
import { useState } from 'react';
import type { FieldLogOutcome } from '@lenguage/core';
import { useAudioPlayback } from '../audio/speechEngine.ts';
import { PlaybackSpeedControl } from '../components/PlaybackSpeedControl.tsx';
import { useLearner } from '../state/LearnerProvider.tsx';

const OUTCOME_LABEL: Record<FieldLogOutcome, string> = {
  resolved: 'Resuelto en danés',
  partial: 'A medias',
  not_resolved: 'No salió / cambié de idioma',
};

export function OutingPage() {
  const { pack, projection, appendEvent } = useLearner();
  const search = useSearch({ from: '/outing' });
  const audio = useAudioPlayback();
  const situations = pack.situations ?? [];

  const [selectedId, setSelectedId] = useState<string>(
    () => (search.situation && situations.some((s) => s.id === search.situation) ? search.situation : situations[0]?.id ?? '')
  );
  const [heard, setHeard] = useState('');
  const [missing, setMissing] = useState('');
  const [outcome, setOutcome] = useState<FieldLogOutcome>('resolved');
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  const active = situations.find((s) => s.id === selectedId) ?? situations[0];

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!active || saving) return;
    setSaving(true);
    setSavedMsg(null);
    try {
      await appendEvent({
        kind: 'field_log',
        payload: {
          situationId: active.id,
          ...(heard.trim() ? { heard: heard.trim() } : {}),
          ...(missing.trim() ? { missing: missing.trim() } : {}),
          outcome,
        },
      });
      setHeard('');
      setMissing('');
      setSavedMsg(
        outcome !== 'resolved' && missing.trim()
          ? 'Registrado. Mañana en Hoy te propondremos practicar lo que te faltó.'
          : 'Salida registrada.'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-center gap-3">
        <Link
          to="/"
          aria-label="Volver a Hoy"
          className="flex h-11 w-11 flex-none items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)]"
        >
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <div>
          <h1 className="font-display text-3xl font-extrabold tracking-tight">Voy a salir</h1>
          <p className="text-xs text-[var(--muted)]">
            Frases rápidas para llevar en el móvil y anotar al volver qué entendiste o qué te faltó.
          </p>
        </div>
      </header>

      {situations.length > 0 && (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Elige situación">
          {situations.map((sit) => (
            <button
              key={sit.id}
              type="button"
              aria-pressed={active?.id === sit.id}
              onClick={() => {
                setSelectedId(sit.id);
                setSavedMsg(null);
              }}
              className={`min-h-11 rounded-full border px-4 text-xs font-bold transition ${
                active?.id === sit.id
                  ? 'border-[var(--ink)] bg-[var(--ink)] text-white'
                  : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]'
              }`}
            >
              {sit.titleEs}
            </button>
          ))}
        </div>
      )}

      {active && (
        <section className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 font-display text-xl font-extrabold">
              <Compass className="h-5 w-5 text-[var(--strand-study)]" /> {active.titleEs}
            </h2>
            <PlaybackSpeedControl />
          </div>
          <ul className="mt-3 divide-y divide-[var(--border)]">
            {active.phrases.map((phrase, idx) => (
              <li key={idx} className="flex items-start gap-3 py-3">
                <button
                  type="button"
                  aria-label={`Escuchar frase: ${phrase.text}`}
                  onClick={() =>
                    audio.play([
                      phrase.audioUrl
                        ? { url: phrase.audioUrl }
                        : { text: phrase.text, langTag: pack.bcp47SpeechTag },
                    ])
                  }
                  className="mt-0.5 flex h-11 w-11 flex-none items-center justify-center rounded-full border border-[var(--ink)] bg-[var(--strand-fluency)] text-[var(--ink)]"
                >
                  <Volume2 className="h-4 w-4" />
                </button>
                <div className="min-w-0 flex-1">
                  <p lang={pack.id} className="text-base font-bold">{phrase.text}</p>
                  <p className="text-xs text-[var(--muted)]">{phrase.translationEs}</p>
                </div>
              </li>
            ))}
          </ul>
          {audio.error && <p role="status" className="mt-2 text-xs text-[var(--strand-output)]">{audio.error}</p>}
        </section>
      )}

      {active && (
        <section className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5">
          <h2 className="font-display text-xl font-extrabold">Al volver: ¿qué pasó?</h2>
          <p className="mt-1 text-xs text-[var(--muted)]">
            Si anotas lo que te faltó, Hoy te propondrá prepararlo antes de tu próxima salida.
          </p>
          <form className="mt-3 flex flex-col gap-3" onSubmit={(e) => void handleSubmit(e)}>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Resultado de la salida">
              {(['resolved', 'partial', 'not_resolved'] as const).map((opt) => (
                <button
                  key={opt}
                  type="button"
                  aria-pressed={outcome === opt}
                  onClick={() => setOutcome(opt)}
                  className={`min-h-11 rounded-full border px-4 text-xs font-bold transition ${
                    outcome === opt
                      ? 'border-[var(--ink)] bg-[var(--ink)] text-white'
                      : 'border-[var(--border)] bg-[var(--bg)] text-[var(--ink)]'
                  }`}
                >
                  {OUTCOME_LABEL[opt]}
                </button>
              ))}
            </div>

            <label className="flex flex-col gap-1 text-xs font-bold">
              ¿Qué oíste o entendiste bien? (opcional)
              <input
                type="text"
                maxLength={600}
                value={heard}
                onChange={(e) => setHeard(e.target.value)}
                placeholder="Ej. Entendí el precio y si quería bolsa"
                className="h-11 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-sm font-normal"
              />
            </label>

            <label className="flex flex-col gap-1 text-xs font-bold">
              ¿Qué te faltó decir o entender? (opcional)
              <input
                type="text"
                maxLength={600}
                value={missing}
                onChange={(e) => setMissing(e.target.value)}
                placeholder="Ej. Pedir que me lo calienten / preguntar si lleva nueces"
                className="h-11 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-sm font-normal"
              />
            </label>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-[var(--ink)] px-5 text-xs font-bold text-white disabled:opacity-50"
              >
                <CheckCircle2 className="h-4 w-4" />
                {saving ? 'Guardando…' : 'Guardar registro'}
              </button>
              {savedMsg && <p role="status" className="text-xs font-semibold text-[var(--ink)]">{savedMsg}</p>}
            </div>
          </form>
        </section>
      )}

      {projection.fieldLogs.length > 0 && (
        <section className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5">
          <h2 className="font-display text-lg font-extrabold">Salidas recientes</h2>
          <ul className="mt-2 divide-y divide-[var(--border)] text-xs">
            {projection.fieldLogs.slice(0, 8).map((log) => {
              const sit = situations.find((s) => s.id === log.situationId);
              return (
                <li key={log.eventId} className="flex flex-col gap-0.5 py-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold">
                      {sit?.titleEs ?? log.situationId} · {OUTCOME_LABEL[log.outcome]}
                    </span>
                    <span className="text-[var(--muted)]">
                      {new Date(log.createdAt).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })}
                    </span>
                  </div>
                  {log.heard && <p className="text-[var(--muted)]">Oído: {log.heard}</p>}
                  {log.missing && <p className="font-semibold text-[var(--ink)]">Faltó: {log.missing}</p>}
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
