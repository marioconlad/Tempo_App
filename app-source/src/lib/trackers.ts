import { SPORT_DONE_RE, SPORT_RE } from './sportWords';
import { useEffect, useState } from 'react';
import { formatLocalDate } from './streak';
import { notificationService } from './notifications';
import { isVacationDay, isVacationNow, setVacationNow } from './vacation';

/**
 * Performance trackers: simple daily counters (job applications, sport, anything).
 * Stored only in this browser's localStorage. Not synced.
 */
export interface Tracker {
  id: string;
  name: string;
  color: string;
  daily: number; // daily target
  weekly: number; // weekly target (0 = none)
  remindAt: string; // 'HH:MM' or '' for no reminder
  question: string; // the one-tap question
  match: string; // regex source the agent uses to recognise this tracker in a sentence
  vacations?: { from: string; to?: string }[]; // days off: no reminders, goal scaled down, streak paused
  every?: number; // every N days (2 = every other day), counted from `from`
  from?: string; // first day of an every-N cadence (YYYY-MM-DD)
  minutes?: number; // time one tick logs to the Report (0/missing = counts only)
  categoryId?: string; // project the logged time belongs to
  wellbeing?: boolean; // counts for Mind
  notes?: string;
  hidden?: boolean; // taken off the weekly counter, data kept
  habit?: boolean; // created in the repeating-item window
  days?: number[]; // repeat days, Monday = 0 … Sunday = 6. Missing = every day. Other days stay empty and untapped-by-design
}
export interface TrackerEntry {
  id: string;
  date: string;
  text: string;
}
interface State {
  trackers: Tracker[];
  entries: Record<string, TrackerEntry[]>; // trackerId -> what was applied for / done
  counts: Record<string, Record<string, number>>; // trackerId -> date -> n
  skips: Record<string, string[]>; // trackerId -> dates answered "not today"
}

export const TRACKERS_KEY = 'tempo_trackers_v1';
const EVT = 'tempo-trackers-changed';

export const DEFAULT_TRACKERS: Tracker[] = [
  { id: 'trk_jobs', name: 'Jobs', color: '#F5A03B', daily: 0, weekly: 5, remindAt: '18:00', question: 'Did you apply for a job today?', match: 'appl(y|ied|ication)|\\bjobs?\\b|\\bpositions?\\b' },
  { id: 'trk_sport', name: 'Sport', color: '#30D158', daily: 0, weekly: 3, remindAt: '19:00', question: 'Did you train today?', match: 'workout|work(ed)? out|train(ed|ing)?|\\bgym\\b|\\bran\\b|\\brun\\b|swim|swam|\\bpool\\b|cycl|\\bsport|\\bsession' },
];

const empty = (): State => ({ trackers: DEFAULT_TRACKERS, entries: {}, counts: {}, skips: {} });

export const loadTrackers = (): State => {
  try {
    const v = JSON.parse(localStorage.getItem(TRACKERS_KEY) || 'null');
    if (!v || typeof v !== 'object') return empty();
    return {
      trackers: Array.isArray(v.trackers) ? v.trackers.filter((t: any) => t && t.id) : DEFAULT_TRACKERS,
      entries: v.entries && typeof v.entries === 'object' ? v.entries : {},
      counts: v.counts && typeof v.counts === 'object' ? v.counts : {},
      skips: v.skips && typeof v.skips === 'object' ? v.skips : {},
    };
  } catch {
    return empty();
  }
};
const save = (s: State) => {
  try {
    localStorage.setItem(TRACKERS_KEY, JSON.stringify(s));
  } catch {
    // ignore
  }
  window.dispatchEvent(new Event(EVT));
};

export const countOn = (s: State, id: string, date: string) => s.counts[id]?.[date] || 0;

/** Repeating items only: hides empty rows that were made from a project (nothing is deleted). */
export const shownTrackers = (s: State) =>
  s.trackers.filter((t) => !t.hidden && (t.habit || Object.keys(s.counts[t.id] || {}).length > 0 || (s.entries[t.id] || []).length > 0));

