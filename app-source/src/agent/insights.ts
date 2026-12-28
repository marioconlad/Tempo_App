import { completionDate } from '../lib/timeUse';
import { isArchived } from '../lib/archive';
import { Task, Category, EffortLog } from '../types';
import {
  courseCode,
  isDeadlineLike,
  numberingOf,
  compareNumbering,
  addDaysIso,
  daysBetween,
  namedCategoryIds,
  parseOneDate,
  COURSE_CATEGORY_NAMES,
} from './backlog';
import type { ProposedChange, ProposedProblem } from './validator';

// ---------- intents (matched in code, no model call) ----------
export const SPARE_RE =
  /\b(spare|free|extra)\s+(an?\s+)?(hour|\d+\s*(?:min|minutes|hours?|h))\b|\bi (have|got)\s+(an?\s+|\d+\s*)?(hour|minutes?|mins?)\b|\bpick\b[^.]*\btasks?\b|\bmax(imum)?\s*\d+\s*(tasks?|items?)\b/i;
export const EASY_RE = /\b(tired|low energy|exhausted|drained|easy|easiest|light|quick wins?|lazy|not much energy)\b/i;
export const CHECKIN_RE =
  /(?:\b(spent|worked|studied|logged?|put in|invested|did|clocked|check.?in)\b[^.\n]*?(\d+(?:[.,]\d+)?\s*(?:h|hrs?|hours?|m|mins?|minutes?)\b|\d+h\d{2}\b|an hour|half an hour|a couple of hours)|^\s*(?:i\s+)?\d+(?:[.,]\d+)?\s*(?:h|hrs?|hours?|mins?|minutes?)\s+(?:on|for|of)\b)/i;
export const RISK_RE = /\b(at risk|risky|deadline risk|will i make|can i make|enough time|going to miss|miss(ing)? (the|my) deadline)\b/i;
export const LOAD_RE = /\b(how (long|much time)|workload|reading load|hours? (do i|will i|would i) need|time needed|how many hours)\b/i;
export const TIMESPENT_RE =
  /\b(how (much|many)( hours?| time)?\b[^.?\n]*\b(spen[dt]|put in|log(?:ged)?|work(?:ed)?|stud(?:y|ied)|invest(?:ed)?)|(time|hours?|effort) (spent|logged|invested|put in)|(my|the) (hours?|time) (this|last|so far|today|yesterday)|recap\b[^.?\n]*\b(hours?|time)|(hours?|time)\b[^.?\n]*\brecap)\b/i;
