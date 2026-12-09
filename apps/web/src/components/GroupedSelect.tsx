import { CheckCircle2, ChevronDown } from 'lucide-react';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';

export interface GroupedSelectOption {
  value: string;
  /** Short tag shown in a pill, such as a unit code. */
  code: string;
  label: string;
  count?: number;
  /** Marks a completed unit. */
  done?: boolean;
}

export interface GroupedSelectGroup {
  label?: string;
  options: GroupedSelectOption[];
}

interface GroupedSelectProps {
  label: string;
  value: string;
  groups: readonly GroupedSelectGroup[];
  onChange: (value: string) => void;
}

/**
 * Klang's own select, following the WAI-ARIA select-only combobox pattern: focus stays on the
 * button and the active option is announced through aria-activedescendant. The list opens below
 * the button on wide screens and as a bottom sheet on phones.
 */
export function GroupedSelect({ label, value, groups, onChange }: GroupedSelectProps) {
  const baseId = useId();
  const labelId = `${baseId}-label`;
  const listId = `${baseId}-list`;
  const optionId = (index: number) => `${baseId}-option-${index}`;
  const options = groups.flatMap((group) => group.options);
  const selectedIndex = Math.max(0, options.findIndex((option) => option.value === value));
  const selected = options[selectedIndex];

  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(selectedIndex);
  const rootRef = useRef<HTMLDivElement>(null);

  const openAt = (index: number) => {
    setActive(Math.min(Math.max(index, 0), options.length - 1));
    setOpen(true);
  };
  const choose = (index: number) => {
    const option = options[index];
    setOpen(false);
    if (option && option.value !== value) onChange(option.value);
  };

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  useEffect(() => {
    if (open) document.getElementById(`${baseId}-option-${active}`)?.scrollIntoView({ block: 'nearest' });
  }, [open, active, baseId]);

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const last = options.length - 1;
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(event.key)) {
        event.preventDefault();
        openAt(selectedIndex);
      } else if (event.key === 'Home' || event.key === 'End') {
        event.preventDefault();
        openAt(event.key === 'Home' ? 0 : last);
      }
      return;
    }
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowUp':
        event.preventDefault();
        if (event.altKey && event.key === 'ArrowUp') choose(active);
        else setActive(Math.min(Math.max(active + (event.key === 'ArrowDown' ? 1 : -1), 0), last));
        break;
      case 'Home':
      case 'End':
        event.preventDefault();
        setActive(event.key === 'Home' ? 0 : last);
        break;
      case 'Enter':
      case ' ':
        event.preventDefault();
        choose(active);
        break;
      case 'Escape':
        event.preventDefault();
        setOpen(false);
        break;
      case 'Tab':
        choose(active);
        break;
    }
  };

  let index = -1;
  const renderOption = (option: GroupedSelectOption) => {
    index += 1;
    const optionIndex = index;
    const isSelected = option.value === selected?.value;
    return (
      <div
        key={option.value}
        id={optionId(optionIndex)}
        role="option"
        aria-selected={isSelected}
        onMouseDown={(event) => event.preventDefault()}
        onMouseMove={() => setActive(optionIndex)}
        onClick={() => choose(optionIndex)}
        className={`flex min-h-12 cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-sm ${
          isSelected ? 'bg-[var(--warm)] font-bold' : optionIndex === active ? 'bg-[var(--bg)]' : ''
        } ${optionIndex === active ? 'outline-2 -outline-offset-2 outline-[var(--ink)]/25' : ''}`}
      >
        <span className="inline-flex h-6 min-w-9 flex-none items-center justify-center rounded-full border border-[var(--ink)]/20 bg-[var(--surface)] px-2 text-xs font-extrabold tabular-nums">
          {option.code}
        </span>
        <span className="min-w-0 flex-1 leading-snug">{option.label}</span>
        {option.done && (
          <span className="flex-none" title="Unidad completada">
            <CheckCircle2 aria-hidden="true" className="h-4 w-4 text-[var(--strand-study)]" />
            <span className="sr-only">, completada</span>
          </span>
        )}
        {option.count !== undefined && (
          <span className="w-7 flex-none text-right text-xs font-bold tabular-nums text-[var(--muted)]">
            {option.count}
            <span className="sr-only"> palabras</span>
          </span>
        )}
      </div>
    );
  };

  return (
    <div ref={rootRef} className="relative grid min-w-0 gap-1">
      <span id={labelId} className="text-sm font-bold">
        {label}
      </span>
      <button
        type="button"
        role="combobox"
        aria-labelledby={labelId}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={open ? optionId(active) : undefined}
        onClick={() => (open ? setOpen(false) : openAt(selectedIndex))}
        onKeyDown={onKeyDown}
        className={`flex h-12 w-full min-w-0 items-center gap-2.5 rounded-xl border bg-[var(--surface)] pl-2.5 pr-3 text-left text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--strand-input)] ${
          open ? 'border-[var(--ink)] ring-1 ring-[var(--ink)]' : 'border-[var(--border)] hover:border-[var(--ink)]'
        }`}
      >
        {selected && (
          <span className="inline-flex h-6 min-w-9 flex-none items-center justify-center rounded-full bg-[var(--warm)] px-2 text-xs font-extrabold tabular-nums">
            {selected.code}
          </span>
        )}
        <span className="min-w-0 flex-1 truncate">{selected?.label}</span>
        <ChevronDown aria-hidden="true" className={`h-4 w-4 flex-none transition ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <>
          <div aria-hidden="true" className="fixed inset-0 z-40 bg-black/40 md:hidden" onClick={() => setOpen(false)} />
          <div className="pb-safe fixed inset-x-0 bottom-0 z-50 flex max-h-[75dvh] flex-col rounded-t-3xl border-t-2 border-[var(--ink)] bg-[var(--surface)] shadow-2xl md:absolute md:inset-x-0 md:bottom-auto md:top-full md:mt-1.5 md:max-h-96 md:rounded-[20px] md:border md:border-[var(--border)] md:pb-0 md:shadow-[0_12px_32px_rgba(37,26,21,0.14)]">
            <div aria-hidden="true" className="flex items-center justify-between px-5 pb-1 pt-4 md:hidden">
              <span className="font-display text-lg font-extrabold">{label}</span>
            </div>
            <div id={listId} role="listbox" aria-labelledby={labelId} className="overflow-y-auto overscroll-contain p-2">
              {groups.map((group, groupIndex) =>
                group.label ? (
                  <div key={group.label} role="group" aria-labelledby={`${baseId}-group-${groupIndex}`}>
                    <div
                      id={`${baseId}-group-${groupIndex}`}
                      role="presentation"
                      className="px-2.5 pb-1 pt-3 text-[11px] font-extrabold uppercase tracking-wide text-[var(--muted)]"
                    >
                      {group.label}
                    </div>
                    {group.options.map(renderOption)}
                  </div>
                ) : (
                  group.options.map(renderOption)
                )
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