export const addCount = (id: string, date: string, delta: number) => {
  const s = loadTrackers();
  const cur = countOn(s, id, date);
  const next = Math.max(0, cur + delta);
  s.counts[id] = { ...(s.counts[id] || {}), [date]: next };
  if (next === 0) delete s.counts[id][date];
  // a real entry clears an earlier "not today"
  if (next > 0 && s.skips[id]) s.skips[id] = s.skips[id].filter((d) => d !== date);
  save(s);
  return next;
};
/** Logs one item with a note ("Siemens, Business Analyst") and counts it. */
export const addEntry = (id: string, date: string, text: string) => {
  const clean = text.trim().slice(0, 120);
  if (!clean) return false;
  const s = loadTrackers();
  s.entries[id] = [...(s.entries[id] || []), { id: 'e_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), date, text: clean }];
  s.counts[id] = { ...(s.counts[id] || {}), [date]: countOn(s, id, date) + 1 };
  if (s.skips[id]) s.skips[id] = s.skips[id].filter((d) => d !== date);
  save(s);
  return true;
};
export const removeEntry = (id: string, entryId: string) => {
  const s = loadTrackers();
  const e = (s.entries[id] || []).find((x) => x.id === entryId);
  if (!e) return;
  s.entries[id] = s.entries[id].filter((x) => x.id !== entryId);
  const next = Math.max(0, countOn(s, id, e.date) - 1);
  s.counts[id] = { ...(s.counts[id] || {}) };
  if (next === 0) delete s.counts[id][e.date];
  else s.counts[id][e.date] = next;
  save(s);
};
export const setSkip = (id: string, date: string, on: boolean) => {
  const s = loadTrackers();
  const list = (s.skips[id] || []).filter((d) => d !== date);
  s.skips[id] = on ? [...list, date] : list;
  save(s);
};
export const updateTracker = (id: string, patch: Partial<Tracker>) => {
  const s = loadTrackers();
  s.trackers = s.trackers.map((t) => (t.id === id ? { ...t, ...patch } : t));
  save(s);
};
export const addTracker = (name: string, color: string) => {
  const clean = name.trim().slice(0, 20);
  if (!clean) return;
  const s = loadTrackers();
  const esc = clean.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  s.trackers = [...s.trackers, { id: 'trk_' + Date.now().toString(36), name: clean, color, daily: 0, weekly: 0, remindAt: '', question: `Did you do "${clean}" today?`, match: esc }];
  save(s);
};
/** Create or change a repeating daily habit (the window on Home). */
export const saveHabit = (h: { id?: string; name: string; color: string; days: number[]; remindAt: string; every?: number; from?: string; perWeek?: number; noGoal?: boolean; minutes?: number; categoryId?: string }): string | undefined => {
  const name = h.name.trim().slice(0, 24);
  if (!name) return undefined;
  let outId = h.id;
  const days = [...new Set(h.days)].filter((d) => d >= 0 && d <= 6).sort();
  const every = days.length === 0 || days.length === 7;
  const s = loadTrackers();
  const P = h.perWeek && h.perWeek > 0 && h.perWeek < 7 ? Math.round(h.perWeek) : 0;
  const N = !P && h.every && h.every > 1 ? Math.min(30, Math.round(h.every)) : 0;
  const patch = { habit: true, minutes: h.minutes && h.minutes > 0 ? Math.round(h.minutes) : undefined, categoryId: h.categoryId, name, color: h.color, remindAt: h.remindAt, every: N || undefined, from: N ? h.from || formatLocalDate(new Date()) : undefined, days: N || P || every ? undefined : days, weekly: h.noGoal ? 0 : P ? P : N ? Math.max(1, Math.round(7 / N)) : every ? 7 : days.length, question: `Did you do "${name}" today?` };
  if (h.id && s.trackers.some((t) => t.id === h.id)) s.trackers = s.trackers.map((t) => (t.id === h.id ? { ...t, ...patch } : t));
  else {
    const esc = name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    outId = 'trk_' + Date.now().toString(36);
    s.trackers = [...s.trackers, { id: outId, daily: 0, match: esc, ...patch }];
  }
  save(s);
  return outId;
};
/** Is this habit planned for that date? (no days set = every day) */
export const scheduledOn = (t: Tracker, date: string) => {
  if (t.every && t.every > 1) {
    const a = new Date((t.from || date) + 'T12:00:00').getTime(), b = new Date(date + 'T12:00:00').getTime();
    return Math.round((b - a) / 86400000) % t.every === 0;
  }
  return scheduledOnWeek(t, date);
};
const scheduledOnWeek = (t: Tracker, date: string) => !t.days || t.days.length === 0 || t.days.includes((new Date(date + 'T12:00:00').getDay() + 6) % 7);

export const deleteTracker = (id: string) => {
  const s = loadTrackers();
  s.trackers = s.trackers.filter((t) => t.id !== id);
  delete s.counts[id];
  delete s.skips[id];
  delete s.entries[id];
  save(s);
};
export const replaceTrackers = (raw: any) => {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.trackers)) return;
  save({ trackers: raw.trackers, entries: raw.entries || {}, counts: raw.counts || {}, skips: raw.skips || {} });
};

