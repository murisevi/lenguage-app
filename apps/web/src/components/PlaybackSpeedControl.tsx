import { useId } from 'react';
import { usePlaybackSpeed } from '../audio/PlaybackSpeedProvider.tsx';

export function PlaybackSpeedControl() {
  const name = useId();
  const { rate, rates, selectRate } = usePlaybackSpeed();

  return (
    <fieldset className="flex flex-wrap items-center gap-x-2">
      <legend className="sr-only">Velocidad de audio</legend>
      <span aria-hidden="true" className="text-xs font-semibold text-[var(--muted)]">Velocidad</span>
      <div className="flex rounded-full border border-[var(--border)] bg-[var(--bg)]">
        {rates.map((option) => (
          <label key={option} className="cursor-pointer">
            <input
              type="radio"
              name={name}
              checked={rate === option}
              onChange={() => selectRate(option)}
              className="peer sr-only"
            />
            <span className="flex h-11 min-w-11 items-center justify-center rounded-full px-1 text-xs font-bold tabular-nums peer-checked:bg-[var(--ink)] peer-checked:text-white peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--strand-input)]">
              {option.toFixed(1).replace('.', ',')}×
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
