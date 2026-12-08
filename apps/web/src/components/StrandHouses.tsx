import {
  getWeeklyStrandTargets,
  type LearnerStage,
  type Strand,
} from '@lenguage/core';

interface StrandHousesProps {
  weeklyMinutes: Record<Strand, number>;
  stage: LearnerStage;
  dailyMinutes: number;
  laggingStrand: Strand;
}

const STRAND_META: {
  key: Strand;
  label: string;
  colorVar: string;
}[] = [
  { key: 'input', label: 'Comprender', colorVar: 'var(--strand-input)' },
  { key: 'study', label: 'Estudiar', colorVar: 'var(--strand-study)' },
  { key: 'output', label: 'Producir', colorVar: 'var(--strand-output)' },
  { key: 'fluency', label: 'Fluidez', colorVar: 'var(--strand-fluency)' },
];

const STAGE_LABEL: Record<LearnerStage, string> = {
  A0: 'Etapa A0 · Arranque',
  A1: 'Etapa A1 · Base',
  A2_B1: 'Etapa A2–B1 · Equilibrio 25 %',
  B2_PLUS: 'Etapa B2+ · Inmersión',
};

/**
 * «Fachadas de Copenhague» adapted to DYNAMIC proficiency-weighted targets
 * (fixes the static 35/35/35/35 issue for A0 beginners).
 */
export function StrandHouses({
  weeklyMinutes,
  stage,
  dailyMinutes,
  laggingStrand,
}: StrandHousesProps) {
  const targets = getWeeklyStrandTargets(stage, dailyMinutes);
  const totalActual = Math.round(
    weeklyMinutes.input + weeklyMinutes.study + weeklyMinutes.output + weeklyMinutes.fluency
  );
  const totalTarget = dailyMinutes * 7;

  return (
    <section className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 className="font-display text-xl font-extrabold tracking-tight">
            Tu calle, últimos 7 días
          </h2>
          <p className="text-xs font-medium text-[var(--muted)]">
            {STAGE_LABEL[stage]} · cuotas adaptadas a tu nivel
          </p>
        </div>
        <span className="text-sm font-semibold tabular-nums text-[var(--muted)]">
          {totalActual}/{totalTarget} min
        </span>
      </div>

      <div className="mt-4">
        <div className="grid grid-cols-4 items-end justify-items-center gap-2">
          {STRAND_META.map((s) => {
            const actual = weeklyMinutes[s.key];
            const target = Math.max(targets[s.key], 1);
            const pct = Math.min(1, actual / target);
            // Roof starts at y=38, wall height is 54 (y=38..92)
            const wallFillHeight = Math.round(54 * Math.min(1, pct));
            const wallFillY = 92 - wallFillHeight;
            const fullRoof = pct >= 1;

            return (
              <svg
                key={s.key}
                width="72"
                height="92"
                viewBox="0 0 72 92"
                role="img"
                aria-label={`${s.label}: ${Math.round(actual)} de ${target} minutos`}
              >
                {fullRoof && <polygon points="6,38 36,8 66,38" fill={s.colorVar} />}
                {wallFillHeight > 0 && (
                  <rect
                    x="10"
                    y={wallFillY}
                    width="52"
                    height={wallFillHeight}
                    fill={s.colorVar}
                  />
                )}
                <polygon
                  points="6,38 36,8 66,38"
                  fill="none"
                  stroke="var(--ink)"
                  strokeWidth="2"
                  strokeLinejoin="round"
                />
                <rect
                  x="10"
                  y="38"
                  width="52"
                  height="54"
                  fill="none"
                  stroke="var(--ink)"
                  strokeWidth="2"
                  strokeLinejoin="round"
                />
                <circle
                  cx="36"
                  cy="27"
                  r="4"
                  fill="var(--bg)"
                  stroke="var(--ink)"
                  strokeWidth="2"
                />
                <path
                  d="M30 92V79a6 6 0 0 1 12 0v13z"
                  fill="var(--bg)"
                  stroke="var(--ink)"
                  strokeWidth="2"
                  strokeLinejoin="round"
                />
              </svg>
            );
          })}
        </div>
        <div className="border-t-2 border-[var(--ink)]" />
        <div className="grid grid-cols-4 gap-2 pt-2 text-center text-xs">
          {STRAND_META.map((s) => (
            <div key={s.key} className="flex flex-col">
              <span
                className={
                  laggingStrand === s.key ? 'font-bold text-[var(--ink)]' : 'font-semibold'
                }
              >
                {s.label}
              </span>
              <span className="tabular-nums text-[var(--muted)]">
                {Math.round(weeklyMinutes[s.key])}/{targets[s.key]} min
              </span>
            </div>
          ))}
        </div>
      </div>

      <p className="mt-3 flex items-center gap-2 text-xs font-medium text-[var(--muted)]">
        <span
          className="inline-block h-2 w-2 flex-none rounded-full"
          style={{
            background: STRAND_META.find((s) => s.key === laggingStrand)?.colorVar,
          }}
        />
        <span>
          <strong className="text-[var(--ink)]">
            {STRAND_META.find((s) => s.key === laggingStrand)?.label}
          </strong>{' '}
          lleva menor avance relativo esta semana; la sesión de hoy le da un minuto extra.
        </span>
      </p>
    </section>
  );
}
