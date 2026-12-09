import { useId } from 'react';

export interface ChoiceChipOption<T extends string> {
  value: T;
  label: string;
  /** Short tag shown before the label, such as a unit code. */
  code?: string;
  count?: number;
  /** Full text for hover and screen readers when the label is truncated. */
  title?: string;
}

interface ChoiceChipsProps<T extends string> {
  legend: string;
  /** Hide the legend visually, when a nearby heading already names the choice. */
  hideLegend?: boolean;
  value: T;
  options: readonly ChoiceChipOption<T>[];
  onChange: (value: T) => void;
  variant?: 'chips' | 'segmented';
  disabled?: boolean;
}

/** A short single choice shown in full, styled like the rest of Klang instead of a native select. */
export function ChoiceChips<T extends string>({
  legend,
  hideLegend = false,
  value,
  options,
  onChange,
  variant = 'chips',
  disabled = false,
}: ChoiceChipsProps<T>) {
  const name = useId();
  const segmented = variant === 'segmented';

  return (
    <fieldset
      disabled={disabled}
      className={`min-w-0 disabled:opacity-60 ${segmented ? 'flex flex-wrap items-center gap-x-2' : ''}`}
    >
      {/* Like PlaybackSpeedControl, the segmented control shows its name inline beside the options. */}
      <legend className={hideLegend || segmented ? 'sr-only' : 'mb-1.5 text-xs font-bold'}>{legend}</legend>
      {segmented && !hideLegend && (
        <span aria-hidden="true" className="text-xs font-semibold text-[var(--muted)]">
          {legend}
        </span>
      )}
      <div
        className={
          segmented
            ? 'inline-flex rounded-full border border-[var(--border)] bg-[var(--bg)]'
            : 'flex flex-wrap gap-2'
        }
      >
        {options.map((option) => (
          <label key={option.value} className="min-w-0 max-w-full cursor-pointer" title={option.title}>
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={value === option.value}
              onChange={() => onChange(option.value)}
              className="peer sr-only"
            />
            <span
              className={`flex min-h-11 min-w-0 items-center gap-2 rounded-full text-sm font-bold transition peer-checked:bg-[var(--ink)] peer-checked:text-white peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--strand-input)] ${
                segmented
                  ? 'px-4 text-xs'
                  : `border border-[var(--border)] bg-[var(--bg)] hover:border-[var(--ink)] peer-checked:border-[var(--ink)] ${option.code ? 'pl-1.5 pr-4' : 'px-4'}`
              }`}
            >
              {option.code && (
                <span
                  aria-hidden="true"
                  className="inline-flex h-7 min-w-9 flex-none items-center justify-center rounded-full border border-[var(--ink)]/20 bg-[var(--surface)] px-2 text-xs font-extrabold tabular-nums text-[var(--ink)]"
                >
                  {option.code}
                </span>
              )}
              <span className={`truncate ${segmented ? '' : 'max-w-56'}`}>{option.label}</span>
              {option.count !== undefined && (
                <span className="flex-none text-xs font-bold tabular-nums opacity-70">
                  {option.count}
                  <span className="sr-only"> palabras</span>
                </span>
              )}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
