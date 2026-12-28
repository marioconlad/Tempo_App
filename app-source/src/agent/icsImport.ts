/**
 * Reads .ics calendar files on this device. No model call, nothing leaves the computer.
 * Handles all-day and timed events, time zones (converted to Europe/Berlin), cancelled events,
 * EXDATE and simple recurrence (DAILY / WEEKLY / MONTHLY / YEARLY with INTERVAL, COUNT, UNTIL, BYDAY).
 */
export interface IcsEvent {
  uid: string;
  title: string;
  date: string; // YYYY-MM-DD in Europe/Berlin
  time: string | null; // HH:MM in Europe/Berlin, null for all-day
  durationMinutes: number | null;
  location: string;
  description: string;
  recurring: boolean;
}

export interface IcsParseResult {
  calendarName: string;
  events: IcsEvent[];
  notes: string[];
}

const BERLIN = 'Europe/Berlin';
const pad = (n: number) => String(n).padStart(2, '0');
const iso = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;

function partsInTz(ms: number, tz: string) {
  let fmt: Intl.DateTimeFormat;
  try {
    fmt = new Intl.DateTimeFormat('en-GB', {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    });
  } catch {
    fmt = new Intl.DateTimeFormat('en-GB', {
      timeZone: BERLIN, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    });
  }
  const o: Record<string, number> = {};
  fmt.formatToParts(new Date(ms)).forEach((p) => {
    if (p.type !== 'literal') o[p.type] = Number(p.value);
  });
  return { y: o.year, m: o.month, d: o.day, h: o.hour, mi: o.minute };
}

function tzOffsetMs(ms: number, tz: string) {
  const p = partsInTz(ms, tz);
  return Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi) - Math.floor(ms / 60000) * 60000;
}

function zonedToUtcMs(y: number, m: number, d: number, h: number, mi: number, tz: string) {
  const guess = Date.UTC(y, m - 1, d, h, mi);
  let utc = guess - tzOffsetMs(guess, tz);
  const off2 = tzOffsetMs(utc, tz);
  utc = guess - off2;
  return utc;
}

const unescapeText = (s: string) =>
  (s || '').replace(/\\n/gi, '\n').replace(/\\,/g, ',').replace(/\;/g, ';').replace(/\\\\/g, '\\').trim();

interface Prop {
  name: string;
  params: Record<string, string>;
  value: string;
}

function parseLine(line: string): Prop | null {
  const idx = (() => {
    let inQuote = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (c === '"') inQuote = !inQuote;
      else if (c === ':' && !inQuote) return i;
    }
    return -1;
  })();
  if (idx < 0) return null;
  const head = line.slice(0, idx).split(';');
  const params: Record<string, string> = {};
  head.slice(1).forEach((p) => {
    const eq = p.indexOf('=');
    if (eq > 0) params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1).replace(/^"|"$/g, '');
  });
  return { name: head[0].toUpperCase(), params, value: line.slice(idx + 1) };
}

interface Stamp {
  allDay: boolean;
  y: number; m: number; d: number; h: number; mi: number;
  tz: string | null; // null = floating (treated as Berlin), 'UTC' for Z
}

function parseStamp(p: Prop): Stamp | null {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?)?(Z)?$/.exec(p.value.trim());
  if (!m) return null;
  const allDay = p.params['VALUE'] === 'DATE' || m[4] === undefined;
  return {
    allDay,
    y: Number(m[1]), m: Number(m[2]), d: Number(m[3]),
    h: Number(m[4] || 0), mi: Number(m[5] || 0),
    tz: m[7] ? 'UTC' : p.params['TZID'] || null,
  };
}

function toBerlin(s: Stamp): { date: string; time: string | null; utcMs: number } {
  if (s.allDay) return { date: iso(s.y, s.m, s.d), time: null, utcMs: Date.UTC(s.y, s.m - 1, s.d) };
  const tz = s.tz || BERLIN;
  const utcMs = zonedToUtcMs(s.y, s.m, s.d, s.h, s.mi, tz);
  const p = partsInTz(utcMs, BERLIN);
  return { date: iso(p.y, p.m, p.d), time: `${pad(p.h)}:${pad(p.mi)}`, utcMs };
}

const DAY_CODES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

function addDays(y: number, m: number, d: number, n: number) {
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate() };
}

