import { Category, Task } from '../types';

export interface BacklogItem {
  id: string;
  title: string;
  categoryId: string;
  /** Position inside its category, 1 = take first */
  seq: number;
  /** Date window (inclusive) in which this item must be scheduled, e.g. its course session week */
  window?: { from: string; to: string };
  priority?: boolean;
  /** Date the item currently has, when it is already scheduled (replan and catch-up) */
  currentDate?: string;
}

/** Course categories whose leading number is the session (= calendar week) number. */
export const SESSION_CATEGORY_NAMES = ['ENT', 'EPS'];

const CODE_ALIASES: Record<string, string> = {
  ENT: 'ENT',
  ENTREPRENEURSHIP: 'ENT',
  EPS: 'EPS',
  'ENTREPRENEURIAL STRATEGY': 'EPS',
  BIDA: 'BIDA',
  COD: 'COD',
  CODING: 'COD',
  SPORT: 'SPORT',
  SPORTS: 'SPORT',
};
/** Short course code of a category, from its name (short or full) or its id (cat_ENT). Empty when it is not a known course. */
export const courseCode = (c: { id?: string; name?: string }): string => {
  const byName = CODE_ALIASES[String(c.name || '').toUpperCase().trim()];
  if (byName) return byName;
  return CODE_ALIASES[String(c.id || '').replace(/^cat_/i, '').toUpperCase().trim()] || '';
};
/** Session 6 starts on this Monday; every following session is one week later. */
export const SESSION_ANCHOR = { session: 6, monday: '2026-11-02' };
/** Max session items per category per day (one bulk, e.g. 6.1 to 6.10). */
export const SESSION_BULK_MAX = 10;

/** Deadlines are never moved by the agent: date-only items with high priority or titled "Deadline" */
export function isDeadlineLike(t: Task): boolean {
  return !t.dueTime && !!t.dueDate && (t.priority === 'high' || /^deadline\b/i.test(t.title || ''));
}

export const COURSE_CATEGORY_NAMES = ['ENT', 'EPS', 'BIDA', 'COD'];

export function addDaysIso(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

/**
 * Course calendar (Module 5): week 9 = Residency X plus the personal study week (23 Nov to 6 Dec),
 * so week 10 starts on 7 Dec. Other weeks are one week each.
 */
const SESSION_WINDOWS: Record<number, { from: string; to: string }> = {
  6: { from: '2026-11-02', to: '2026-11-08' },
  7: { from: '2026-11-09', to: '2026-11-15' },
  8: { from: '2026-11-16', to: '2026-11-22' },
  9: { from: '2026-11-23', to: '2026-12-06' },
  10: { from: '2026-12-07', to: '2026-12-13' },
};

export function sessionWindow(session: number): { from: string; to: string } {
  if (SESSION_WINDOWS[session]) return SESSION_WINDOWS[session];
  const from = addDaysIso(SESSION_ANCHOR.monday, (session - SESSION_ANCHOR.session) * 7);
  return { from, to: addDaysIso(from, 6) };
}

/** "6.10 Foo" -> [6, 10]; titles without leading numbering -> null */
export function numberingOf(title: string): number[] | null {
  const m = /^\s*(\d+(?:\.\d+)*)/.exec(title || '');
  return m ? m[1].split('.').map(Number) : null;
}

export function compareNumbering(a: number[], b: number[]): number {
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) {
    const x = a[i] ?? -1; // 6 comes before 6.1
    const y = b[i] ?? -1;
    if (x !== y) return x - y;
  }
  return 0;
}

/**
 * Open, undated, non-private items in the order they should be picked:
 * numbered titles first in numeric order (6.1, 6.2 ... 6.10), then the rest in the
 * app's manual order. Excludes wellbeing, MEN, goals and recurring habits.
 */