export const EXAM_RE = /\b(exam|final|test)\b/i;
export const NEGLECT_RE = /\b(neglect\w*|ignor(ed|ing)|falling behind|slipping|haven'?t (touched|worked|looked)|left behind)\b/i;
export const EFFORT_RE =
  /\b(where did (my|the) (effort|time)|which (project|course).*(most|focus)|focus\w*\s+(the )?most|most (effort|time|work)|spent (the )?most|effort (went|by))\b/i;
export const ONTRACK_RE = /\b(on track|how am i doing|where do i stand|am i behind|behind schedule|progress report)\b/i;
export const REVIEW_RE = /\b(weekly review|review (of )?(my|the) week|recap|week in review|summary of (my|the) week)\b/i;
export const DEADLINE_FIRST_RE =
  /\b(deadline.?first|work(ing)? backwards?( from)?|before (my |the )?(next )?deadlines?|around (my |the )?deadlines?)\b/i;

export type InsightKind = 'neglect' | 'effort' | 'ontrack' | 'review';
export function insightKind(prompt: string): InsightKind | null {
  if (REVIEW_RE.test(prompt)) return 'review';
  if (NEGLECT_RE.test(prompt)) return 'neglect';
  if (EFFORT_RE.test(prompt)) return 'effort';
  if (ONTRACK_RE.test(prompt)) return 'ontrack';
  return null;
}

export interface CodeResult {
  summary: string;
  problems: ProposedProblem[];
  changes: ProposedChange[];
  assumptions: string[];
  insight: boolean;
}

const LIGHT = /\b(introduction|intro|review|reflection|resources|recap|overview|summary|tools)\b/i;
const HEAVY = /\b(case|assignment|memo|group|project|presentation|exercise|analysis|deliverable|report|exam)\b/i;
/** 1 = light, 2 = normal, 3 = heavy. Logged time on the item overrides the title guess. */
function effortScore(t: Task, logs: EffortLog[]): number {
  const mins = logs.filter((l) => l.taskId === t.id).reduce((n, l) => n + l.minutes, 0);
  if (mins > 0) return mins <= 45 ? 1 : mins <= 120 ? 2 : 3;
  if (t.duration) return t.duration <= 45 ? 1 : t.duration <= 120 ? 2 : 3;
  return HEAVY.test(t.title || '') ? 3 : LIGHT.test(t.title || '') ? 1 : 2;
}
/** Average minutes per item for a category: from logged time, else a default (60) */
function avgMinutes(catId: string, logs: EffortLog[], fallback = 60): number {
  const byTask = new Map<string, number>();
  logs.filter((l) => l.categoryId === catId && l.taskId).forEach((l) => byTask.set(l.taskId!, (byTask.get(l.taskId!) || 0) + l.minutes));
  if (!byTask.size) return fallback;
  return Math.round(Array.from(byTask.values()).reduce((a, b) => a + b, 0) / byTask.size);
}
const hrs = (m: number) => {
  const h = Math.floor(m / 60);
  const r = Math.round(m % 60);
  return h === 0 ? `${r} min` : r === 0 ? `${h}h` : `${h}h ${r}m`;
};

const natural = (a: string, b: string) => (a || '').localeCompare(b || '', undefined, { numeric: true, sensitivity: 'base' });
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
const isMen = (t: Task) => String(t.categoryId || '').toUpperCase().includes('MEN') || Boolean((t as any).wellbeing);
const doneDate = (t: Task) => (t.completed ? completionDate(t) : '');
const isHabit = (t: Task) => t.itemType === 'habit' || (t.frequency && t.frequency !== 'once');

function activeCats(tasks: Task[], categories: Category[]) {
  return categories.filter((c) => !String(c.id).toUpperCase().includes('MEN') && c.name !== 'MEN');
}

// ---------- spare-time pick ----------
export function pickSpareTime(request: string, tasks: Task[], categories: Category[], todayIso: string, logs: EffortLog[] = []): CodeResult {
  const easy = EASY_RE.test(request);
  const nm = /(?:max(?:imum)?|up to|at most|pick|only)\s*(\d{1,2})\b/i.exec(request) || /\b(\d{1,2})\s+(?:\w+\s+)?(?:tasks?|items?)\b/i.exec(request);
  const limit = Math.min(Math.max(nm ? Number(nm[1]) : 5, 1), 15);
  let catIds = namedCategoryIds(categories, request);
  const scoped = catIds.length > 0;
  if (!scoped) catIds = categories.filter((c) => COURSE_CATEGORY_NAMES.includes(courseCode(c))).map((c) => c.id);
  const sportIds = new Set(categories.filter((c) => courseCode(c) === 'SPORT').map((c) => c.id));

  const rank = (t: Task) => (t.dueDate && t.dueDate < todayIso ? 0 : t.dueDate === todayIso ? 1 : 2);
  const perCat = catIds.map((id) =>
    tasks
      .filter((t) => t.categoryId === id && !t.completed && !isMen(t) && !isHabit(t) && t.itemType !== 'goal' && !sportIds.has(id))
      .filter((t) => !(isDeadlineLike(t) && t.dueDate && t.dueDate > todayIso))
      .filter((t) => !t.dueTime)
      .sort((a, b) => {
        if (easy && effortScore(a, logs) !== effortScore(b, logs)) return effortScore(a, logs) - effortScore(b, logs);
        if (rank(a) !== rank(b)) return rank(a) - rank(b);
        if (a.dueDate && b.dueDate && a.dueDate !== b.dueDate) return a.dueDate.localeCompare(b.dueDate);
        if (Boolean(a.dueDate) !== Boolean(b.dueDate)) return a.dueDate ? -1 : 1;
        const na = numberingOf(a.title);
        const nb = numberingOf(b.title);
        if (na && nb) return compareNumbering(na, nb);
        return natural(a.title, b.title);
      })
  );
  // round-robin across the named categories so each gets a fair share
  const picked: Task[] = [];
  for (let i = 0; picked.length < limit; i++) {
    let any = false;
    for (const list of perCat) {
      if (list[i] && picked.length < limit) {
        picked.push(list[i]);
        any = true;
      }
    }
    if (!any) break;
  }
  const catName = (id: string) => categories.find((c) => c.id === id)?.name || id;
  const changes: ProposedChange[] = picked
    .filter((t) => t.dueDate !== todayIso)
    .map((t) => ({
      op: 'update' as const,
      item_id: t.id,
      fields: { dueDate: todayIso },
      reason: `Spare-time pick (${catName(t.categoryId)}${t.dueDate ? `, was ${t.dueDate}` : ', was unscheduled'})`,
      source: 'request',
    }));
  const already = picked.length - changes.length;
  return {
    summary: picked.length
      ? `Picked ${plural(picked.length, 'task')} for your spare time: ${picked.map((t) => t.title).join('; ')}.${already ? ` ${already} already on today.` : ''}`
      : 'No open tasks found in those categories.',
    problems: [],
    changes,
    assumptions: [
      easy
        ? `Low-energy mode: lightest items first. Effort is a guess from the title (Introduction, Review, Reflection, Resources = light; Case, Assignment, Memo, Group, Project = heavy) or from time you logged on the item.`
        : `Overdue items come first, then items dated today, then the next in numbering order. Maximum ${limit}.`,
      scoped ? 'Only the categories you named, shared evenly between them.' : 'No category named, so ENT, EPS, BIDA and COD are used.',
      'Dates only: no clock times are set.',
    ],
    insight: false,
  };
}

// ---------- deadline-first week ----------
export function deadlineFirst(request: string, tasks: Task[], categories: Category[], todayIso: string): CodeResult {
  const named = namedCategoryIds(categories, request);
  const courseIds = categories.filter((c) => COURSE_CATEGORY_NAMES.includes(courseCode(c))).map((c) => c.id);
  const scope = named.length ? named : courseIds;
  const horizon = addDaysIso(todayIso, 14);
  const open = tasks.filter((t) => !t.completed && !isMen(t));
  const deadlines = open
    .filter((t) => isDeadlineLike(t) && t.dueDate && t.dueDate >= todayIso && t.dueDate <= horizon && scope.includes(t.categoryId))
    .sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || ''));
  const changes: ProposedChange[] = [];
  const used = new Set<string>();
  const notes: string[] = [];
  deadlines.forEach((d) => {
    const days = Math.max(daysBetween(todayIso, d.dueDate!), 1); // today .. day before deadline
    const pool = open
      .filter((t) => t.categoryId === d.categoryId && !isDeadlineLike(t) && !isHabit(t) && !t.dueTime && !used.has(t.id))
      .filter((t) => !t.dueDate || t.dueDate < todayIso)
      .sort((a, b) => {
        const na = numberingOf(a.title);
        const nb = numberingOf(b.title);
        if (na && nb) return compareNumbering(na, nb);
        return natural(a.title, b.title);
      })
      .slice(0, 12);
    if (!pool.length) return;
    const per = Math.ceil(pool.length / days);
    pool.forEach((t, i) => {
      used.add(t.id);
      const day = addDaysIso(todayIso, Math.min(Math.floor(i / per), days - 1));
      changes.push({
        op: 'update',
        item_id: t.id,
        fields: { dueDate: day },
        reason: `Before "${d.title}" (${d.dueDate})`,
        source: d.id,
      });
    });
    notes.push(`${d.title} on ${d.dueDate}: ${plural(pool.length, 'open item')} placed on ${plural(days, 'day')} before it.`);
  });
  return {
    summary: deadlines.length
      ? `Worked backwards from ${plural(deadlines.length, 'deadline')} in the next 14 days. ${changes.length ? `Proposing ${plural(changes.length, 'move')}.` : 'Nothing to move.'}`
      : 'No upcoming deadlines (next 14 days) found in those categories.',
    problems: [],
    changes,
    assumptions: [
      'A deadline is an item titled "Deadline: ..." or marked high priority. Only unscheduled and overdue items of the same category are moved, in numbering order, spread evenly from today to the day before the deadline.',
      ...notes,
    ],
    insight: false,
  };
}