export function useTrackers() {
  const [s, setS] = useState(loadTrackers);
  useEffect(() => {
    const f = () => setS(loadTrackers());
    window.addEventListener(EVT, f);
    return () => window.removeEventListener(EVT, f);
  }, []);
  return s;
}

// ---- derived numbers ---------------------------------------------------------
const shift = (iso: string, n: number) => {
  const d = new Date(iso + 'T12:00:00');
  d.setDate(d.getDate() + n);
  return formatLocalDate(d);
};
export const weekDates = (date: string) => {
  const wd = (new Date(date + 'T12:00:00').getDay() + 6) % 7;
  const mon = shift(date, -wd);
  return Array.from({ length: 7 }, (_, i) => shift(mon, i));
};
export const weekTotal = (s: State, id: string, date: string) => weekDates(date).reduce((n, d) => n + countOn(s, id, d), 0);
/** Consecutive days with at least one entry, counting back from today (or yesterday if today is still empty). */
export const streak = (s: State, id: string, today: string) => {
  const t = s.trackers.find((x) => x.id === id);
  const off = (d: string) => onVacation(t, d);
  let d = countOn(s, id, today) > 0 || off(today) ? today : shift(today, -1);
  let n = 0;
  for (let guard = 0; guard < 2000; guard++) {
    if (countOn(s, id, d) > 0) n++;
    else if (!off(d)) break; // vacation days without entries pause the streak instead of breaking it
    d = shift(d, -1);
  }
  return n;
};
// ---- vacation (one app-wide switch, see lib/vacation.ts) ------------------------
export const onVacation = (_t: Tracker | undefined, date: string) => isVacationDay(date);
export const isOnVacationNow = (_t?: Tracker) => isVacationNow();
export const setVacation = (_id: string, on: boolean, today: string) => setVacationNow(on, today);
/** Weekly goal minus the share of the week spent on vacation (rounded up, 0 if the whole week is off). */
export const weeklyGoal = (t: Tracker, date: string) => {
  if (!t.weekly) return 0;
  const sched = weekDates(date).filter((d) => scheduledOn(t, d));
  const active = sched.filter((d) => !onVacation(t, d)).length;
  return t.days?.length || t.every ? active : Math.ceil((t.weekly * active) / 7);
};

export const markersOn = (s: State, date: string) =>
  s.trackers.map((t) => ({ tracker: t, count: countOn(s, t.id, date) })).filter((m) => m.count > 0);

