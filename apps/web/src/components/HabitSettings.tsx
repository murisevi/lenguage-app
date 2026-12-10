import { CalendarPlus } from 'lucide-react';
import { useState } from 'react';
import { ChoiceChips } from './ChoiceChips.tsx';
import { useLearner } from '../state/LearnerProvider.tsx';
import { buildReminderIcs } from '../state/reminder.ts';

const DAY_TARGETS = [3, 4, 5, 6, 7];
const MINUTE_TARGETS = [60, 90, 140, 210];

/** Weekly goal (days or minutes) and an optional daily reminder in the learner's own calendar. */
export function HabitSettings() {
  const { projection, updatePreferences } = useLearner();
  const { weeklyGoalUnit, weeklyGoalTarget } = projection.preferences;
  const [time, setTime] = useState('19:30');
  const [notice, setNotice] = useState<string | null>(null);
  const targets = weeklyGoalUnit === 'days' ? DAY_TARGETS : MINUTE_TARGETS;

  const downloadReminder = () => {
    const [hour, minute] = time.split(':').map(Number);
    if (!Number.isInteger(hour) || !Number.isInteger(minute)) return;
    const blob = new Blob([buildReminderIcs(hour!, minute!, new Date(), window.location.origin + '/')], { type: 'text/calendar' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'klang-recordatorio.ics';
    link.click();
    URL.revokeObjectURL(url);
    setNotice('Abre el archivo para añadirlo a tu calendario. Para silenciarlo o quitarlo, hazlo desde el propio calendario.');
  };

  return (
    <section className="flex flex-col gap-4 rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5">
      <h2 className="font-display text-lg font-extrabold">Meta semanal y recordatorio</h2>
      <ChoiceChips
        legend="Cuento mi semana en"
        value={weeklyGoalUnit}
        options={[
          { value: 'days', label: 'Días con estudio' },
          { value: 'minutes', label: 'Minutos' },
        ]}
        onChange={(unit) => void updatePreferences({ weeklyGoalUnit: unit, weeklyGoalTarget: unit === 'days' ? 5 : 140 })}
        variant="segmented"
      />
      <ChoiceChips
        legend="Meta"
        value={String(weeklyGoalTarget)}
        options={targets.map((value) => ({ value: String(value), label: weeklyGoalUnit === 'days' ? `${value} días` : `${value} min` }))}
        onChange={(value) => void updatePreferences({ weeklyGoalTarget: Number(value) })}
        variant="segmented"
      />
      <p className="text-xs text-[var(--muted)]">
        Cuentan el curso, el repaso, las sesiones, el rescate de 2 minutos y lo que registres fuera de la app. La primera semana
        después de un parón la meta baja a la mitad.
      </p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 text-xs font-bold">
          Recordatorio diario
          <input
            type="time"
            value={time}
            onChange={(event) => setTime(event.target.value)}
            className="min-h-11 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 font-bold"
          />
        </label>
        <button
          type="button"
          onClick={downloadReminder}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-[var(--ink)] px-4 text-xs font-bold"
        >
          <CalendarPlus className="h-4 w-4" /> Añadir a mi calendario
        </button>
      </div>
      {notice && <p role="status" className="text-xs text-[var(--muted)]">{notice}</p>}
    </section>
  );
}