// ---------- insights ----------
interface Stat {
  cat: Category;
  code: string;
  open: number;
  overdue: number;
  oldestOverdue?: string;
  lastDone?: string;
  done7: number;
  done30: number;
  dueSoFar: number;
  doneOfDue: number;
  next7: number;
}

function stats(tasks: Task[], categories: Category[], todayIso: string, scopeIds?: string[]): Stat[] {
  const d7 = addDaysIso(todayIso, -6);
  const d30 = addDaysIso(todayIso, -29);
  const n7 = addDaysIso(todayIso, 7);
  return activeCats(tasks, categories)
    .filter((c) => !scopeIds?.length || scopeIds.includes(c.id))
    .map((cat) => {
      const ts = tasks.filter((t) => t.categoryId === cat.id && !isMen(t) && !isHabit(t) && t.itemType !== 'goal');
      const open = ts.filter((t) => !t.completed);
      const overdue = open.filter((t) => t.dueDate && t.dueDate < todayIso);
      const dones = ts.filter((t) => t.completed).map(doneDate).filter(Boolean).sort();
      const due = ts.filter((t) => t.dueDate && t.dueDate <= todayIso);
      return {
        cat,
        code: courseCode(cat) || cat.name,
        open: open.length,
        overdue: overdue.length,
        oldestOverdue: overdue.map((t) => t.dueDate!).sort()[0],
        lastDone: dones[dones.length - 1],
        done7: dones.filter((d) => d >= d7 && d <= todayIso).length,
        done30: dones.filter((d) => d >= d30 && d <= todayIso).length,
        dueSoFar: due.length,
        doneOfDue: due.filter((t) => t.completed).length,
        next7: open.filter((t) => t.dueDate && t.dueDate >= todayIso && t.dueDate <= n7).length,
      };
    })
    .filter((s) => s.open > 0 || s.done30 > 0);
}

