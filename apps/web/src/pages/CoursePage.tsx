import { Link } from '@tanstack/react-router';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Compass,
  Download,
  Play,
  Sparkles,
  Volume2,
} from 'lucide-react';
import { useState } from 'react';
import { useAudioPlayback } from '../audio/speechEngine.ts';
import { PlaybackSpeedControl } from '../components/PlaybackSpeedControl.tsx';
import { TheoryCardView } from '../components/TheoryCardView.tsx';
import { useLearner } from '../state/LearnerProvider.tsx';
import { audioUrlsForUnit, checkOffline, downloadUrls } from '../state/offline.ts';

type CourseTab = 'path' | 'reference';

export function CoursePage() {
  const { pack, projection, courseProgress } = useLearner();
  const audio = useAudioPlayback();
  const [tab, setTab] = useState<CourseTab>('path');
  const [offlineState, setOfflineState] = useState<Record<string, 'loading' | 'ready' | 'error'>>({});

  const cacheUnitOffline = async (unitId: string) => {
    const urls = audioUrlsForUnit(pack, unitId);
    setOfflineState((prev) => ({ ...prev, [unitId]: 'loading' }));
    try {
      await downloadUrls(urls);
      const status = await checkOffline(urls);
      setOfflineState((prev) => ({
        ...prev,
        [unitId]: status.missing === 0 ? 'ready' : 'error',
      }));
    } catch {
      setOfflineState((prev) => ({ ...prev, [unitId]: 'error' }));
    }
  };

  const modules = [...(pack.course ?? [])].sort((a, b) => a.order - b.order);
  const next = courseProgress.nextRecommended;

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-4xl font-extrabold tracking-tight">Curso</h1>
          <p className="text-xs font-medium text-[var(--muted)]">
            Ruta guiada de {pack.name.toLowerCase()} · {courseProgress.completed} de{' '}
            {courseProgress.total} unidades superadas
            {courseProgress.skipped > 0 ? ` (${courseProgress.skipped} ${courseProgress.skipped === 1 ? 'omitida' : 'omitidas'})` : ''}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="inline-flex h-8 items-center rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-bold tabular-nums">
            {courseProgress.percent} % completado
          </span>
        </div>
      </header>

      {/* Progress Bar */}
      <div
        className="h-2.5 w-full overflow-hidden rounded-full bg-[var(--border)]"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={courseProgress.percent}
        aria-label="Progreso del curso"
      >
        <div
          className="h-full rounded-full bg-[var(--strand-study)] transition-all duration-300"
          style={{ width: `${courseProgress.percent}%` }}
        />
      </div>

      {/* Recommended Next Step Hero */}
      {next ? (
        <section
          aria-labelledby="next-step-title"
          className="flex flex-col gap-3 rounded-[28px] border-2 border-[var(--ink)] bg-[var(--warm)] p-5 sm:p-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--ink)] px-3 py-1 text-xs font-bold text-white">
              <Compass className="h-3.5 w-3.5" />
              Siguiente paso recomendado · {next.module.code} · {next.unit.code}
            </span>
            <span className="text-xs font-bold text-[var(--ink)]/75 tabular-nums">
              ~{next.unit.estimatedMinutes} min · {next.unit.cefrBand}
            </span>
          </div>
          <div>
            <h2 id="next-step-title" className="font-display text-2xl font-extrabold tracking-tight">
              {next.unit.titleEs}
            </h2>
            <p className="mt-1 text-sm text-[var(--ink)]/85">{next.unit.objectiveEs}</p>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <p className="text-xs font-medium text-[var(--ink)]/75">
              {next.unit.kind === 'foundations'
                ? 'Teoría breve con audio → palabras clave → práctica guiada'
                : 'Teoría breve → palabras clave → práctica guiada → diálogo → tu turno'}
            </p>
            <Link
              to="/course/$unitId"
              params={{ unitId: next.unit.id }}
              className="inline-flex h-12 items-center gap-2 rounded-full bg-[var(--ink)] px-6 text-sm font-bold text-white transition hover:opacity-90"
            >
              <Play className="h-4 w-4 fill-current" />
              Empezar unidad {next.unit.code}
            </Link>
          </div>
        </section>
      ) : (
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border-2 border-[var(--ink)] bg-[var(--surface)] p-5">
          <div className="flex items-start gap-3">
            <Sparkles className="mt-0.5 h-6 w-6 flex-none text-[var(--strand-study)]" />
            <div>
              <h2 className="font-display text-xl font-extrabold">
                Has completado todas las unidades disponibles
              </h2>
              <p className="mt-0.5 text-xs text-[var(--muted)]">
                Puedes repasar cualquier unidad cuando quieras, mantener tu sesión diaria en Hoy o importar artículos y pódcasts reales desde Biblioteca.
              </p>
            </div>
          </div>
          <Link
            to="/library"
            className="inline-flex h-11 items-center gap-1.5 rounded-full bg-[var(--ink)] px-5 text-xs font-bold text-white"
          >
            <BookOpen className="h-4 w-4" />
            Ir a Biblioteca
          </Link>
        </section>
      )}

      {courseProgress.completed === 0 && (
        <Link to="/placement" className="w-fit text-xs font-bold underline">
          ¿Ya sabes algo de {pack.name.toLowerCase()}? Haz la prueba de nivel opcional
        </Link>
      )}

      {(pack.missions ?? []).map((mission) => (
        <Link
          key={mission.id}
          to="/mission/$missionId"
          params={{ missionId: mission.id }}
          className="flex flex-col gap-1 rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-4 hover:border-[var(--ink)]"
        >
          <span className="text-xs font-bold text-[var(--muted)]">Misión de una semana · escucha</span>
          <span className="font-display text-lg font-extrabold">{mission.titleEs}</span>
          <span className="text-xs text-[var(--muted)]">{mission.goalEs}</span>
        </Link>
      ))}

      {/* Tab Switcher: Path vs Quick Reference */}
      <div className="grid max-w-lg grid-cols-3 gap-1 rounded-full border border-[var(--border)] bg-[var(--surface)] p-1">
        <button
          type="button"
          onClick={() => setTab('path')}
          className={`h-10 rounded-full text-sm font-bold transition ${
            tab === 'path' ? 'bg-[var(--ink)] text-white' : 'text-[var(--muted)] hover:text-[var(--ink)]'
          }`}
        >
          Ruta del curso
        </button>
        <button
          type="button"
          onClick={() => setTab('reference')}
          className={`h-10 rounded-full text-sm font-bold transition ${
            tab === 'reference'
              ? 'bg-[var(--ink)] text-white'
              : 'text-[var(--muted)] hover:text-[var(--ink)]'
          }`}
        >
          Guía rápida
        </button>
        <Link to="/course/vocabulary" className="flex items-center justify-center rounded-full text-sm font-bold hover:bg-[var(--warm)]">Vocabulario</Link>
      </div>

      {tab === 'path' ? (
        <div className="flex flex-col gap-6">
          <p className="text-xs text-[var(--muted)]">
            Todas las unidades están abiertas para que entres donde prefieras; marcamos claramente cuál es tu siguiente paso recomendado.
          </p>

          {modules.map((mod) => {
            const modStats = courseProgress.byModule.get(mod.id);
            const sortedUnits = [...mod.units].sort((a, b) => a.order - b.order);

            return (
              <section key={mod.id} className="flex flex-col gap-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex h-6 items-center rounded-full bg-[var(--ink)] px-2.5 text-[11px] font-bold text-white">
                        {mod.code}
                      </span>
                      <h2 className="font-display text-2xl font-extrabold tracking-tight">
                        {mod.titleEs}
                      </h2>
                      {mod.recommendedFirst && !modStats?.isComplete && (
                        <span className="rounded-full bg-[var(--warm)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--ink)]">
                          Recomendado al empezar
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-[var(--muted)]">{mod.subtitleEs}</p>
                  </div>
                  <span className="text-xs font-bold text-[var(--muted)] tabular-nums">
                    {modStats?.completed ?? 0}/{modStats?.total ?? sortedUnits.length} completadas
                  </span>
                </div>

                <ol className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {sortedUnits.map((unit) => {
                    const isDone = projection.completedUnitIds.has(unit.id);
                    const status = projection.unitOutcomes.get(unit.id);
                    const isNext = next?.unit.id === unit.id;

                    return (
                      <li key={unit.id} className="flex flex-col gap-1">
                        <Link
                          to="/course/$unitId"
                          params={{ unitId: unit.id }}
                          className={`flex h-full flex-col justify-between gap-3 rounded-2xl p-4 transition ${
                            isNext
                              ? 'border-2 border-[var(--ink)] bg-[var(--warm)]/75 shadow-sm'
                              : isDone
                                ? 'border border-[var(--strand-study)]/60 bg-[var(--surface)] hover:border-[var(--ink)]'
                                : 'border border-[var(--border)] bg-[var(--surface)] hover:border-[var(--ink)]'
                          }`}
                        >
                          <div className="flex flex-col gap-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="inline-flex h-6 min-w-8 items-center justify-center rounded-full border border-[var(--ink)]/20 bg-[var(--bg)] px-2 text-xs font-extrabold tabular-nums">
                                  {unit.code}
                                </span>
                                {isNext && (
                                  <span className="rounded-full bg-[var(--ink)] px-2.5 py-0.5 text-[10px] font-bold text-white">
                                    Siguiente paso
                                  </span>
                                )}
                                {isDone && status === 'skipped' && (
                                  <span className="inline-flex items-center gap-1 rounded-full border border-dashed border-[var(--muted)] px-2 py-0.5 text-[10px] font-bold text-[var(--muted)]">
                                    Omitida · volver
                                  </span>
                                )}
                                {isDone && status !== 'skipped' && (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-[var(--strand-study)]/20 px-2 py-0.5 text-[10px] font-bold text-[var(--ink)]">
                                    <CheckCircle2 className="h-3 w-3 text-[var(--strand-study)]" />
                                    {status === 'demonstrated' ? 'Demostrada' : 'Practicada'}
                                  </span>
                                )}
                              </div>
                              <span className="text-[11px] font-semibold text-[var(--muted)] tabular-nums">
                                ~{unit.estimatedMinutes} min
                              </span>
                            </div>

                            <h3 className="font-display text-lg font-extrabold leading-snug">
                              {unit.titleEs}
                            </h3>
                            <p className="text-xs leading-relaxed text-[var(--muted)]">
                              {unit.objectiveEs}
                            </p>
                          </div>

                          <div className="flex items-center justify-between gap-2 border-t border-[var(--border)]/70 pt-2.5 text-[11px] font-semibold text-[var(--muted)]">
                            <span>
                              {unit.kind === 'foundations' ? 'Bases de sonido' : 'Lección + diálogo'} ·{' '}
                              {unit.keyNodeIds.length} palabras · {unit.practiceItems.length} ejercicios
                            </span>
                            <ArrowRight className="h-4 w-4 flex-none text-[var(--ink)]" />
                          </div>
                        </Link>
                        <div className="flex flex-wrap items-center gap-3">
                          <Link to="/course/vocabulary" search={{ unit: unit.id }}
                            aria-label={`Ver vocabulario de la unidad ${unit.code}`}
                            className="inline-flex min-h-11 items-center px-2 text-sm font-bold underline">Ver vocabulario</Link>
                          <button
                            type="button"
                            disabled={offlineState[unit.id] === 'loading'}
                            onClick={() => void cacheUnitOffline(unit.id)}
                            className="inline-flex min-h-11 items-center gap-1 rounded-full px-2.5 text-xs font-semibold text-[var(--muted)] hover:text-[var(--ink)] disabled:opacity-50"
                          >
                            <Download className="h-3.5 w-3.5" />
                            {offlineState[unit.id] === 'loading'
                              ? 'Guardando audio…'
                              : offlineState[unit.id] === 'ready'
                                ? 'Disponible sin red'
                                : offlineState[unit.id] === 'error'
                                  ? 'Reintentar sin red'
                                  : 'Guardar sin red'}
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </section>
            );
          })}
        </div>
      ) : (
        <div className="flex flex-col gap-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-[var(--muted)]">
              Consulta cualquier sonido o regla gramatical cuando la necesites, con ejemplos audibles.
            </p>
            <PlaybackSpeedControl />
          </div>

          {audio.error && (
            <p role="status" className="text-xs text-[var(--strand-output)]">
              {audio.error}
            </p>
          )}

          {modules.map((mod) => (
            <section key={mod.id} className="flex flex-col gap-3">
              <h2 className="font-display text-xl font-extrabold">
                {mod.code} · {mod.titleEs}
              </h2>
              <div className="flex flex-col gap-3">
                {mod.units.map((unit) =>
                  unit.theoryCards.map((card) => (
                    <div key={card.id} className="flex flex-col gap-1">
                      <div className="flex items-center justify-between px-1 text-[11px] font-bold text-[var(--muted)]">
                        <span>
                          Unidad {unit.code} · {unit.titleEs}
                        </span>
                        <Link
                          to="/course/$unitId"
                          params={{ unitId: unit.id }}
                          className="underline hover:text-[var(--ink)]"
                        >
                          Practicar unidad
                        </Link>
                      </div>
                      <TheoryCardView
                        card={card}
                        languageId={pack.id}
                        bcp47SpeechTag={pack.bcp47SpeechTag}
                        onPlayClip={(c) => audio.play([c])}
                      />
                    </div>
                  ))
                )}
              </div>
            </section>
          ))}

          {/* Extra grammar summary notes */}
          <section className="flex flex-col gap-3 border-t border-[var(--border)] pt-4">
            <h2 className="font-display text-xl font-extrabold">Resumen gramatical</h2>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {pack.grammarNotes.map((note) => (
                <article
                  key={note.id}
                  className="flex flex-col gap-2 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-display text-base font-extrabold">{note.titleEs}</h3>
                    <span className="rounded-full bg-[var(--bg)] px-2 py-0.5 text-[10px] font-bold text-[var(--muted)]">
                      {note.cefrBand}
                    </span>
                  </div>
                  <p className="text-xs leading-relaxed text-[var(--muted)]">{note.summaryEs}</p>
                  {note.examples.length > 0 && (
                    <ul className="mt-1 space-y-1.5 border-t border-[var(--border)]/70 pt-2 text-xs">
                      {note.examples.map((ex, idx) => (
                        <li key={idx} className="flex items-start gap-2">
                          <button
                            type="button"
                            aria-label={`Escuchar ${ex.target}`}
                            onClick={() =>
                              audio.play([
                                { text: ex.target.replace(/\s*[·→]\s*/g, '. '), langTag: pack.bcp47SpeechTag },
                              ])
                            }
                            className="mt-0.5 flex h-6 w-6 flex-none items-center justify-center rounded-full border border-[var(--ink)]/30 bg-[var(--warm)]"
                          >
                            <Volume2 className="h-3 w-3" />
                          </button>
                          <div>
                            <p lang={pack.id} className="font-semibold">
                              {ex.target}
                            </p>
                            <p className="text-[var(--muted)]">{ex.translationEs}</p>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </article>
              ))}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
