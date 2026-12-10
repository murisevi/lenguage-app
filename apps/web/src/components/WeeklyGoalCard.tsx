import { getWeeklyGoalProgress, type ActivitySource, type LearnerProjection } from '@lenguage/core';

const SOURCE_LABEL: Record<ActivitySource, string> = {
  course: 'Curso',
  review: 'Repaso',
  practice: 'Práctica',
  writing: 'Escritura',
  external: 'Fuera de la app',
};

const WEEKDAY = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];

/** Course, review, sessions and study outside the app, under one shared weekly goal. */
export function WeeklyGoalCard({ projection }: { projection: LearnerProjection }) {
  const { weeklyGoalUnit, weeklyGoalTarget } = projection.preferences;
  const goal = getWeeklyGoalProgress(projection, { unit: weeklyGoalUnit, target: weeklyGoalTarget });
  const done = goal.unit === 'days' ? goal.activeDays : Math.round(goal.minutes);
  const unitLabel = goal.unit === 'days' ? (goal.target === 1 ? 'día' : 'días') : 'min';
  const parts = (Object.keys(SOURCE_LABEL) as ActivitySource[])
    .filter((source) => goal.bySource[source] >= 0.5)
    .map((source) => `${SOURCE_LABEL[source]} ${Math.round(goal.bySource[source])} min`);
  const sessions = [
    goal.standardSessions > 0 ? `${goal.standardSessions} ${goal.standardSessions === 1 ? 'sesión completa' : 'sesiones completas'}` : null,
    goal.rescueSessions > 0 ? `${goal.rescueSessions} ${goal.rescueSessions === 1 ? 'rescate' : 'rescates'}` : null,
  ].filter(Boolean);

  return (
    <section aria-labelledby="weekly-goal-title" className="flex flex-col gap-3 rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="weekly-goal-title" className="font-display text-lg font-extrabold">
          Esta semana: {done} de {goal.target} {unitLabel}
        </h2>
        <span className={`text-xs font-bold ${goal.met ? 'text-[var(--strand-study)]' : 'text-[var(--muted)]'}`}>
          {goal.met ? 'Meta cumplida' : goal.lightWeek ? 'Semana ligera: meta a la mitad' : 'Meta semanal'}
        </span>
      </div>
      <ol className="flex gap-1.5" aria-label="Días de la semana">
        {goal.dayKeys.map((key, index) => {
          const day = projection.activityByDay.get(key);
          const active = Boolean(day && (day.minutes >= 5 || day.sessionsCompleted > 0));
          const isToday = key === projection.todayKey;
          return (
            <li
              key={key}
              className={`flex h-9 flex-1 flex-col items-center justify-center rounded-xl text-[11px] font-bold ${
                active ? 'bg-[var(--strand-study)] text-[var(--ink)]' : 'bg-[var(--bg)] text-[var(--muted)]'
              } ${isToday ? 'ring-2 ring-[var(--ink)]' : ''}`}
            >
              <span aria-hidden="true">{WEEKDAY[index]}</span>
              <span className="sr-only">
                {key}: {active ? 'con estudio' : 'sin estudio'}
                {isToday ? ' (hoy)' : ''}
              </span>
            </li>
          );
        })}
      </ol>
      <p className="text-xs text-[var(--muted)]">
        {parts.length > 0 ? parts.join(' · ') : 'Cualquier estudio cuenta: curso, repaso, sesión, oído o lo que hagas fuera de la app'}
        {sessions.length > 0 ? ` · ${sessions.join(' · ')}` : ''}
        {goal.unit === 'days' ? '. Un día cuenta con 5 minutos o una sesión.' : ''}
      </p>
    </section>
  );
}