export function buildInsight(kind: InsightKind, request: string, tasks: Task[], categories: Category[], todayIso: string, logs: EffortLog[] = []): CodeResult {
  const scope = namedCategoryIds(categories, request);
  const st = stats(tasks, categories, todayIso, scope);
  const gap = (d?: string) => (d ? `${daysBetween(d, todayIso)} days ago` : 'never recorded');
  const problems: ProposedProblem[] = [];
  let summary = '';
  const assumptions = [
    'All numbers are counted in code from your items, not estimated by the model.',
    'Effort is measured by completed items; items completed without a recorded completion date use their due date.',
  ];

  if (kind === 'neglect' || kind === 'review') {
    const ranked = [...st]
      .filter((s) => s.open > 0)
      .map((s) => ({
        s,
        score: s.overdue * 3 + (s.lastDone ? daysBetween(s.lastDone, todayIso) : 30) + (s.oldestOverdue ? daysBetween(s.oldestOverdue, todayIso) : 0),
      }))
      .sort((a, b) => b.score - a.score);
    const top = ranked.slice(0, kind === 'review' ? 2 : 4);
    top.forEach(({ s }) =>
      problems.push({
        type: 'neglected',
        detail: `${s.cat.name}: ${plural(s.overdue, 'overdue item')}${s.oldestOverdue ? ` (oldest ${s.oldestOverdue}, ${daysBetween(s.oldestOverdue, todayIso)} days)` : ''}, last completion ${gap(s.lastDone)}, ${s.open} open.`,
      })
    );
    if (kind === 'neglect') {
      summary = top.length
        ? `Most neglected: ${top[0].s.cat.name}${top[1] ? `, then ${top[1].s.cat.name}` : ''}. Ranked by overdue items, days since the last completion and age of the oldest overdue item.`
        : 'Nothing is open in the categories checked.';
    }
  }

  if (kind === 'effort' || kind === 'review') {
    const d7 = addDaysIso(todayIso, -6);
    const d30 = addDaysIso(todayIso, -29);
    const minsOf = (catId: string, from: string) =>
      logs.filter((l) => l.categoryId === catId && l.date >= from && l.date <= todayIso).reduce((n, l) => n + l.minutes, 0);
    const rows = st.map((s) => ({ s, m7: minsOf(s.cat.id, d7), m30: minsOf(s.cat.id, d30) }));
    const totalM30 = rows.reduce((n, r) => n + r.m30, 0);
    const total30 = st.reduce((n, s) => n + s.done30, 0);
    const total7 = st.reduce((n, s) => n + s.done7, 0);
    const useHours = totalM30 > 0;
    const byEffort = rows
      .filter((r) => (useHours ? r.m30 > 0 : r.s.done30 > 0))
      .sort((a, b) => (useHours ? b.m30 - a.m30 : b.s.done30 - a.s.done30));
    byEffort.forEach(({ s, m7, m30 }) =>
      problems.push({
        type: 'effort',
        detail: useHours
          ? `${s.cat.name}: ${hrs(m30)} logged in 30 days (${Math.round((m30 / totalM30) * 100)}% of all), ${hrs(m7)} in the last 7 days; ${plural(s.done30, 'item')} completed.`
          : `${s.cat.name}: ${plural(s.done7, 'item')} done in the last 7 days, ${plural(s.done30, 'item')} in 30 days (${total30 ? Math.round((s.done30 / total30) * 100) : 0}% of all).`,
      })
    );
    if (!byEffort.length)
      problems.push({ type: 'effort', detail: 'No logged time or completed items in the last 30 days. Log time ("I spent 2h on 6.3 for EPS") or tick items off so this view has data.' });
    if (useHours) assumptions.push('Effort is measured by the time you logged. Completed items are shown next to it.');
    if (kind === 'effort')
      summary = byEffort.length
        ? useHours
          ? `Most effort went to ${byEffort[0].s.cat.name}: ${hrs(byEffort[0].m30)} of ${hrs(totalM30)} logged in 30 days (${Math.round((byEffort[0].m30 / totalM30) * 100)}%).`
          : `Most effort went to ${byEffort[0].s.cat.name} (${plural(byEffort[0].s.done30, 'completed item')} in 30 days, ${plural(total7, 'item')} done across all projects in the last 7 days). Log your hours to measure effort in time.`
        : 'No logged time or completions in the last 30 days, so effort cannot be compared yet.';
  }

  if (kind === 'ontrack' || kind === 'review') {
    st.filter((s) => s.dueSoFar > 0 || s.next7 > 0).forEach((s) => {
      const pct = s.dueSoFar ? Math.round((s.doneOfDue / s.dueSoFar) * 100) : 100;
      problems.push({
        type: 'on_track',
        detail: `${s.cat.name}: ${s.doneOfDue} of ${s.dueSoFar} items due so far are done (${pct}%), ${plural(s.overdue, 'overdue item')}, ${plural(s.next7, 'item')} due in the next 7 days.`,
      });
    });
    if (kind === 'ontrack') {
      const behind = [...st].filter((s) => s.dueSoFar > 0).sort((a, b) => a.doneOfDue / a.dueSoFar - b.doneOfDue / b.dueSoFar)[0];
      summary = behind
        ? `Furthest behind: ${behind.cat.name} (${behind.doneOfDue} of ${behind.dueSoFar} due items done). ${plural(st.reduce((n, s) => n + s.overdue, 0), 'item')} overdue overall.`
        : 'No items are due yet in the categories checked.';
    }
  }

  if (kind === 'review') {
    const done7 = st.reduce((n, s) => n + s.done7, 0);
    const overdue = st.reduce((n, s) => n + s.overdue, 0);
    const next7 = st.reduce((n, s) => n + s.next7, 0);
    const m7 = logs.filter((l) => l.date >= addDaysIso(todayIso, -6) && l.date <= todayIso).reduce((n, l) => n + l.minutes, 0);
    summary = `Last 7 days: ${plural(done7, 'item')} completed${m7 ? `, ${hrs(m7)} logged` : ''}, ${overdue} overdue now, ${next7} due in the next 7 days. Next step: clear the overdue items of the most neglected project first (Analytics → click its Overdue number).`;
  }

  return { summary, problems, changes: [], assumptions, insight: true };
}


