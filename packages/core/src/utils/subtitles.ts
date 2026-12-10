export interface SubtitleCue {
  startMs: number;
  endMs: number;
  text: string;
}

const TIMESTAMP_LINE =
  /^((?:\d{1,2}:)?\d{2}:\d{2}[.,]\d{1,3})\s*-->\s*((?:\d{1,2}:)?\d{2}:\d{2}[.,]\d{1,3})(?:\s+.*)?$/;

function parseTimestampMs(raw: string): number {
  const normalized = raw.trim().replace(',', '.');
  const [hms, frac = '0'] = normalized.split('.');
  const parts = hms!.split(':').map((p) => Number.parseInt(p, 10));
  if (parts.some((n) => !Number.isFinite(n))) return Number.NaN;
  const ms = Number.parseInt(frac.padEnd(3, '0').slice(0, 3), 10);
  if (parts.length === 3) {
    return ((parts[0]! * 3600 + parts[1]! * 60 + parts[2]!) * 1000) + ms;
  }
  if (parts.length === 2) {
    return ((parts[0]! * 60 + parts[1]!) * 1000) + ms;
  }
  return Number.NaN;
}

function cleanCueText(lines: readonly string[]): string {
  return lines
    .join(' ')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Parses SRT or WebVTT subtitles into timed text cues.
 * Returns an empty array if the input is not valid subtitle text.
 */
export function parseSubtitles(rawText: string): SubtitleCue[] {
  const normalized = rawText.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const blocks = normalized.split(/\n{2,}/);
  const cues: SubtitleCue[] = [];

  for (const block of blocks) {
    const lines = block
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
    if (lines.length === 0) continue;
    const head = lines[0]!;
    if (/^(?:WEBVTT|NOTE|STYLE|REGION)\b/i.test(head)) continue;

    let timingIdx = 0;
    if (!TIMESTAMP_LINE.test(lines[0]!) && lines.length >= 2 && TIMESTAMP_LINE.test(lines[1]!)) {
      timingIdx = 1;
    }
    const match = lines[timingIdx]!.match(TIMESTAMP_LINE);
    if (!match) continue;

    const startMs = parseTimestampMs(match[1]!);
    const endMs = parseTimestampMs(match[2]!);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) continue;

    const text = cleanCueText(lines.slice(timingIdx + 1));
    if (!text) continue;
    cues.push({ startMs, endMs, text });
  }

  return cues;
}