export function rankBacklog(
  tasks: Task[],
  categories: Category[] = [],
  targetSession?: number,
  perCategoryLimit = 40,
  request = '',
  excludeIds: Set<string> = new Set(),
  opts: { includeDated?: boolean; window?: { from: string; to: string }; onlyCategoryIds?: string[] } = {}
): BacklogItem[] {
  const sportIds = new Set(categories.filter((c) => courseCode(c) === 'SPORT').map((c) => c.id));
  const desc = DESC_RE.test(request || '');
  const pins = parsePins(request, categories);
  const pinnedMatch = (t: Task) => {
    const set = pins.get(t.categoryId);
    const n = numberingOf(t.title);
    return !!set && !!n && set.has(n.join('.'));
  };
  const sessionCats = new Set(
    categories.filter((c) => SESSION_CATEGORY_NAMES.includes(courseCode(c))).map((c) => c.id)
  );
  const open = tasks.filter((t) => {
    if (excludeIds.has(t.id)) return false;
    if (t.wellbeing) return false;
    const cat = String(t.categoryId || '').toUpperCase();
    if (cat === 'CAT_MEN' || cat === 'MEN') return false;
    if (sportIds.has(t.categoryId)) return false; // sport is planned by hand, never by the agent
    if (t.completed || t.status === 'completed') return false;
    if (t.itemType === 'goal') return false;
    if (t.frequency && t.frequency !== 'once') return false;
    // Categories with explicit picks: only those items, even if already dated (so they can be moved)
    if (pins.has(t.categoryId)) return pinnedMatch(t);
    if (opts.onlyCategoryIds && !opts.onlyCategoryIds.includes(t.categoryId)) return false;
    if (isDeadlineLike(t)) return false;
    if (opts.includeDated) {
      // replan: undated items plus items already dated inside the window
      if (sessionCats.has(t.categoryId) && targetSession !== undefined) return true; // numbered items go to their own week, wherever they sit now
      return !t.dueDate || !opts.window || (t.dueDate >= opts.window.from && t.dueDate <= opts.window.to);
    }
    return !t.dueDate;
  });

  const byCat = new Map<string, Task[]>();
  open.forEach((t) => {
    const l = byCat.get(t.categoryId) || [];
    l.push(t);
    byCat.set(t.categoryId, l);
  });

  const out: BacklogItem[] = [];
  byCat.forEach((list, categoryId) => {
    const sorted = [...list].sort((a, b) => {
      const na = numberingOf(a.title);
      const nb = numberingOf(b.title);
      if (na && nb) return desc ? compareNumbering(nb, na) : compareNumbering(na, nb);
      if (na) return -1;
      if (nb) return 1;
      return (a.order ?? 0) - (b.order ?? 0) || a.title.localeCompare(b.title);
    });
    const isSession = sessionCats.has(categoryId);
    // ENT/EPS: only the items of the target session (earlier or later sessions are left alone)
    const pool =
      isSession && targetSession !== undefined
        ? sorted.filter((t) => numberingOf(t.title)?.[0] === targetSession)
        : sorted;
    pool.slice(0, perCategoryLimit).forEach((t, i) => {
      const num = numberingOf(t.title);
      out.push({
        id: t.id,
        title: t.title,
        categoryId,
        seq: i + 1,
        priority: isSession,
        window: isSession && num ? sessionWindow(num[0]) : undefined,
        currentDate: t.dueDate || undefined,
      });
    });
  });
  return out;
}

export function daysBetween(a: string, b: string): number {
  const [ya, ma, da] = a.split('-').map(Number);
  const [yb, mb, db] = b.split('-').map(Number);
  return Math.round((Date.UTC(yb, mb - 1, db) - Date.UTC(ya, ma - 1, da)) / 86400000);
}

/**
 * All sessions named in the request: "weeks 6, 7, 8, 9, 10", "weeks 6 to 10", "week 7".
 * Falls back to the single session from targetSessionFor.
 */
export function targetSessionsFor(request: string, todayIso: string): number[] {
  const m = /\b(?:weeks?|sessions?)\s*((?:\d{1,2}\s*(?:,|and|&|\+|to|-|–|—)?\s*)+)/i.exec(request || '');
  if (m) {
    const body = m[1];
    const range = /(\d{1,2})\s*(?:to|-|–|—)\s*(\d{1,2})/.exec(body);
    if (range) {
      const a = Number(range[1]);
      const b = Number(range[2]);
      if (b >= a && b - a <= 12) return Array.from({ length: b - a + 1 }, (_, i) => a + i);
    }
    const nums = Array.from(new Set((body.match(/\d{1,2}/g) || []).map(Number)));
    if (nums.length) return nums.sort((x, y) => x - y);
  }
  return [targetSessionFor(request, todayIso)];
}

/**
 * Which session (= course week) the request is about.
 * "week 7" / "session 7" wins; "next week" is the session after the current one; default is the current week.
 */