// ---------- time check-in: "I spent 8h on 6.3 for EPS" ----------
export function parseMinutes(text: string): number | null {
  const t = (text || '').toLowerCase().replace(',', '.');
  let m = /(\d+(?:\.\d+)?)\s*(?:h|hrs?|hours?)\s*(?:and\s*)?(\d{1,2})\s*(?:m|mins?|minutes?)\b/.exec(t);
  if (m) return Math.round(Number(m[1]) * 60 + Number(m[2]));
  m = /\b(\d+)h(\d{2})\b/.exec(t);
  if (m) return Number(m[1]) * 60 + Number(m[2]);
  m = /(\d+(?:\.\d+)?)\s*(?:h|hrs?|hours?)\b/.exec(t);
  if (m) return Math.round(Number(m[1]) * 60);
  m = /(\d+)\s*(?:m|mins?|minutes?)\b/.exec(t);
  if (m) return Number(m[1]);
  if (/half an hour/.test(t)) return 30;
  if (/a couple of hours/.test(t)) return 120;
  if (/an hour/.test(t)) return 60;
  return null;
}

export function checkIn(request: string, tasks: Task[], categories: Category[], todayIso: string, logs: EffortLog[] = []): CodeResult {
  const minutes = parseMinutes(request);
  const none = (summary: string): CodeResult => ({ summary, problems: [], changes: [], assumptions: [], insight: true });
  if (!minutes || minutes <= 0) return none('I could not read a duration. Try: "I spent 2h on 6.3 for EPS".');
  if (minutes > 16 * 60) return none('That is more than 16 hours in one entry. Split it per day, for example "I spent 6h on 6.3 for EPS".');

  const isoM = /\b(\d{4}-\d{2}-\d{2})\b/.exec(request);
  const date = /\byesterday\b/i.test(request) ? addDaysIso(todayIso, -1) : isoM ? isoM[1] : todayIso;
  let catIds = namedCategoryIds(categories, request);

  // task by numbering ("6.3"), else by title words
  const numM = /\b\d{1,2}(?:\.\d+)+\b/.exec(request);
  const pool = tasks.filter((t) => !isMen(t) && !isHabit(t) && (catIds.length ? catIds.includes(t.categoryId) : true));
  let task: Task | undefined;
  let ambiguous: Task[] = [];
  if (numM) {
    const want = numM[0];
    const hits = pool.filter((t) => (numberingOf(t.title) || []).join('.') === want);
    if (hits.length === 1) task = hits[0];
    else if (hits.length > 1) ambiguous = hits;
  }
  if (!task && !ambiguous.length) {
    const low = request.toLowerCase();
    const hits = pool
      .filter((t) => {
        const words = (t.title || '').toLowerCase().replace(/^\d+(\.\d+)*\s*/, '').trim();
        return words.length >= 5 && low.includes(words);
      })
      .sort((a, b) => b.title.length - a.title.length);
    if (hits.length) task = hits[0];
  }
  if (!task && !ambiguous.length) {
    // looser: the words after "on" / "for" ("5h on the real estate project")
    const ph = /\b(?:on|for)\s+(?:the\s+|my\s+)?([a-z][a-z0-9 &\-]{3,60}?)(?:\s+(?:today|yesterday|this|last)\b|[.!?]|$)/i.exec(request);
    const phrase = ph ? ph[1].toLowerCase().replace(/\b(project|task|item|assignment)\b/g, '').trim() : '';
    if (phrase.length >= 4) {
      const hits = pool.filter((t) => (t.title || '').toLowerCase().replace(/^\d+(\.\d+)*\s*/, '').includes(phrase));
      if (hits.length === 1) task = hits[0];
    }
  }
  if (ambiguous.length) {
    return none(`"${numM![0]}" exists in more than one project (${ambiguous.map((t) => categories.find((c) => c.id === t.categoryId)?.name).join(', ')}). Add the project: "I spent ${hrs(minutes)} on ${numM![0]} for EPS".`);
  }
  let catId = task ? task.categoryId : catIds.length === 1 ? catIds[0] : '';
  let general = false;
  if (!catId && catIds.length === 0) {
    // No project named: keep the time under General so it still shows up in the report
    const g = categories.find((c) => /^general$/i.test((c.name || '').trim()));
    if (g) {
      catId = g.id;
      general = true;
    }
  }
  if (!catId) {
    return none(
      catIds.length > 1
        ? 'Name one project for this entry, for example "I spent 8h on EPS".'
        : 'Which project or task? For example "I spent 8h on 6.3 for EPS" or "I spent 3h on BIDA".'
    );
  }
  const cat = categories.find((c) => c.id === catId);
  const archivedNote = isArchived('cat:' + catId) ? ' It is an archived project: the time is still recorded and shows in Report with the Archived switch on.' : '';
  const label = task ? `${task.title} · ${cat?.name}` : `General time · ${cat?.name}`;
  const before = logs.filter((l) => l.categoryId === catId).reduce((n, l) => n + l.minutes, 0);
  const taskBefore = task ? logs.filter((l) => l.taskId === task!.id).reduce((n, l) => n + l.minutes, 0) : 0;
  return {
    summary: `${archivedNote ? '' : ''}Log ${hrs(minutes)} on ${task ? `"${task.title}"` : 'the project'} (${cat?.name}) for ${date}. ${cat?.name} total after this: ${hrs(before + minutes)}${task ? `; this item: ${hrs(taskBefore + minutes)}` : ''}.`,
    problems: [],
    changes: [
      {
        op: 'log' as const,
        item_id: task?.id || '',
        fields: { categoryId: catId, minutes, date, title: label },
        reason: `Time spent: ${hrs(minutes)}`,
        source: 'request',
      },
    ],
    assumptions: [
      ...(archivedNote ? [archivedNote.trim()] : []),
      'The entry is only saved when you click Apply, and Undo removes it.',
      task ? 'Matched the item by its number or title.' : general ? 'No project named, so the time is saved under General. Name a project to log it there.' : 'No item matched, so the time counts for the whole project.',
      date === todayIso ? 'Date: today (say "yesterday" or give a date to change it).' : `Date: ${date}.`,
    ],
    insight: false,
  };
}

