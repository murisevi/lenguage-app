import { describe, expect, test } from 'bun:test';
import {
  applySentenceStarts,
  computeContentCoverage,
  estimateSentenceTimings,
  findReinforcementNodes,
  projectLearnerState,
  type ContentItem,
  type ContentToken,
  type LearningEvent,
  type WritingFeedback,
} from '../src/index.ts';

const meta = (id: string, at: string, deviceId = 'iphone-1') => ({
  eventId: `evt-${id.padStart(8, '0')}`,
  userId: 'user-1',
  languageId: 'da-DK',
  deviceId,
  createdAt: at,
});

const feedback = (correctedText: string): WritingFeedback => ({
  correctedText,
  explanation: 'Regla V2.',
  isCorrect: false,
  issues: [],
  reinforceNodeIds: [],
  grammarNoteIds: ['da-gram-v2'],
  provider: 'local_heuristic',
});

describe('packages/core · production with deferred feedback', () => {
  test('a submission stays pending until its feedback event arrives, from any device', () => {
    const submission: LearningEvent = {
      ...meta('1', '2026-12-07T10:00:00.000Z'),
      kind: 'production_submission',
      payload: { prompt: 'Preséntate', responseText: 'I dag jeg cykler.', durationMs: 60_000 },
    };
    const pending = projectLearnerState([submission], undefined, new Date('2026-12-07T12:00:00Z'));
    expect(pending.productionSubmissions[0]).toMatchObject({ status: 'pending', deviceId: 'iphone-1', durationMs: 60_000 });

    const first: LearningEvent = {
      ...meta('2', '2026-12-07T10:05:00.000Z', 'pc-1'),
      kind: 'production_feedback',
      payload: { submissionId: submission.eventId, feedback: feedback('I dag cykler jeg.') },
    };
    const later: LearningEvent = {
      ...meta('3', '2026-12-07T10:06:00.000Z'),
      kind: 'production_feedback',
      payload: { submissionId: submission.eventId, feedback: { ...feedback('I dag cykler jeg!'), provider: 'anthropic' } },
    };
    // Replay order does not matter; the latest correction wins.
    const ready = projectLearnerState([later, submission, first], undefined, new Date('2026-12-07T12:00:00Z'));
    expect(ready.productionSubmissions[0]!.status).toBe('ready');
    expect(ready.productionSubmissions[0]!.feedback?.provider).toBe('anthropic');
  });

  test('legacy submissions with plain-text feedback count as corrected', () => {
    const legacy: LearningEvent = {
      ...meta('4', '2026-12-05T10:00:00.000Z'),
      kind: 'production_submission',
      payload: { prompt: 'p', responseText: 'Hej', durationMs: 90_000, feedbackText: 'Hej — bien' },
    };
    expect(projectLearnerState([legacy]).productionSubmissions[0]!.status).toBe('ready');
  });

  test('learner glosses for words outside the lexicon are projected, newest first', () => {
    const events: LearningEvent[] = [
      { ...meta('5', '2026-12-07T10:00:00.000Z'), kind: 'node_annotated', payload: { nodeId: 'da:raw:elsker', display: 'elsker', glossEs: 'quiere' } },
      { ...meta('6', '2026-12-07T11:00:00.000Z'), kind: 'node_annotated', payload: { nodeId: 'da:raw:elsker', display: 'elsker', glossEs: 'ama' } },
      { ...meta('7', '2026-12-07T11:30:00.000Z'), kind: 'node_lookup', payload: { nodeId: 'da:raw:elsker', contentId: 'imp', addedToSrs: true } },
    ];
    const projection = projectLearnerState(events, undefined, new Date('2026-12-07T12:00:00Z'));
    expect(projection.customNodes.get('da:raw:elsker')).toEqual({ display: 'elsker', glossEs: 'ama' });
    expect(projection.nodes.get('da:raw:elsker')?.status).toBe('learning');
  });

  test('coverage ignores names and figures but counts unknown words', () => {
    const tokens: ContentToken[] = [
      { surface: 'Mette', isNonLexical: true },
      { surface: 'elsker', nodeId: 'da:raw:elsker' },
      { surface: '2024', isNonLexical: true },
      { surface: '.', isPunctuation: true },
    ];
    const content: ContentItem = {
      id: 'imp', languageId: 'da-DK', sourceType: 'imported_article', title: 't', subtitleEs: '', levelBand: 'A2',
      estimatedMinutes: 1, sentences: [{ id: 's1', idx: 0, text: 'Mette elsker 2024.', translationEs: '', tokens }],
    };
    const coverage = computeContentCoverage(content, projectLearnerState([]));
    expect(coverage).toMatchObject({ totalLexicalTokens: 1, unknownTokens: 1, knownPct: 0 });
  });

  test('reinforcement uses the corrected fragments, or the whole correction when no issue is listed', () => {
    const tokenize = (text: string): ContentToken[] =>
      text.split(/\s+/).filter(Boolean).map((word) => ({ surface: word, nodeId: `da:${word.toLowerCase()}` }));
    const issue = { kind: 'gender' as const, original: 'et kaffe', correction: 'en kaffe', noteEs: '' };
    expect(findReinforcementNodes(tokenize, 'Jeg vil have et kaffe', 'Jeg vil have en kaffe', [issue])).toEqual(['da:en', 'da:kaffe']);
    expect(findReinforcementNodes(tokenize, 'Hej', 'Hej', [])).toEqual([]);
    expect(findReinforcementNodes(tokenize, 'jeg bo', 'jeg bor', [])).toEqual(['da:jeg', 'da:bor']);
  });
});

describe('packages/core · sentence timings for imported recordings', () => {
  const sentences = ['Hej.', 'Jeg hedder Ana.', 'Tak!'].map((text, idx) => ({ id: `s${idx}`, idx, text, translationEs: '', tokens: [] }));

  test('estimates boundaries in proportion to sentence length', () => {
    const timed = estimateSentenceTimings(sentences, 20_000);
    expect(timed.map((s) => [s.startMs, s.endMs])).toEqual([[0, 3810], [3810, 16190], [16190, 20000]]);
  });

  test('uses tapped starts and spreads the rest of the recording after the last tap', () => {
    const timed = applySentenceStarts(sentences, [500, 2000], 20_000);
    expect(timed.map((s) => [s.startMs, s.endMs])).toEqual([[500, 2000], [2000, 15765], [15765, 20000]]);
    // Taps never go backwards or past the end of the recording.
    expect(applySentenceStarts(sentences, [900, 400, 30_000], 20_000).map((s) => s.startMs)).toEqual([900, 900, 20_000]);
  });
});
