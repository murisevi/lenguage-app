export interface ShareableTaskInput {
  taskId: string;
  titleEs: string;
  promptEs: string;
  responseText: string;
  languageId?: string;
  createdAt?: string;
}

export interface ParsedObservation {
  taskId: string;
  noteEs: string;
  from: string;
}

/**
 * Formats a learner's written or exam task as human-readable Markdown with an embedded JSON block
 * so a teacher or tandem partner can review it in any chat/email and reply with structured feedback.
 */
export function buildShareableTask(input: ShareableTaskInput): string {
  const payload = {
    format: 'klang-task-v1',
    taskId: input.taskId,
    languageId: input.languageId ?? 'da-DK',
    createdAt: input.createdAt ?? new Date().toISOString(),
    responseText: input.responseText.trim(),
  };

  const replyTemplate = {
    taskId: input.taskId,
    from: 'Nombre del profesor o tándem',
    noteEs: 'Escribe aquí tu observación o corrección',
  };

  return [
    `# ${input.titleEs}`,
    '',
    `**Consigna:** ${input.promptEs}`,
    '',
    '**Respuesta del alumno:**',
    '',
    input.responseText.trim(),
    '',
    '---',
    '_Puedes responder en texto normal o rellenando este bloque JSON para importarlo en Klang:_',
    '',
    '```json',
    JSON.stringify(payload, null, 2),
    '```',
    '',
    'Plantilla de respuesta:',
    '```json',
    JSON.stringify(replyTemplate, null, 2),
    '```',
  ].join('\n');
}

function tryParseJsonObservation(raw: string): ParsedObservation | null {
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return null;
    const taskId = typeof parsed.taskId === 'string' ? parsed.taskId.trim() : '';
    const noteEs = typeof parsed.noteEs === 'string'
      ? parsed.noteEs.trim()
      : typeof parsed.note === 'string'
        ? parsed.note.trim()
        : '';
    const from = typeof parsed.from === 'string' ? parsed.from.trim() : 'Profesor / tándem';
    if (!taskId || !noteEs) return null;
    return { taskId, noteEs, from: from || 'Profesor / tándem' };
  } catch {
    return null;
  }
}

/**
 * Parses a teacher/tandem observation pasted by the learner.
 * Accepts:
 *  1) A Markdown fenced ```json ... ``` block or raw JSON `{ taskId, noteEs, from }`.
 *  2) Labeled lines (`Tarea: ...`, `De: ...`, `Observación: ...`).
 *  3) Plain text when `fallbackTaskId` is provided.
 */
export function parseObservation(
  text: string,
  fallbackTaskId?: string,
  fallbackFrom = 'Profesor / tándem'
): ParsedObservation | null {
  const trimmed = text.trim();
  if (!trimmed) return null;

  // 1. Check fenced JSON blocks (take the last valid observation block if the whole export was quoted).
  const fencedMatches = [...trimmed.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)];
  for (let i = fencedMatches.length - 1; i >= 0; i -= 1) {
    const parsed = tryParseJsonObservation(fencedMatches[i]![1]!);
    if (parsed) return parsed;
  }

  // 2. Raw JSON object.
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    const parsed = tryParseJsonObservation(trimmed);
    if (parsed) return parsed;
  }

  // 3. Labeled plain text lines.
  const taskMatch = trimmed.match(/^(?:tarea|task|taskid)\s*:\s*(.+)$/im);
  const fromMatch = trimmed.match(/^(?:de|from|autor)\s*:\s*(.+)$/im);
  const noteMatch = trimmed.match(/^(?:observaci[oó]n|nota|note|comentario)\s*:\s*([\s\S]+)$/im);

  const taskId = taskMatch?.[1]?.trim() || fallbackTaskId?.trim() || '';
  const from = fromMatch?.[1]?.trim() || fallbackFrom;
  const noteEs = noteMatch?.[1]?.trim() || (fallbackTaskId ? trimmed : '');

  if (!taskId || !noteEs) return null;
  return { taskId, noteEs, from };
}
