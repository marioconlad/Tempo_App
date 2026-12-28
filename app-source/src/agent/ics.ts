/**
 * Minimal iCalendar (.ics) export for items created by the agent.
 * - Stable UID per Tempo item id, so re-importing updates instead of duplicating (to be verified in Apple Calendar).
 * - Timed items use TZID=Europe/Berlin with a VTIMEZONE block, so local time is kept across DST.
 * - Items with only a date become all-day events.
 * - Wellbeing items are never exported.
 */
import { Task } from '../types';

const pad = (n: number) => String(n).padStart(2, '0');

function esc(text: string): string {
  return (text || '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

/** RFC 5545: lines max 75 octets, continuation lines start with a space. */
function fold(line: string): string {
  const out: string[] = [];
  let rest = line;
  while (rest.length > 74) {
    out.push(rest.slice(0, 74));
    rest = ' ' + rest.slice(74);
  }
  out.push(rest);
  return out.join('\r\n');
}

const compactDate = (d: string) => d.replace(/-/g, '');

function addMinutes(date: string, time: string, minutes: number): { date: string; time: string } {
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, hh, mm + minutes));
  return {
    date: `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`,
    time: `${pad(dt.getUTCHours())}:${pad(dt.getUTCMinutes())}`,
  };
}

function nextDay(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + 1));
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

const VTIMEZONE_BERLIN = [
  'BEGIN:VTIMEZONE',
  'TZID:Europe/Berlin',
  'BEGIN:DAYLIGHT',
  'TZOFFSETFROM:+0100',
  'TZOFFSETTO:+0200',
  'TZNAME:CEST',
  'DTSTART:19700329T020000',
  'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU',
  'END:DAYLIGHT',
  'BEGIN:STANDARD',
  'TZOFFSETFROM:+0200',
  'TZOFFSETTO:+0100',
  'TZNAME:CET',
  'DTSTART:19701025T030000',
  'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU',
  'END:STANDARD',
  'END:VTIMEZONE',
];

export function isAgentCreated(t: Task): boolean {
  return (t.description || '').startsWith('Created by agent');
}

export function buildIcs(tasks: Task[]): { ics: string; count: number } {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Tempo//Agent export//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    ...VTIMEZONE_BERLIN,
  ];

  let count = 0;
  for (const t of tasks) {
    if (t.wellbeing || !t.dueDate) continue;
    count++;
    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${t.id}@tempo.local`);
    lines.push(`DTSTAMP:${stamp}`);
    lines.push(`SEQUENCE:${Math.floor(Date.parse(t.updatedAt || t.createdAt) / 1000) || 0}`);
    if (t.dueTime) {
      const dur = t.duration && t.duration > 0 ? t.duration : 60;
      const end = addMinutes(t.dueDate, t.dueTime, dur);
      lines.push(`DTSTART;TZID=Europe/Berlin:${compactDate(t.dueDate)}T${t.dueTime.replace(':', '')}00`);
      lines.push(`DTEND;TZID=Europe/Berlin:${compactDate(end.date)}T${end.time.replace(':', '')}00`);
    } else {
      lines.push(`DTSTART;VALUE=DATE:${compactDate(t.dueDate)}`);
      lines.push(`DTEND;VALUE=DATE:${compactDate(nextDay(t.dueDate))}`);
    }
    lines.push(`SUMMARY:${esc(t.title)}`);
    if (t.description) lines.push(`DESCRIPTION:${esc(t.description)}`);
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');

  return { ics: lines.map(fold).join('\r\n') + '\r\n', count };
}

export function downloadIcs(tasks: Task[]): number {
  const { ics, count } = buildIcs(tasks);
  if (count === 0) return 0;
  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `tempo-agent-${new Date().toISOString().split('T')[0]}.ics`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return count;
}
