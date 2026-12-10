import { Link } from '@tanstack/react-router';
import { ArrowRight, Play } from 'lucide-react';
import type { ReactElement } from 'react';
import type { StudyContext, TodayAction, TodayPlan } from '@lenguage/core';
import { ChoiceChips } from './ChoiceChips.tsx';

const CONTEXT_OPTIONS: { value: StudyContext; label: string }[] = [
  { value: 'listen', label: 'Puedo escuchar' },
  { value: 'speak', label: 'Puedo hablar' },
  { value: 'text_only', label: 'Solo texto' },
];

function ActionLink({ action, primary }: { action: TodayAction; primary?: boolean }) {
  const className = primary
    ? 'inline-flex min-h-12 items-center gap-2 rounded-full bg-[var(--ink)] px-6 text-sm font-bold text-white transition hover:opacity-90'
    : 'flex min-h-12 items-center justify-between gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-left hover:border-[var(--ink)]';
  const content = primary ? (
    <>
      <Play className="h-4 w-4 fill-current" /> Empezar · {action.minutes} min
    </>
  ) : (
    <>
      <span className="min-w-0">
        <span className="block truncate text-sm font-bold">{action.titleEs}</span>
        <span className="block truncate text-xs text-[var(--muted)]">{action.reasonEs}</span>
      </span>
      <span className="flex flex-none items-center gap-1 text-xs font-bold tabular-nums">
        {action.minutes} min <ArrowRight className="h-3.5 w-3.5" />
      </span>
    </>
  );
  // Routes are typed by TanStack Router; the planner returns them as strings.
  const LinkAny = Link as unknown as (props: Record<string, unknown>) => ReactElement;
  return (
    <LinkAny to={action.to} params={action.params} search={action.search} className={className}>
      {content}
    </LinkAny>
  );
}

export function TodayActionCard({
  plan,
  context,
  onContextChange,
  availableMinutes,
  minuteOptions,
  onMinutesChange,
}: {
  plan: TodayPlan;
  context: StudyContext;
  onContextChange: (context: StudyContext) => void;
  availableMinutes: number;
  minuteOptions: number[];
  onMinutesChange: (minutes: number) => void;
}) {
  const { primary, secondary, budget } = plan;
  const budgetParts = [
    budget.course > 0 ? `curso ${budget.course} min` : null,
    budget.review > 0 ? `repaso ${budget.review} min` : null,
    budget.other > 0 ? `resto ${budget.other} min` : null,
  ].filter(Boolean);

  return (
    <section aria-labelledby="today-primary" className="flex flex-col gap-4 rounded-[28px] border-2 border-[var(--ink)] bg-[var(--warm)] p-5 sm:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <ChoiceChips legend="Ahora mismo" value={context} options={CONTEXT_OPTIONS} onChange={onContextChange} variant="segmented" />
        <ChoiceChips
          legend="Tengo"
          value={String(availableMinutes)}
          options={minuteOptions.map((minutes) => ({ value: String(minutes), label: `${minutes} min` }))}
          onChange={(value) => onMinutesChange(Number(value))}
          variant="segmented"
        />
      </div>
      <div>
        <p className="text-xs font-bold text-[var(--ink)]/75">Lo que más te conviene ahora</p>
        <h2 id="today-primary" className="font-display mt-1 text-2xl font-extrabold tracking-tight">
          {primary.titleEs} · {primary.minutes} min
        </h2>
        <p className="mt-1 text-sm text-[var(--ink)]/85">{primary.reasonEs}</p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <ActionLink action={primary} primary />
        {budgetParts.length > 0 && (
          <p className="text-xs font-semibold text-[var(--ink)]/75">
            Tus {budget.total} min de hoy: {budgetParts.join(' + ')}
          </p>
        )}
      </div>
      {secondary.length > 0 && (
        <div className="flex flex-col gap-2">
          <p className="text-xs font-bold text-[var(--ink)]/75">También puedes</p>
          {secondary.map((action) => (
            <ActionLink key={`${action.kind}-${action.titleEs}`} action={action} />
          ))}
        </div>
      )}
    </section>
  );
}