/** Wall-clock occurrence dates (in the event's own time zone) inside [from, to] */
function occurrences(start: Stamp, rrule: string, exdates: Set<string>, from: string, to: string): { y: number; m: number; d: number }[] {
  const r: Record<string, string> = {};
  rrule.split(';').forEach((kv) => {
    const [k, v] = kv.split('=');
    if (k) r[k.toUpperCase()] = v || '';
  });
  const freq = r.FREQ;
  const interval = Math.max(1, Number(r.INTERVAL || 1));
  const count = r.COUNT ? Number(r.COUNT) : Infinity;
  const until = r.UNTIL ? /^(\d{4})(\d{2})(\d{2})/.exec(r.UNTIL) : null;
  const untilIso = until ? iso(Number(until[1]), Number(until[2]), Number(until[3])) : '9999-12-31';
  const byday = (r.BYDAY || '')
    .split(',')
    .map((x) => x.replace(/^[+-]?\d+/, ''))
    .filter((x) => DAY_CODES.includes(x))
    .map((x) => DAY_CODES.indexOf(x));
  const out: { y: number; m: number; d: number }[] = [];
  let produced = 0;
  const startWd = new Date(Date.UTC(start.y, start.m - 1, start.d)).getUTCDay();

  const consider = (y: number, m: number, d: number) => {
    const key = iso(y, m, d);
    if (key < iso(start.y, start.m, start.d)) return true;
    if (key > untilIso || key > to || produced >= count) return false;
    produced++;
    if (key >= from && !exdates.has(key.replace(/-/g, ''))) out.push({ y, m, d });
    return true;
  };

  let guard = 0;
  if (freq === 'DAILY') {
    for (let k = 0; guard++ < 4000; k++) {
      const c = addDays(start.y, start.m, start.d, k * interval);
      if (!consider(c.y, c.m, c.d)) break;
    }
  } else if (freq === 'WEEKLY') {
    const days = byday.length ? [...byday].sort((a, b) => a - b) : [startWd];
    for (let w = 0; guard++ < 2000; w++) {
      let stop = false;
      for (const wd of days) {
        const offset = w * 7 * interval + (wd - startWd);
        const c = addDays(start.y, start.m, start.d, offset);
        if (!consider(c.y, c.m, c.d)) {
          stop = true;
          break;
        }
      }
      if (stop) break;
    }
  } else if (freq === 'MONTHLY' || freq === 'YEARLY') {
    const step = freq === 'MONTHLY' ? interval : interval * 12;
    for (let k = 0; guard++ < 600; k++) {
      const total = start.m - 1 + k * step;
      const y = start.y + Math.floor(total / 12);
      const m = (total % 12) + 1;
      const dim = new Date(Date.UTC(y, m, 0)).getUTCDate();
      if (start.d > dim) continue;
      if (!consider(y, m, start.d)) break;
    }
  } else {
    consider(start.y, start.m, start.d);
  }
  return out;
}

export function parseIcs(text: string, fromIso: string, toIso: string, maxEvents = 400): IcsParseResult {
  const notes: string[] = [];
  const lines = text.replace(/\r\n/g, '\n').replace(/\n[ \t]/g, '').split('\n');
  let calendarName = '';
  const events: IcsEvent[] = [];
  let cur: Prop[] | null = null;
  let skippedRecurring = 0;

  const finish = (props: Prop[]) => {
    const get = (n: string) => props.find((p) => p.name === n);
    const status = get('STATUS')?.value.trim().toUpperCase();
    if (status === 'CANCELLED') return;
    const dtStartProp = get('DTSTART');
    if (!dtStartProp) return;
    const start = parseStamp(dtStartProp);
    if (!start) return;
    const endProp = get('DTEND');
    const end = endProp ? parseStamp(endProp) : null;
    const title = unescapeText(get('SUMMARY')?.value || '') || 'Untitled event';
    const location = unescapeText(get('LOCATION')?.value || '');
    const description = unescapeText(get('DESCRIPTION')?.value || '').slice(0, 400);
    const uid = (get('UID')?.value || title).trim();
    const rrule = get('RRULE')?.value;
    const exdates = new Set<string>();
    props.filter((p) => p.name === 'EXDATE').forEach((p) =>
      p.value.split(',').forEach((v) => exdates.add(v.trim().slice(0, 8)))
    );

    const baseBerlin = toBerlin(start);
    const durationMinutes =
      !start.allDay && end && !end.allDay
        ? Math.max(0, Math.round((toBerlin(end).utcMs - baseBerlin.utcMs) / 60000)) || null
        : null;

    const push = (s: Stamp) => {
      const b = toBerlin(s);
      if (b.date < fromIso || b.date > toIso) return;
      events.push({ uid, title, date: b.date, time: b.time, durationMinutes, location, description, recurring: !!rrule });
    };

    if (rrule) {
      // expand in the event's own wall-clock, then convert each occurrence
      const occ = occurrences(start, rrule, exdates, '0000-01-01', toIso);
      let any = false;
      occ.forEach((o) => {
        any = true;
        push({ ...start, y: o.y, m: o.m, d: o.d });
      });
      if (!any) skippedRecurring++;
    } else {
      push(start);
    }
  };

  for (const line of lines) {
    if (line.startsWith('BEGIN:VEVENT')) cur = [];
    else if (line.startsWith('END:VEVENT')) {
      if (cur) finish(cur);
      cur = null;
    } else if (cur) {
      const p = parseLine(line);
      if (p) cur.push(p);
    } else if (line.startsWith('X-WR-CALNAME')) {
      const p = parseLine(line);
      if (p) calendarName = unescapeText(p.value);
    }
  }

  events.sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));
  if (events.length > maxEvents) {
    notes.push(`Calendar has ${events.length} events in range; only the first ${maxEvents} are shown.`);
    events.length = maxEvents;
  }
  if (skippedRecurring > 0) notes.push(`${skippedRecurring} recurring events have no occurrence in the selected range.`);
  return { calendarName, events, notes };
}