// ---------- risk check: will I make my deadlines? ----------
export function riskCheck(request: string, tasks: Task[], categories: Category[], todayIso: string, logs: EffortLog[] = []): CodeResult {
  const named = namedCategoryIds(categories, request);
  const courseIds = categories.filter((c) => COURSE_CATEGORY_NAMES.includes(courseCode(c))).map((c) => c.id);
  const scope = named.length ? named : courseIds;
  const capM = /(\d+(?:[.,]\d+)?)\s*(?:h|hrs?|hours?)\s*(?:a|per|each|\/)\s*day/i.exec(request);
  const capacity = capM ? Math.round(Number(capM[1].replace(',', '.')) * 60) : 120;
  const horizon = addDaysIso(todayIso, 21);
  const open = tasks.filter((t) => !t.completed && !isMen(t));
  const deadlines = open
    .filter((t) => isDeadlineLike(t) && t.dueDate && t.dueDate >= todayIso && t.dueDate <= horizon && scope.includes(t.categoryId))
    .sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || ''));
  const problems: ProposedProblem[] = [];
  const rows = deadlines.map((d) => {
    const items = open.filter(
      (t) => t.categoryId === d.categoryId && !isDeadlineLike(t) && !isHabit(t) && (!t.dueDate || t.dueDate <= d.dueDate!)
    );
    const per = avgMinutes(d.categoryId, logs, 60);
    const need = items.length * per;
    const days = Math.max(daysBetween(todayIso, d.dueDate!), 1);
    const have = days * capacity;
    const ratio = have ? need / have : 9;
    return { d, items: items.length, need, days, have, ratio, per };
  });
  rows
    .sort((a, b) => b.ratio - a.ratio)
    .forEach((r) =>
      problems.push({
        type: r.ratio > 1 ? 'high risk' : r.ratio > 0.7 ? 'medium risk' : 'ok',
        item_id: r.d.id,
        detail: `${r.d.title} (${r.d.dueDate}, ${plural(r.days, 'day')} left): ${plural(r.items, 'open item')} ≈ ${hrs(r.need)} needed (${r.per} min each) vs ${hrs(r.have)} available at ${hrs(capacity)}/day.`,
      })
    );
  const worst = rows[0];
  return {
    summary: rows.length
      ? worst.ratio > 1
        ? `At risk: ${worst.d.title} on ${worst.d.dueDate}. You need about ${hrs(worst.need)} and have about ${hrs(worst.have)} before it.`
        : `No deadline is over capacity. Tightest: ${worst.d.title} on ${worst.d.dueDate} (${Math.round(worst.ratio * 100)}% of the time you have).`
      : 'No deadlines in the next 21 days in those projects.',
    problems,
    changes: [],
    assumptions: [
      `Capacity: ${hrs(capacity)} of study per day (say "I can do 3h a day" to change it).`,
      `Time per open item: your logged average for that project, else 60 minutes. Counts open items dated before the deadline or without a date.`,
      'A deadline is an item titled "Deadline: ..." or marked high priority.',
    ],
    insight: true,
  };
}

// ---------- reading / workload estimate ----------
export function loadEstimate(request: string, tasks: Task[], categories: Category[], todayIso: string, logs: EffortLog[] = []): CodeResult {
  const named = namedCategoryIds(categories, request);
  const courseIds = categories.filter((c) => COURSE_CATEGORY_NAMES.includes(courseCode(c)) || courseCode(c) === 'FUDAN').map((c) => c.id);
  const scope = named.length ? named : courseIds;
  const mm = /(\d+)\s*(?:min|minutes|m)\s*(?:each|per|\/)/i.exec(request);
  const perReading = mm ? Number(mm[1]) : 45;
  const READ = /^\s*read\b|\breading\b|\barticles?\b|\bchapter\b|\bpaper\b/i;
  const open = tasks.filter((t) => !t.completed && !isMen(t) && !isHabit(t) && scope.includes(t.categoryId));
  const problems: ProposedProblem[] = [];
  const readings = open.filter((t) => READ.test(t.title || ''));
  const catName = (id: string) => categories.find((c) => c.id === id)?.name || id;
  const byCat = new Map<string, Task[]>();
  readings.forEach((t) => byCat.set(t.categoryId, [...(byCat.get(t.categoryId) || []), t]));
  byCat.forEach((list, id) => {
    const last = list.map((t) => t.dueDate || '').filter(Boolean).sort().pop();
    const days = last ? Math.max(daysBetween(todayIso, last), 1) : 14;
    problems.push({
      type: 'reading',
      detail: `${catName(id)}: ${plural(list.length, 'reading')} ≈ ${hrs(list.length * perReading)} (${perReading} min each)${last ? `, last one due ${last}` : ''}; about ${Math.round((list.length * perReading) / days)} min/day.`,
    });
  });
  const next7 = addDaysIso(todayIso, 7);
  const rest = open.filter((t) => !READ.test(t.title || '') && t.dueDate && t.dueDate <= next7);
  const restMin = rest.reduce((n, t) => n + avgMinutes(t.categoryId, logs, 60), 0);
  if (rest.length)
    problems.push({
      type: 'next 7 days',
      detail: `${plural(rest.length, 'other open item')} due by ${next7} ≈ ${hrs(restMin)} (your logged average per project, else 60 min each).`,
    });
  const totalRead = readings.length * perReading;
  return {
    summary: `Open readings: ${readings.length} ≈ ${hrs(totalRead)}. Everything due in the next 7 days adds about ${hrs(restMin)}. Total ${hrs(totalRead + restMin)}.`,
    problems,
    changes: [],
    assumptions: [
      `Readings are items whose title starts with "Read" or mentions reading, articles, chapter or paper. ${perReading} minutes each (say "30 min each" to change it).`,
    ],
    insight: true,
  };
}

