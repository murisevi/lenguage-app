import { describe, expect, test } from 'bun:test';
import { buildShareableTask, parseObservation } from '../src/state/shareTask.ts';

describe('shareable task & tutor observation import (13.2)', () => {
  test('buildShareableTask outputs readable Markdown with embedded JSON block', () => {
    const md = buildShareableTask({
      taskId: 'da-exam-pd1-form',
      titleEs: 'Ficha de inscripción',
      promptEs: 'Completa la ficha en danés.',
      responseText: 'Jeg hedder Ana og bor i Nørrebro.',
      languageId: 'da-DK',
      createdAt: '2026-12-10T10:00:00.000Z',
    });
    expect(md).toContain('# Ficha de inscripción');
    expect(md).toContain('Jeg hedder Ana og bor i Nørrebro.');
    expect(md).toContain('"format": "klang-task-v1"');
    expect(md).toContain('"taskId": "da-exam-pd1-form"');
  });

  test('parseObservation reads fenced JSON, raw JSON, labeled text and fallback text', () => {
    const fenced = [
      'Buen trabajo:',
      '```json',
      '{"taskId":"da-exam-pd1-form","from":"Mette","noteEs":"Recuerda la inversión V2 tras om mandagen."}',
      '```',
    ].join('\n');
    expect(parseObservation(fenced)).toEqual({
      taskId: 'da-exam-pd1-form',
      from: 'Mette',
      noteEs: 'Recuerda la inversión V2 tras om mandagen.',
    });

    const raw = '{"taskId":"sub-1","from":"Sofie","noteEs":"Usa et hus en lugar de en hus."}';
    expect(parseObservation(raw)).toEqual({
      taskId: 'sub-1',
      from: 'Sofie',
      noteEs: 'Usa et hus en lugar de en hus.',
    });

    const labeled = 'Tarea: da-exam-pd1-notice\nDe: Profesor\nObservación: Muy claro el horario.';
    expect(parseObservation(labeled)).toEqual({
      taskId: 'da-exam-pd1-notice',
      from: 'Profesor',
      noteEs: 'Muy claro el horario.',
    });

    expect(parseObservation('Falta la coma antes de men.', 'sub-2', 'Tándem')).toEqual({
      taskId: 'sub-2',
      from: 'Tándem',
      noteEs: 'Falta la coma antes de men.',
    });

    expect(parseObservation('   ')).toBeNull();
  });
});