export function targetSessionFor(request: string, todayIso: string): number {
  const m = /(?:week|session)\s*(\d{1,2})\b/i.exec(request || '');
  if (m) return Number(m[1]);
  // "tasks beginning with 6x", "6.x items"
  const x = /\b(\d{1,2})\s*\.?\s*x\b/i.exec(request || '') || /\b(?:begin(?:ning|s)?|start(?:ing|s)?)\s+with\s+(\d{1,2})\b/i.exec(request || '');
  if (x) return Number(x[1]);
  const weeksSince = Math.floor(daysBetween(SESSION_ANCHOR.monday, todayIso) / 7);
  return SESSION_ANCHOR.session + weeksSince + (/next week/i.test(request || '') ? 1 : 0);
}

/**
 * Explicit picks in the request, e.g. "BIDA 7" or "COD 2". Only for non-session categories
 * (ENT/EPS are driven by the session week). Returns categoryId -> numbering strings ("7", "6.2").
 */
export function parsePins(request: string, categories: Category[], includeSession = false): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  // name followed by one or more numbers: "BIDA 7", "BIDA 6, 8, 9 and 10"
  const re = /\b([A-Za-z]{2,10})\s*(\d+(?:\.\d+)*(?:\s*(?:,|and|&|\+)\s*\d+(?:\.\d+)*)*)\b/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(request || ''))) {
    const name = m[1].toUpperCase();
    if (!includeSession && SESSION_CATEGORY_NAMES.includes(name)) continue;
    const cat = categories.find((c) => courseCode(c) === name || String(c.name).toUpperCase().trim() === name);
    if (!cat) continue;
    const set = out.get(cat.id) || new Set<string>();
    (m[2].match(/\d+(?:\.\d+)*/g) || []).forEach((n) => set.add(n));
    out.set(cat.id, set);
  }
  return out;
}

export const UNSCHEDULE_RE = /\b(unschedule|back to (the )?backlog|clear (the )?dates?)\b/i;

/**
 * Items to send back to the backlog for a request like "unschedule BIDA 6, 8, 9, 10" or "unschedule all BIDA".
 * Only dated, open, non-private items. Computed in code, no model involved.
 */
