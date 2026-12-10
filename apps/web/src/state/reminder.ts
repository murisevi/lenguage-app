function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function icsDate(date: Date): string {
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`;
}

/**
 * A daily calendar event with an alert at the chosen local time. Calendars on iPhone and PC import it,
 * so the reminder works without a notification server and can be silenced or removed there.
 */
export function buildReminderIcs(hour: number, minute: number, now: Date, appUrl = 'https://klang.local/'): string {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour, minute);
  if (start.getTime() <= now.getTime()) start.setDate(start.getDate() + 1);
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const local = `${icsDate(start)}T${pad(hour)}${pad(minute)}00`;
  const endMinutes = hour * 60 + minute + 20;
  const end = `${icsDate(start)}T${pad(Math.floor(endMinutes / 60) % 24)}${pad(endMinutes % 60)}00`;
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Klang//Recordatorio//ES',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:klang-recordatorio-${pad(hour)}${pad(minute)}@klang`,
    `DTSTAMP:${stamp}`,
    `DTSTART:${local}`,
    `DTEND:${endMinutes < 24 * 60 ? end : `${icsDate(start)}T235900`}`,
    'RRULE:FREQ=DAILY',
    'SUMMARY:Danés con Klang',
    `DESCRIPTION:Unos minutos de danés. Abre Klang: ${appUrl}`,
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    'DESCRIPTION:Danés con Klang',
    'TRIGGER:PT0M',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].join('\r\n');
}
