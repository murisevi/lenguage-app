/**
 * Benchmarks `projectLearnerState` on synthetic histories of 1 000, 10 000 and 50 000 events.
 *
 * Usage:
 *   bun run scripts/bench-projection.ts
 */

import { DEFAULT_LEARNER_PREFERENCES, projectLearnerState, type LearningEvent } from '../packages/core/src/index.ts';

function buildSyntheticEvents(count: number): LearningEvent[] {
  const startMs = Date.parse('2025-01-01T08:00:00.000Z');
  const events: LearningEvent[] = [];
  const wordCount = 400;

  for (let i = 0; i < count; i += 1) {
    const createdAt = new Date(startMs + i * 60_000).toISOString();
    const base = {
      eventId: `bench-${String(i).padStart(8, '0')}`,
      userId: 'bench-user',
      languageId: 'da-DK',
      deviceId: i % 3 === 0 ? 'phone-1' : 'desktop-1',
      createdAt,
    };
    const nodeId = `da:word_${i % wordCount}`;
    const mod = i % 10;
    if (mod === 0 && i < wordCount * 10) {
      events.push({
        ...base,
        kind: 'card_enrolled',
        payload: { nodeId, skill: 'listening_meaning', source: 'seed' },
      });
    } else if (mod <= 5) {
      events.push({
        ...base,
        kind: 'recall_review',
        payload: {
          nodeId,
          skill: 'listening_meaning',
          passed: i % 7 !== 0,
          latencyMs: 2100 + (i % 900),
          replays: i % 4 === 0 ? 1 : 0,
        },
      });
    } else if (mod === 6) {
      events.push({
        ...base,
        kind: 'implicit_exposure',
        payload: { nodeId, contentId: `c-${i % 15}`, mode: 'listen', lookedUp: false },
      });
    } else if (mod === 7) {
      events.push({
        ...base,
        kind: 'node_lookup',
        payload: { nodeId, contentId: `c-${i % 15}`, addedToSrs: false },
      });
    } else if (mod === 8) {
      events.push({
        ...base,
        kind: 'content_completed',
        payload: { contentId: `c-${i % 15}`, mode: 'input', durationMs: 180_000 },
      });
    } else {
      events.push({
        ...base,
        kind: 'session_completed',
        payload: { mode: 'standard', durationMs: 900_000, plannedMinutes: 15, blocksDone: 4, blocksPlanned: 4 },
      });
    }
  }

  return events;
}

const sizes = [1_000, 10_000, 50_000];
const now = new Date('2026-12-10T12:00:00.000Z');

// Warmup JIT
projectLearnerState(buildSyntheticEvents(200), DEFAULT_LEARNER_PREFERENCES, now, { timeZoneOffsetMinutes: 0 });

for (const size of sizes) {
  const events = buildSyntheticEvents(size);
  const t0 = performance.now();
  const projection = projectLearnerState(events, DEFAULT_LEARNER_PREFERENCES, now, { timeZoneOffsetMinutes: 0 });
  const elapsedMs = performance.now() - t0;
  console.log(
    `${String(size).padStart(6)} events -> ${elapsedMs.toFixed(1)} ms (cards=${projection.cards.size}, known=${projection.knownCount}, reviews=${projection.totalReviews})`
  );
}
