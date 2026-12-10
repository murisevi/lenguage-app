import { describe, expect, test } from 'bun:test';
import { buildReminderIcs } from '../src/state/reminder.ts';

describe('calendar reminder (5.1)', () => {
  test('daily event at the chosen local time, starting tomorrow if the time has passed', () => {
    const ics = buildReminderIcs(19, 30, new Date(2026, 11, 10, 20, 0));
    expect(ics).toContain('\r\nDTSTART:20261211T193000\r\n');
    expect(ics).toContain('\r\nDTEND:20261211T195000\r\n');
    expect(ics).toContain('\r\nRRULE:FREQ=DAILY\r\n');
    expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
    expect(ics.trimEnd().endsWith('END:VCALENDAR')).toBe(true);
    expect(buildReminderIcs(21, 0, new Date(2026, 11, 10, 20, 0))).toContain('DTSTART:20261210T210000');
  });
});
