import { describe, expect, test } from 'bun:test';
import { createActiveTimer } from '../src/state/activeTime.ts';

describe('active study time (1.1)', () => {
  test('counts per step, caps idle stretches and ignores hidden time', () => {
    let t = 0;
    const timer = createActiveTimer(() => t, 120_000);
    timer.setStep('theory');
    t = 60_000;
    timer.touch();
    t = 600_000; // 9 idle minutes: only 2 count
    timer.setStep('dialogue');
    t = 630_000;
    timer.pause();
    t = 2_000_000; // locked screen
    timer.resume();
    t = 2_030_000;
    expect(timer.byStep()).toEqual({ theory: 180_000, dialogue: 60_000 });
    expect(timer.totalMs()).toBe(240_000);
  });
});