// ---- agent: code-handled intent (no model call) ------------------------------
const WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const LOG_RE = /\b(applied|submitted|sent|trained|worked out|ran|swam|cycled|did|done|completed|finished|went|logged|played|hit|had|lifted|jogged|biked|rode|hiked|walked|rowed|climbed|bouldered|boxed|skied|surfed|stretched|exercised|attended)\b/i;
const STATUS_RE = /\b(how (am i|many|are)|did i|have i|status|progress|streak|so far|this week|today)\b/i;
const NOT_LOG_RE = /\b(add|create|remind|schedule|plan|tomorrow|next|every|delete|remove|move|reschedule)\b/i;

export type TrackerIntent = { kind: 'log'; tracker: Tracker; n: number; date: string; note?: string } | { kind: 'status'; tracker: Tracker | null };

/** A sport habit (named Sport, Training, Gym, Fitness…) recognises every sport word, not only its own list. */
const isSportTracker = (t: Tracker) => t.id === 'trk_sport' || /sport|train|gym|fitness|exercise|workout/i.test(t.name);
export const trackerMatches = (t: Tracker, p: string): boolean => {
  if (isSportTracker(t) && SPORT_RE.test(p)) return true;
  try {
    return new RegExp(t.match, 'i').test(p) || new RegExp('\\b' + t.name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i').test(p);
  } catch {
    return false;
  }
};

export function parseTrackerIntent(prompt: string, trackers: Tracker[], todayIso: string): TrackerIntent | null {
  const p = prompt.trim();
  const hit = trackers.filter((t) => trackerMatches(t, p));
  if (hit.length === 0) return null;
  // logging: first person past tense, and not a request to create or move tasks
  const done = LOG_RE.test(p) || SPORT_DONE_RE.test(p);
  // "went to the gym", "played padel this morning": first person is implied, a sport word plus a done-verb is enough
  const firstPerson = /\b(i|i've|ive|i'm|just|today|yesterday|this (morning|afternoon|evening)|tonight|earlier)\b/i.test(p) || SPORT_DONE_RE.test(p) || /^(applied|trained|ran|swam)/i.test(p);
  if (done && !NOT_LOG_RE.test(p) && !/\?\s*$/.test(p) && firstPerson) {
    const t = hit[0];
    const m = p.match(/\b(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:more\s+|new\s+)?(jobs?|applications?|positions?|roles?|workouts?|sessions?|trainings?|times?)\b/i) || p.match(/\b(?:applied|submitted|sent)\s+(?:to|for)\s+(\d{1,2}|one|two|three|four|five)\b/i);
    const raw = m ? m[1].toLowerCase() : '1';
    const n = Math.min(20, Math.max(1, WORDS[raw] ?? (parseInt(raw, 10) || 1)));
    const nm = n === 1 ? p.match(/\b(?:applied|submitted|sent)\s+(?:an?\s+application\s+)?(?:to|for|at)\s+(.+?)\s*(?:\b(?:today|yesterday)\b)?[.!]?$/i) : null;
    const note = nm && !/^(\d|one|two|three|four|five|a job|jobs?|positions?)\b/i.test(nm[1]) ? nm[1].trim() : undefined;
    return { kind: 'log', tracker: t, n, date: /\byesterday\b/i.test(p) ? shift(todayIso, -1) : todayIso, note };
  }
  // a status question only: never when the request asks to create, move or plan something ("… for today and create two sport events")
  const asks = /\?\s*$/.test(p) || /^(how|did|have|what|status|show|tell)\b/i.test(p) || /\b(status|progress|streak|so far)\b/i.test(p);
  if (STATUS_RE.test(p) && asks && !NOT_LOG_RE.test(p)) return { kind: 'status', tracker: hit.length === 1 ? hit[0] : null };
  return null;
}

export function trackerStatusText(s: State, today: string, only?: Tracker | null): string {
  const list = only ? [only] : s.trackers;
  return list
    .map((t) => {
      const c = countOn(s, t.id, today);
      const w = weekTotal(s, t.id, today);
      const k = streak(s, t.id, today);
      const g = weeklyGoal(t, today);
      return `${t.name}: ${w}${g ? ` of ${g}` : ''} this week (${c} today)${k ? `, ${k}-day streak` : ''}${onVacation(t, today) ? ', on vacation' : ''}.`;
    })
    .join(' ');
}

// ---- reminders (while the app is open) ----------------------------------------
const REM_KEY = 'tempo_tracker_reminded_v1';
export function checkTrackerReminders() {
  try {
    const now = new Date();
    const today = formatLocalDate(now);
    const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const s = loadTrackers();
    const done: Record<string, string> = JSON.parse(localStorage.getItem(REM_KEY) || '{}');
    let changed = false;
    s.trackers.forEach((t) => {
      if (!t.remindAt || hhmm < t.remindAt || done[t.id] === today) return;
      if (countOn(s, t.id, today) > 0 || (s.skips[t.id] || []).includes(today)) return;
      if (onVacation(t, today)) return; // vacation: no nagging
      if (!scheduledOn(t, today)) return; // not a day for this habit
      if (t.weekly > 0 && weekTotal(s, t.id, today) >= weeklyGoal(t, today)) return; // weekly goal already met
      notificationService.notify(t.name, t.question + ' Even one counts.');
      done[t.id] = today;
      changed = true;
    });
    if (changed) localStorage.setItem(REM_KEY, JSON.stringify(done));
  } catch {
    // never break the app for a reminder
  }
}
export function useTrackerReminders() {
  useEffect(() => {
    checkTrackerReminders();
    const id = window.setInterval(checkTrackerReminders, 60000);
    return () => window.clearInterval(id);
  }, []);
}

/**
 * When a time entry is about a habit ("yesterday I spent 90 min swimming", "2h on job applications, applied to 3"),
 * the weekly counter moves too. Sport-like habits count one session (or the number said); the jobs habit only
 * counts when applications are actually mentioned ("applied", "3 applications"), never for time alone.
 */
export function trackerBump(prompt: string, trackers: Tracker[], todayIso: string): { tracker: Tracker; n: number; date: string } | null {
  const p = prompt.trim();
  if (NOT_LOG_RE.test(p) && !/\b(yesterday|today|spent|did)\b/i.test(p)) return null;
  const t = trackers.find((x) => trackerMatches(x, p));
  if (!t) return null;
  const jobsLike = /job|appl/i.test(t.name) || t.id === 'trk_jobs';
  const countM =
    p.match(/\b(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:more\s+|new\s+)?(jobs?|applications?|positions?|roles?|workouts?|sessions?|trainings?|times?)\b/i) ||
    p.match(/\b(?:applied|submitted|sent)\s+(?:to|for)\s+(\d{1,2}|one|two|three|four|five)\b/i);
  if (jobsLike && !countM && !/\b(applied|submitted|sent (?:an? )?application)\b/i.test(p)) return null;
  const raw = countM ? countM[1].toLowerCase() : '1';
  const n = Math.min(20, Math.max(1, WORDS[raw] ?? (parseInt(raw, 10) || 1)));
  const iso = p.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  const date = /\byesterday\b/i.test(p) ? shift(todayIso, -1) : iso ? iso[1] : todayIso;
  return { tracker: t, n, date };
}

/** Days on which a Mind-flagged weekly-counter item was ticked (feeds Mind streak and points). */
export const wellbeingTickDates = (s: State): string[] =>
  s.trackers.filter((t) => t.wellbeing).flatMap((t) => Object.keys(s.counts[t.id] || {}).filter((d) => (s.counts[t.id][d] || 0) > 0));

/** Days with logged time that counts for Mind: logs in the Mind category, or linked to a Mind-flagged task (agent entries, log time). */
export const mindLogDates = (logs: { date: string; categoryId: string; taskId?: string; note?: string }[], tasks: { id: string; wellbeing?: boolean }[]): string[] => {
  const w = new Set(tasks.filter((t) => t.wellbeing).map((t) => t.id));
  return logs.filter((l) => !(l.note || '').startsWith('habit:') && ((l.taskId && w.has(l.taskId)) || /(^|_)MEN$/i.test(String(l.categoryId)))).map((l) => l.date);
};
