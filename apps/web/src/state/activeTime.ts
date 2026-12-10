/** Longest gap without any interaction that still counts as study time. */
export const ACTIVE_IDLE_CAP_MS = 120_000;

export interface ActiveTimer {
  /** Starts counting towards `step` (closing the time of the previous step). */
  setStep(step: string): void;
  /** Records an interaction: the time since the previous one counts, up to the idle cap. */
  touch(): void;
  /** The page was hidden or the device locked: stop counting. */
  pause(): void;
  resume(): void;
  totalMs(): number;
  byStep(): Record<string, number>;
}

/**
 * Measures study time per step of a unit: only while the page is visible, and each stretch without
 * interaction counts for at most `idleCapMs`.
 */
export function createActiveTimer(now: () => number = Date.now, idleCapMs = ACTIVE_IDLE_CAP_MS): ActiveTimer {
  const steps: Record<string, number> = {};
  let step: string | null = null;
  let last = now();
  let paused = false;

  const flush = () => {
    const t = now();
    if (!paused && step !== null) {
      steps[step] = (steps[step] ?? 0) + Math.min(Math.max(0, t - last), idleCapMs);
    }
    last = t;
  };

  return {
    setStep(next) {
      flush();
      step = next;
    },
    touch() {
      flush();
    },
    pause() {
      flush();
      paused = true;
    },
    resume() {
      last = now();
      paused = false;
    },
    totalMs() {
      flush();
      return Object.values(steps).reduce((sum, ms) => sum + ms, 0);
    },
    byStep() {
      flush();
      return { ...steps };
    },
  };
}