// ---------- exam plan: "exam for BIDA on 5 Dec" ----------
export function examPlan(request: string, tasks: Task[], categories: Category[], todayIso: string): CodeResult {
  const named = namedCategoryIds(categories, request);
  const none = (summary: string): CodeResult => ({ summary, problems: [], changes: [], assumptions: [], insight: true });
  if (named.length !== 1) return none('Name one project and the date, for example "I have an exam for BIDA on 5 December".');
  const dm =
    /\b(\d{4}-\d{2}-\d{2})\b/.exec(request) ||
    /\b(\d{1,2}[./]\d{1,2}(?:[./]\d{2,4})?)\b/.exec(request) ||
    /\b(\d{1,2}(?:st|nd|rd|th)?\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*)\b/i.exec(request) ||
    /\b((?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{1,2})\b/i.exec(request);
  const parsed = dm ? parseOneDate(dm[1].replace(/^((?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*)\s+(\d{1,2})$/i, '$2 $1'), todayIso) : null;
  if (!parsed) return none('I could not read the exam date. Try "exam for BIDA on 5 December" or "2026-12-05".');
  if (parsed <= todayIso) return none(`The exam date ${parsed} is not in the future.`);
  const catId = named[0];
  const cat = categories.find((c) => c.id === catId);
  const open = tasks.filter((t) => t.categoryId === catId && !t.completed && !isMen(t) && !isHabit(t) && !t.dueTime);
  const pool = open
    .filter((t) => !isDeadlineLike(t) && (!t.dueDate || t.dueDate < todayIso))
    .sort((a, b) => {
      const na = numberingOf(a.title);
      const nb = numberingOf(b.title);
      if (na && nb) return compareNumbering(na, nb);
      return natural(a.title, b.title);
    });
  const days = Math.max(daysBetween(todayIso, parsed), 1);
  const per = Math.ceil(pool.length / days) || 1;
  const changes: ProposedChange[] = pool.map((t, i) => ({
    op: 'update' as const,
    item_id: t.id,
    fields: { dueDate: addDaysIso(todayIso, Math.min(Math.floor(i / per), days - 1)) },
    reason: `Study before the ${cat?.name} exam on ${parsed}`,
    source: 'request',
  }));
  const kept = open.filter((t) => t.dueDate && t.dueDate >= todayIso && t.dueDate < parsed).length;
  const after = open.filter((t) => t.dueDate && t.dueDate >= parsed).length;
  return {
    summary: pool.length
      ? `${cat?.name} exam on ${parsed}, ${plural(days, 'day')} away. Spreading ${plural(pool.length, 'open item')} from today to the day before, about ${per} per day, in numbering order.`
      : `Nothing to schedule for ${cat?.name}: no unscheduled or overdue open items.`,
    problems: after ? [{ type: 'after exam', detail: `${plural(after, 'open item')} are dated on or after the exam and are left alone.` }] : [],
    changes,
    assumptions: [
      `${plural(kept, 'open item')} already dated before the exam stay where they are. Only unscheduled and overdue items move.`,
      'Dates only: no clock times are set.',
    ],
    insight: false,
  };
}


// ---------- recap of logged time: "how much time did I spend this week on 6.3 for EPS?" ----------
function weekdayOf(iso: string): number {
  const d = new Date(iso + 'T12:00:00');
  return (d.getDay() + 6) % 7; // Monday = 0
}
function periodOf(request: string, todayIso: string): { from: string; to: string; label: string; prevFrom: string; prevTo: string } {
  const monday = addDaysIso(todayIso, -weekdayOf(todayIso));
  let from = monday;
  let to = todayIso;
  let label = 'this week (Monday to today)';
  const nDays = /\b(?:last|past)\s+(\d{1,3})\s+days?\b/i.exec(request);
  if (/\blast week\b/i.test(request)) {
    from = addDaysIso(monday, -7);
    to = addDaysIso(monday, -1);
    label = 'last week';
  } else if (/\byesterday\b/i.test(request)) {
    from = to = addDaysIso(todayIso, -1);
    label = 'yesterday';
  } else if (/\btoday\b/i.test(request)) {
    from = to = todayIso;
    label = 'today';
  } else if (/\b(this|last|past) month\b/i.test(request) && /\blast month\b/i.test(request)) {
    const d = new Date(todayIso + 'T12:00:00');
    const first = new Date(d.getFullYear(), d.getMonth() - 1, 1, 12);
    const last = new Date(d.getFullYear(), d.getMonth(), 0, 12);
    const f = (x: Date) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
    from = f(first);
    to = f(last);
    label = 'last month';
  } else if (/\bthis month\b/i.test(request)) {
    from = todayIso.slice(0, 8) + '01';
    label = 'this month';
  } else if (nDays) {
    const n = Math.min(365, Math.max(1, parseInt(nDays[1], 10)));
    from = addDaysIso(todayIso, -(n - 1));
    label = `the last ${n} days`;
  } else if (/\b(so far|overall|in total|all time|ever)\b/i.test(request)) {
    from = '0000-01-01';
    label = 'in total';
  }
  const len = Math.max(1, daysBetween(from, to) + 1);
  return { from, to, label, prevFrom: addDaysIso(from, -len), prevTo: addDaysIso(from, -1) };
}

export function timeRecap(request: string, tasks: Task[], categories: Category[], todayIso: string, logs: EffortLog[] = []): CodeResult {
  const per = periodOf(request, todayIso);
  const catIds = namedCategoryIds(categories, request);
  const numM = /\b\d{1,2}(?:\.\d+)+\b/.exec(request);
  const pool = tasks.filter((t) => (catIds.length ? catIds.includes(t.categoryId) : true));
  let task: Task | undefined;
  let ambiguous: Task[] = [];
  if (numM) {
    const hits = pool.filter((t) => (numberingOf(t.title) || []).join('.') === numM[0]);
    if (hits.length === 1) task = hits[0];
    else if (hits.length > 1) ambiguous = hits;
  }
  if (!task && !ambiguous.length) {
    const low = request.toLowerCase();
    const hits = pool
      .filter((t) => {
        const w = (t.title || '').toLowerCase().replace(/^\d+(\.\d+)*\s*/, '').trim();
        return w.length >= 5 && low.includes(w);
      })
      .sort((a, b) => b.title.length - a.title.length);
    if (hits.length) task = hits[0];
  }
  const empty = (summary: string): CodeResult => ({ summary, problems: [], changes: [], assumptions: [], insight: true });
  if (ambiguous.length) {
    return empty(`"${numM![0]}" exists in more than one project (${ambiguous.map((t) => categories.find((c) => c.id === t.categoryId)?.name).join(', ')}). Add the project: "How much time did I spend this week on ${numM![0]} for EPS?"`);
  }

  const inRange = (l: EffortLog, a: string, b: string) => l.date >= a && l.date <= b;
  const scoped = logs.filter((l) => (task ? l.taskId === task.id : catIds.length ? catIds.includes(l.categoryId) : true));
  const now = scoped.filter((l) => inRange(l, per.from, per.to));
  const prev = scoped.filter((l) => inRange(l, per.prevFrom, per.prevTo));
  const sum = (a: EffortLog[]) => a.reduce((n, l) => n + l.minutes, 0);
  const total = sum(now);
  const subject = task ? `"${task.title}"` : catIds.length ? catIds.map((id) => categories.find((c) => c.id === id)?.name).filter(Boolean).join(' + ') : 'all projects';
  const problems: ProposedProblem[] = [];
  const assumptions = [
    'Counted in code from the hours you logged, not estimated by the model.',
    'Only logged time counts. Say "I spent 2h on 6.3 for EPS" to add more.',
  ];

  if (!total) {
    const all = sum(scoped);
    return {
      summary: `No time logged on ${subject} for ${per.label}.${all ? ` In total you have logged ${hrs(all)} there.` : ' Nothing is logged there yet.'}`,
      problems,
      changes: [],
      assumptions,
      insight: true,
    };
  }

  // breakdown: by item if one project/item is named, otherwise by project
  const byKey = new Map<string, number>();
  for (const l of now) {
    let key: string;
    if (task) key = l.date;
    else if (catIds.length) key = l.taskId ? tasks.find((t) => t.id === l.taskId)?.title || 'Deleted item' : 'General time (no item)';
    else key = categories.find((c) => c.id === l.categoryId)?.name || 'Other';
    byKey.set(key, (byKey.get(key) || 0) + l.minutes);
  }
  const rows = [...byKey.entries()].sort((a, b) => (task ? a[0].localeCompare(b[0]) : b[1] - a[1]));
  for (const [k, m] of rows.slice(0, 12)) {
    problems.push({ type: 'effort', detail: `${k}: ${hrs(m)} (${Math.round((m / total) * 100)}%)` });
  }
  const pt = sum(prev);
  const delta = pt ? ` Previous period: ${hrs(pt)} (${total >= pt ? '+' : '-'}${hrs(Math.abs(total - pt))}).` : ' Nothing was logged in the previous period.';
  const days = new Set(now.map((l) => l.date)).size;
  return {
    summary: `${hrs(total)} on ${subject} for ${per.label}, over ${days} day${days === 1 ? '' : 's'}.${delta}`,
    problems,
    changes: [],
    assumptions,
    insight: true,
  };
}