export function findUnscheduleTargets(request: string, tasks: Task[], categories: Category[]): Task[] {
  const pins = parsePins(request, categories, true);
  const namedCats = categories.filter((c) =>
    new RegExp(`\\b${String(c.name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(request || '')
  );
  return tasks.filter((t) => {
    if (!t.dueDate || t.wellbeing || t.completed || t.status === 'completed') return false;
    const cat = String(t.categoryId || '').toUpperCase();
    if (cat === 'CAT_MEN' || cat === 'MEN') return false;
    const set = pins.get(t.categoryId);
    if (set) {
      const n = numberingOf(t.title);
      return !!n && set.has(n.join('.'));
    }
    return namedCats.some((c) => c.id === t.categoryId);
  });
}

// ---------- Disruption (sick, accident, "I am out"), replan and catch-up ----------

const WD: Record<string, number> = {
  sunday: 0, sun: 0, monday: 1, mon: 1, tuesday: 2, tue: 2, tues: 2, wednesday: 3, wed: 3,
  thursday: 4, thu: 4, thur: 4, thurs: 4, friday: 5, fri: 5, saturday: 6, sat: 6,
};
const WD_RE = '(?:sunday|monday|tuesday|wednesday|thursday|friday|saturday|sun|mon|tues|tue|wed|thurs|thur|thu|fri|sat)';
const MONTHS: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5, jun: 6, june: 6,
  jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
};

function wdOf(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}
/** Next date on or after `from` that falls on weekday `wd` */
function nextWeekday(from: string, wd: number): string {
  return addDaysIso(from, (wd - wdOf(from) + 7) % 7);
}
function rangeDates(a: string, b: string): string[] {
  const out: string[] = [];
  for (let d = a, i = 0; d <= b && i < 60; d = addDaysIso(d, 1), i++) out.push(d);
  return out;
}

export const DISRUPTION_RE = new RegExp(
  `\\b(i'?m|i am|i'?ll be|will be|we'?re|am)\\s+(out|off|sick|ill|unwell|injured|unavailable|away)\\b|\\baccident\\b|\\b(sick|ill|unwell|injured)\\b|can'?t (work|study)|not available|\\b(out|off)\\s+(for|until|from|this week|next week|tomorrow|today|on|${WD_RE})\\b`,
  'i'
);
export const REPLAN_RE = /\b(replan|re-plan|reschedule|re-schedule|reshuffle|shuffle|shift|push|reorgani[sz]e|rearrange|reorder|re-order|organi[sz]e|move|moving|postpone|delay|defer|adjust|redo|redistribute|spread|bring forward|pull forward|update (my )?(schedule|plan)|change (my )?(schedule|plan))\b/i;
/** Asks for numbered items in reverse order, e.g. 6.10 first and 6.1 last */
export const DESC_RE = /\b(descending|reverse(d)?|backwards?|highest first|last to first|bottom.?up)\b/i;
export const CATCHUP_RE = /\b(catch.?up|overdue|missed|behind|backlog of missed)\b/i;

export function parseOneDate(text: string, todayIso: string): string | null {
  const t = text.trim().toLowerCase();
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
  if (m) return t;
  m = /^(\d{1,2})[./](\d{1,2})(?:[./](\d{2,4}))?$/.exec(t);
  if (m) {
    const y = m[3] ? (m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])) : Number(todayIso.slice(0, 4));
    return `${y}-${String(Number(m[2])).padStart(2, '0')}-${String(Number(m[1])).padStart(2, '0')}`;
  }
  m = new RegExp(`^(\\d{1,2})(?:st|nd|rd|th)?\\s+([a-z]+)$`).exec(t);
  if (m && MONTHS[m[2]]) return `${todayIso.slice(0, 4)}-${String(MONTHS[m[2]]).padStart(2, '0')}-${String(Number(m[1])).padStart(2, '0')}`;
  m = new RegExp(`^([a-z]+)\\s+(\\d{1,2})(?:st|nd|rd|th)?$`).exec(t);
  if (m && MONTHS[m[1]]) return `${todayIso.slice(0, 4)}-${String(MONTHS[m[1]]).padStart(2, '0')}-${String(Number(m[2])).padStart(2, '0')}`;
  if (WD[t] !== undefined) return nextWeekday(todayIso, WD[t]);
  if (t === 'today') return todayIso;
  if (t === 'tomorrow') return addDaysIso(todayIso, 1);
  return null;
}

/**
 * Days the user is not available, from phrases like "I'm out Tuesday to Thursday", "sick until Friday",
 * "out for 3 days", "off tomorrow", "out from Nov 4 to Nov 6", "out this week", "out next week".
 * Returns the dates (YYYY-MM-DD) or found=false when no day can be read.
 */
export function parseDaysOff(request: string, todayIso: string): { dates: string[]; found: boolean } {
  const r = (request || '').toLowerCase();
  const set = new Set<string>();
  const add = (list: string[]) => list.forEach((d) => d >= todayIso && set.add(d));

  const monday = (iso: string) => addDaysIso(iso, -((wdOf(iso) + 6) % 7));
  if (/\bnext week\b/.test(r)) add(rangeDates(addDaysIso(monday(todayIso), 7), addDaysIso(monday(todayIso), 13)));
  else if (/\b(this week|rest of the week)\b/.test(r)) add(rangeDates(todayIso, addDaysIso(monday(todayIso), 6)));

  let m = /\bfor\s+(\d{1,2})\s+days?\b/.exec(r);
  if (m) {
    const start = /\btomorrow\b/.test(r) ? addDaysIso(todayIso, 1) : todayIso;
    add(rangeDates(start, addDaysIso(start, Number(m[1]) - 1)));
  }

  m = new RegExp(`\\buntil\\s+(${WD_RE}|[\\d./-]+|[a-z]+\\s+\\d{1,2}|\\d{1,2}\\s+[a-z]+)`).exec(r);
  if (m) {
    const end = parseOneDate(m[1], todayIso);
    if (end) add(rangeDates(todayIso, end));
  }

  // weekday range: "tuesday to thursday", "tue-thu"
  const wr = new RegExp(`\\b(${WD_RE})\\s*(?:to|through|thru|-|–|until)\\s*(${WD_RE})\\b`).exec(r);
  if (wr) {
    const a = nextWeekday(todayIso, WD[wr[1]]);
    let b = nextWeekday(a, WD[wr[2]]);
    if (b < a) b = addDaysIso(b, 7);
    add(rangeDates(a, b));
  } else {
    // date range: "nov 4 to nov 6", "4.11 - 6.11"
    const dr = /([a-z]+\s+\d{1,2}|\d{1,2}\s+[a-z]+|\d{1,2}[./]\d{1,2}(?:[./]\d{2,4})?|\d{4}-\d{2}-\d{2})\s*(?:to|through|thru|-|–|until)\s*([a-z]+\s+\d{1,2}|\d{1,2}\s+[a-z]+|\d{1,2}[./]\d{1,2}(?:[./]\d{2,4})?|\d{4}-\d{2}-\d{2})/.exec(r);
    if (dr) {
      const a = parseOneDate(dr[1], todayIso);
      const b = parseOneDate(dr[2], todayIso);
      if (a && b && b >= a) add(rangeDates(a, b));
    }
  }

  if (set.size === 0) {
    // single days: "today", "tomorrow", weekdays, single dates
    if (/\btoday\b/.test(r)) set.add(todayIso);
    if (/\bday after tomorrow\b/.test(r)) set.add(addDaysIso(todayIso, 2));
    else if (/\btomorrow\b/.test(r)) set.add(addDaysIso(todayIso, 1));
    const wdRe = new RegExp(`\\b(${WD_RE})\\b`, 'g');
    let w: RegExpExecArray | null;
    while ((w = wdRe.exec(r))) set.add(nextWeekday(todayIso, WD[w[1]]));
    const dRe = /\b(\d{4}-\d{2}-\d{2}|\d{1,2}[./]\d{1,2}(?:[./]\d{2,4})?)\b/g;
    let x: RegExpExecArray | null;
    while ((x = dRe.exec(r))) {
      const d = parseOneDate(x[1], todayIso);
      if (d) set.add(d);
    }
  }
  const dates = Array.from(set).sort();
  return { dates, found: dates.length > 0 };
}

/** Sessions (course weeks) whose window overlaps [from, to] */
export function sessionsOverlapping(from: string, to: string): number[] {
  return Object.keys(SESSION_WINDOWS)
    .map(Number)
    .filter((n) => SESSION_WINDOWS[n].from <= to && SESSION_WINDOWS[n].to >= from)
    .sort((a, b) => a - b);
}

/** Window used to carry overdue items forward: today to this Sunday, or next Sunday when today is Fri to Sun */
export function catchUpWindow(todayIso: string): { from: string; to: string } {
  const toSunday = (7 - wdOf(todayIso)) % 7;
  let to = addDaysIso(todayIso, toSunday);
  if (toSunday < 2) to = addDaysIso(to, 7);
  return { from: todayIso, to };
}

/** Open, dated-in-the-past items (not deadlines, not sport) in the order they should be redone */
export function rankOverdue(
  tasks: Task[],
  categories: Category[],
  todayIso: string,
  win: { from: string; to: string },
  excludeIds: Set<string> = new Set(),
  onlyCategoryIds?: string[]
): BacklogItem[] {
  const sportIds = new Set(categories.filter((c) => courseCode(c) === 'SPORT').map((c) => c.id));
  const sessionCats = new Set(
    categories.filter((c) => SESSION_CATEGORY_NAMES.includes(courseCode(c))).map((c) => c.id)
  );
  const pool = tasks.filter((t) => {
    if (excludeIds.has(t.id) || t.wellbeing || t.completed || t.status === 'completed') return false;
    const cat = String(t.categoryId || '').toUpperCase();
    if (cat === 'CAT_MEN' || cat === 'MEN' || sportIds.has(t.categoryId)) return false;
    if (t.itemType === 'goal' || (t.frequency && t.frequency !== 'once')) return false;
    if (!t.dueDate || t.dueDate >= todayIso) return false;
    if (isDeadlineLike(t)) return false;
    if (onlyCategoryIds && !onlyCategoryIds.includes(t.categoryId)) return false;
    return true;
  });
  const byCat = new Map<string, Task[]>();
  pool.forEach((t) => byCat.set(t.categoryId, [...(byCat.get(t.categoryId) || []), t]));
  const out: BacklogItem[] = [];
  byCat.forEach((list, categoryId) => {
    const sorted = [...list].sort((a, b) => {
      const na = numberingOf(a.title);
      const nb = numberingOf(b.title);
      if (na && nb) return compareNumbering(na, nb);
      if (na) return -1;
      if (nb) return 1;
      return (a.dueDate || '').localeCompare(b.dueDate || '') || (a.order ?? 0) - (b.order ?? 0);
    });
    sorted.forEach((t, i) =>
      out.push({
        id: t.id,
        title: t.title,
        categoryId,
        seq: i + 1,
        priority: sessionCats.has(categoryId),
        window: sessionCats.has(categoryId) ? win : undefined,
        currentDate: t.dueDate,
      })
    );
  });
  return out;
}

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

/** Next 14 days as "Wednesday = 2026-11-04", so the model never has to compute a weekday. */
export function dateReference(todayIso: string): string {
  const [y, m, d] = todayIso.split('-').map(Number);
  const base = Date.UTC(y, m - 1, d);
  const rows: string[] = [];
  for (let i = 0; i < 14; i++) {
    const dt = new Date(base + i * 86400000);
    const iso = dt.toISOString().slice(0, 10);
    const label = i === 0 ? 'today' : i === 1 ? 'tomorrow' : '';
    rows.push(`${label ? label + ' / ' : ''}${WEEKDAYS[dt.getUTCDay()]} = ${iso}`);
  }
  return rows.join('; ');
}

/** "Move ... to Wednesday", "set up ... for today": the request names the target date itself. */
export const EXPLICIT_MOVE_RE = new RegExp(
  `\\b(move|moving|put|set up|setup|schedule|plan|bring|push|shift)\\b[\\s\\S]*\\b(to|on|for)\\s+(today|tomorrow|${WD_RE}|\\d{1,2}[./]\\d{1,2}|\\d{4}-\\d{2}-\\d{2}|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\s+\\d{1,2}|\\d{1,2}(?:st|nd|rd|th)?\\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec))`,
  'i'
);

export const DUPLICATE_RE = /\b(duplicates?|duplicated|dupes?|dedup(e|licate)?|double(d)? (items?|entries|tasks?))\b/i;

const normTitle = (t: string) =>
  (t || '')
    .toLowerCase()
    .replace(/^(assignment|read|reading)\s*:\s*/i, '')
    .replace(/[^\p{L}\p{N}.]+/gu, ' ')
    .trim();

export interface DuplicateGroup {
  keep: Task;
  remove: Task[];
}

/**
 * Duplicates = same category and same normalised title. Session items (title starts with a number such as 6.2)
 * are duplicates whatever their date; other items only when the date is the same too.
 * The copy to keep: completed first, then dated, then the oldest.
 */
export function findDuplicates(tasks: Task[], categories: Category[], request: string): DuplicateGroup[] {
  const named = categories
    .filter((c) => {
      const words = [String(c.name), courseCode(c)].filter(Boolean).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
      return new RegExp(`\\b(${words})\\b`, 'i').test(request || '');
    })
    .map((c) => c.id);
  const longNames: [RegExp, string][] = [
    [/entrepreneurial\s+strateg|entr\.?\s+strateg/i, 'EPS'],
    [/entrepreneurship/i, 'ENT'],
  ];
  longNames.forEach(([re, code]) => {
    if (re.test(request || '')) categories.filter((c) => courseCode(c) === code).forEach((c) => named.includes(c.id) || named.push(c.id));
  });
  const groups = new Map<string, Task[]>();
  tasks.forEach((t) => {
    if (t.categoryId === 'MEN' || (t as any).itemType === 'habit') return;
    if (named.length && !named.includes(t.categoryId)) return;
    const nt = normTitle(t.title);
    if (!nt) return;
    const numbered = /^\d+(\.\d+)*\b/.test(nt);
    const key = `${t.categoryId}|${nt}|${numbered ? '' : `${t.dueDate || ''}|${t.dueTime || ''}`}`;
    const arr = groups.get(key) || [];
    arr.push(t);
    groups.set(key, arr);
  });
  const out: DuplicateGroup[] = [];
  groups.forEach((arr) => {
    if (arr.length < 2) return;
    const sorted = [...arr].sort((a, b) => {
      if (Boolean(a.completed) !== Boolean(b.completed)) return a.completed ? -1 : 1;
      if (Boolean(a.dueDate) !== Boolean(b.dueDate)) return a.dueDate ? -1 : 1;
      return (a.createdAt || '').localeCompare(b.createdAt || '');
    });
    out.push({ keep: sorted[0], remove: sorted.slice(1) });
  });
  return out;
}

/** Categories named in a request by code, full name or common long name ("Entr. Strategy"). */
export function namedCategoryIds(categories: Category[], request: string): string[] {
  const out = categories
    .filter((c) => {
      const words = [String(c.name), courseCode(c)].filter(Boolean).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
      return new RegExp(`\\b(${words})\\b`, 'i').test(request || '');
    })
    .map((c) => c.id);
  const longNames: [RegExp, string][] = [
    [/entrepreneurial\s+strateg|entr\.?\s+strateg/i, 'EPS'],
    [/entrepreneurship/i, 'ENT'],
    [/business intelligence|data analytics/i, 'BIDA'],
    [/\bcoding\b|\bpython\b/i, 'COD'],
  ];
  longNames.forEach(([re, code]) => {
    if (re.test(request || '')) categories.filter((c) => courseCode(c) === code).forEach((c) => out.includes(c.id) || out.push(c.id));
  });
  return out;
}
