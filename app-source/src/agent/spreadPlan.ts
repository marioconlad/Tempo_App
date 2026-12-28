/**
 * "Spread my project tasks over the next days" — a daily mix planner, done in code (no AI call).
 *
 * The idea: every day gets ONE item from each active project (e.g. 1 BIDA, 1 Job Seek, 1 Website,
 * 1 course item), within a fixed number of project hours per day. Long items (a 6 h course module)
 * are cut into parts of at most one "part size", so a module runs over several days next to the
 * other projects instead of eating a whole day.
 *
 * Algorithm (greedy round-robin, explainable in one breath):
 *   1. Per project, list the open items in working order: missed first, then by date, then by module
 *      number. Items longer than the part size become parts "· 1/3", "· 2/3", "· 3/3".
 *   2. Day by day, visit the projects in turn (the starting project rotates every day, so no project
 *      always gets the leftovers). Each project may place its next item if
 *        - the item fits the hours left that day (an item bigger than a whole day may take an empty day),
 *        - everything it depends on is done or already placed on an earlier day,
 *        - it is not after its own deadline (high priority / "Deadline" items).
 *   3. Locked tasks never move; their time is taken off that day's capacity first.
 *   4. What does not fit in the window goes back to the backlog, and deadlines that cannot be met
 *      are reported as problems.
 * The result is a normal agent proposal: the user reviews it and applies what he wants.
 */
import type { Category, Task } from '../types';
import type { AgentPlanOutput, ProposedChange } from './validator';
import { formatLocalDate } from '../lib/streak';

export const SPREAD_RE = /\b(distribute|spread|mix|balance|even(?:ly)?\s+out)\b/i;
const HOURS_KEY = 'tempo_daily_project_minutes';
export const DEFAULT_DAILY_MINUTES = 120;
const DEFAULT_ITEM_MINUTES = 30;
const PART_RE = /\s·\s(?:pt\.?\s?)?\d+\/\d+$/i;

/** "break them into parts", "split", "pt.1 / pt.2", "max 2h per task": the request asks for long items to be cut. */
export const SPLIT_RE = /\b(break|split|cut|divide)\b[^.]{0,60}\b(parts?|pieces?|days?|chunks?|sessions?)\b|\bpt\.?\s?\d|\bmax(?:imum)?\.?\s*\d+(?:[.,]\d+)?\s*(?:h|hrs?|hours?|m|mins?|minutes?)\b/i;

/** "max 2h per task" → 120. */
export const partMinutesFrom = (request: string): number | undefined => {
  const m = request.match(/\bmax(?:imum)?\.?\s*(\d+(?:[.,]\d+)?)\s*(h|hrs?|hours?|m|mins?|minutes?)\b/i) || request.match(/\b(\d+(?:[.,]\d+)?)\s*(h|hrs?|hours?)\s*(?:max|at most|per (?:task|part|session|day))\b/i);
  if (!m) return undefined;
  const n = Number(m[1].replace(',', '.'));
  const mins = Math.round(/^h/i.test(m[2]) ? n * 60 : n);
  return mins >= 15 && mins <= 12 * 60 ? mins : undefined;
};

export const loadDailyMinutes = (): number => {
  try {
    const v = Number(localStorage.getItem(HOURS_KEY));
    return v >= 30 && v <= 16 * 60 ? v : DEFAULT_DAILY_MINUTES;
  } catch {
    return DEFAULT_DAILY_MINUTES;
  }
};
const saveDailyMinutes = (m: number) => {
  try {
    localStorage.setItem(HOURS_KEY, String(m));
  } catch {
    /* ignore */
  }
};

/** Reads "2h a day", "3 hours per day", "90 min a day" from the request; a stated amount becomes the new default. */
export const dailyMinutesFrom = (request: string): number => {
  const m = request.match(/(\d+(?:[.,]\d+)?)\s*(h|hrs?|hours?|m|mins?|minutes?)\s*(?:a|per|each|every)\s*day/i);
  if (m) {
    const n = Number(m[1].replace(',', '.'));
    const mins = Math.round(/^h/i.test(m[2]) ? n * 60 : n);
    if (mins >= 30 && mins <= 16 * 60) {
      saveDailyMinutes(mins);
      return mins;
    }
  }
  return loadDailyMinutes();
};

/** Number of days: "next 5 days", "two weeks", default 7. */
export const windowDaysFrom = (request: string): number => {
  const words: Record<string, number> = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, ten: 10, fourteen: 14 };
  const d = request.match(/\b(\d{1,2}|two|three|four|five|six|seven|ten|fourteen)\s+days?\b/i);
  if (d) return Math.min(28, Math.max(1, Number(d[1]) || words[d[1].toLowerCase()] || 7));
  const w = request.match(/\b(\d|two|three|four)\s+weeks?\b/i);
  if (w) return Math.min(28, (Number(w[1]) || words[w[1].toLowerCase()] || 1) * 7);
  return 7;
};

const round15 = (n: number) => Math.max(15, Math.round(n / 15) * 15);
const addDays = (ymd: string, n: number) => {
  const [y, m, d] = ymd.split('-').map(Number);
  return formatLocalDate(new Date(y, m - 1, d + n, 12));
};
const moduleNo = (t: string) => Number((t.match(/^\s*(?:core\s*)?(\d+(?:\.\d+)?)/i) || [])[1] ?? 9999);
const isDeadline = (t: Task) => t.priority === 'high' || /^deadline\b/i.test(t.title);

interface Piece {
  task: Task;
  k: number; // part number (1 when not split)
  n: number; // number of parts
  minutes: number;
}
interface Placed extends Piece {
  date: string;
}

export interface SpreadInput {
  tasks: Task[];
  categories: Category[];
  today: string;
  days: number;
  dailyMinutes: number;
  /** only these projects (when the request names some) */
  onlyCategoryIds?: string[];
  /** projects never planned by the mix (sport, Mind) */
  skipCategoryIds?: string[];
  /** longest piece in minutes ("max 2h per task"); default: half a day's hours, at least 45 min */
  partMinutes?: number;
  /** 'asc' / 'desc': order strictly by module number ("in ascending order"); default: missed, then date, then number */
  numberOrder?: 'asc' | 'desc';
  /** re-plan every open item of the chosen projects, whatever its date, and keep going until all are placed */
  allDates?: boolean;
}

export function planSpread(inp: SpreadInput): { plan: AgentPlanOutput; placed: Placed[] } {
  const { tasks, categories, today, days, dailyMinutes } = inp;
  const partSize = inp.partMinutes ? round15(inp.partMinutes) : round15(Math.max(45, dailyMinutes / 2)); // e.g. 2 h a day → parts of 1 h
  // "reorganize all BIDA": as many days as it takes (up to 120), otherwise the window asked for
  const end = addDays(today, (inp.allDates ? 120 : days) - 1);
  const skip = new Set(inp.skipCategoryIds || []);
  const catName = (id: string) => categories.find((c) => c.id === id)?.name || 'Project';

  const open = tasks.filter((t) => !t.completed && t.itemType !== 'habit' && t.itemType !== 'goal' && !t.wellbeing && !skip.has(t.categoryId));
  // Items the mix may (re)place: no date, a past date, or a date inside the window. Locked items stay put.
  // Exams and deadlines (high priority, "Deadline …", "… exam") keep their date: they are checked, not moved.
  const fixedDate = (t: Task) => Boolean(t.dueDate) && (isDeadline(t) || /\bexam\b/i.test(t.title));
  const movable = open.filter(
    (t) => !t.locked && !fixedDate(t) && (inp.allDates || !t.dueDate || t.dueDate <= end) && (!inp.onlyCategoryIds || inp.onlyCategoryIds.includes(t.categoryId))
  );
  const movableIds = new Set(movable.map((t) => t.id));
  const locked = open.filter((t) => t.locked && t.dueDate && t.dueDate >= today && t.dueDate <= end);

  // 1. per project: items in working order, long ones cut into parts
  const queues = new Map<string, Piece[]>();
  movable
    .sort((a, b) =>
      inp.numberOrder
        ? (moduleNo(a.title) - moduleNo(b.title)) * (inp.numberOrder === 'desc' ? -1 : 1) || a.title.localeCompare(b.title, undefined, { numeric: true })
        : Number(Boolean(b.missedFrom)) - Number(Boolean(a.missedFrom)) ||
        (a.dueDate || '9999').localeCompare(b.dueDate || '9999') ||
        moduleNo(a.title) - moduleNo(b.title) ||
        (a.order ?? 0) - (b.order ?? 0)
    )
    .forEach((t) => {
      const openUnits = (t.units || []).filter((u) => !u.done).reduce((m, u) => m + u.minutes, 0);
      const total = t.units?.length ? openUnits || DEFAULT_ITEM_MINUTES : t.totalMinutes || (t.duration && t.duration > 0 ? t.duration : DEFAULT_ITEM_MINUTES);
      const n = PART_RE.test(t.title) || total <= partSize ? 1 : Math.ceil(total / partSize);
      const each = n === 1 ? total : round15(total / n);
      const q = queues.get(t.categoryId) || [];
      // equal parts, rounded to 15 min, none longer than the part size
      for (let k = 1; k <= n; k++) q.push({ task: t, k, n, minutes: k < n ? Math.min(each, partSize) : Math.max(15, Math.min(partSize, total - each * (n - 1))) });
      queues.set(t.categoryId, q);
    });

  // projects in a fixed order: the one with the nearest date first, so urgent work starts the rotation
  const projects = Array.from(queues.keys()).sort((a, b) => {
    const first = (id: string) => queues.get(id)![0].task.dueDate || '9999';
    return first(a).localeCompare(first(b)) || catName(a).localeCompare(catName(b));
  });

  // 2. day by day, one piece per project, rotating who goes first
  const placed: Placed[] = [];
  const doneIds = new Set(tasks.filter((t) => t.completed).map((t) => t.id));
  const lastDateOf = new Map<string, string>(); // task id → date its last part is placed
  const problems: AgentPlanOutput['problems_found'] = [];
  const totalDays = inp.allDates ? 120 : days;
  for (let i = 0; i < totalDays; i++) {
    if (inp.allDates && Array.from(queues.values()).every((q) => q.length === 0)) break;
    const day = addDays(today, i);
    let left = dailyMinutes - locked.filter((t) => t.dueDate === day).reduce((n, t) => n + (t.duration || 60), 0);
    for (let j = 0; j < projects.length && left > 0; j++) {
      const pid = projects[(i + j) % projects.length];
      const q = queues.get(pid)!;
      const p = q[0];
      if (!p) continue;
      // a predecessor must be done, or finish on an earlier day (placed by this plan, or fixed where it is)
      const depsOk = (p.task.dependencies || []).every((d) => {
        if (doneIds.has(d)) return true;
        const dep = tasks.find((t) => t.id === d);
        if (!dep) return true; // deleted: no longer blocks
        const when = lastDateOf.get(d) ?? (movableIds.has(d) ? undefined : dep.dueDate);
        return Boolean(when && when < day);
      });
      const prevPartToday = p.k > 1 && placed.some((x) => x.task.id === p.task.id && x.date === day);
      const fits = p.minutes <= left || left === dailyMinutes; // a piece bigger than a day may take an empty day
      if (!depsOk || prevPartToday || !fits) continue;
      q.shift();
      placed.push({ ...p, date: day });
      left -= p.minutes;
      if (p.k === p.n) lastDateOf.set(p.task.id, day);
    }
  }

  // 3. changes
  const changes: ProposedChange[] = [];
  const crowded: Task[] = []; // dated inside the window, but no room left at the daily limit
  const byTask = new Map<string, Placed[]>();
  placed.forEach((p) => byTask.set(p.task.id, [...(byTask.get(p.task.id) || []), p]));
  const leftover = new Map<string, Piece[]>();
  queues.forEach((q) => q.forEach((p) => leftover.set(p.task.id, [...(leftover.get(p.task.id) || []), p])));

  movable.forEach((t) => {
    const ps = (byTask.get(t.id) || []).sort((a, b) => a.k - b.k);
    const rest = leftover.get(t.id) || [];
    const n = (ps[0] || rest[0])?.n || 1;
    if (n === 1) {
      if (ps.length) {
        if (t.dueDate !== ps[0].date || t.dueTime)
          changes.push({ op: 'update', item_id: t.id, fields: { dueDate: ps[0].date, dueTime: '' }, reason: `${catName(t.categoryId)} item of the day (${t.duration || DEFAULT_ITEM_MINUTES} min)`, source: 'request' });
      } else if (t.dueDate && t.dueDate >= today) {
        crowded.push(t); // keeps its date; reported, not moved
      }
    } else if (!ps.length) {
      // no part fits in this window: leave the item whole and untouched
      if (t.dueDate && t.dueDate >= today) crowded.push(t);
    } else {
      // long item: it stays ONE task. Its sessions become units inside it (ticked off one by one); the task sits on the day of its first session
      const all = [...ps, ...rest].sort((a, b) => a.k - b.k);
      const doneBefore = (t.units || []).filter((u) => u.done);
      const units = [
        ...doneBefore,
        ...all.map((p, i) => ({ id: `u_${t.id.slice(-6)}_${Date.now().toString(36)}_${i}`, minutes: p.minutes, ...('date' in p ? { date: (p as Placed).date } : {}) })),
      ];
      const total = units.reduce((m, u) => m + u.minutes, 0);
      const dates = ps.map((p) => p.date);
      changes.push({
        op: 'update',
        item_id: t.id,
        fields: { dueDate: dates[0] || '', dueTime: '', duration: Math.max(...all.map((p) => p.minutes)), totalMinutes: total, units },
        reason: `${all.length} sessions of up to ${partSize} min inside this one task${dates.length ? `, on ${dates.join(', ')}` : ''}${rest.length ? `; ${rest.length} not placed yet` : ''}`,
        source: 'request',
      });
    }
    if (isDeadline(t) && t.dueDate) {
      const last = ps.length ? ps[ps.length - 1].date : '';
      if (!last || last > t.dueDate || rest.length) problems.push({ type: 'deadline_at_risk', item_id: t.id, detail: `"${t.title}" is due ${t.dueDate} but does not fit before it at ${dailyMinutes / 60} h a day.` });
    }
  });

  // exams and deadlines that stay put: warn when the work before them now ends later
  open
    .filter((t) => fixedDate(t) && t.dueDate! >= today && (!inp.onlyCategoryIds || inp.onlyCategoryIds.includes(t.categoryId)))
    .forEach((t) => {
      const before = placed.filter((p) => p.task.categoryId === t.categoryId).map((p) => p.date).sort();
      const last = before[before.length - 1];
      const unplaced = (queues.get(t.categoryId) || []).length;
      if ((last && last >= t.dueDate!) || unplaced)
        problems.push({ type: 'deadline_at_risk', item_id: t.id, detail: `"${t.title}" stays on ${t.dueDate}, but the ${catName(t.categoryId)} work before it ${unplaced ? 'does not all fit' : `runs until ${last}`}.` });
    });

  const perDay = Array.from({ length: totalDays }, (_, i) => addDays(today, i)).map((d) => ({
    d,
    items: placed.filter((p) => p.date === d),
  }));
  const usedDays = perDay.filter((x) => x.items.length).length;
  const remaining = Array.from(queues.values()).reduce((n, q) => n + q.reduce((m, p) => m + p.minutes, 0), 0);
  const plan: AgentPlanOutput = {
    summary: placed.length
      ? (() => {
          const nItems = new Set(placed.map((p) => p.task.id)).size;
          const nProj = new Set(placed.map((p) => p.task.categoryId)).size;
          return nProj === 1
            ? `Planned ${nItems} items over ${usedDays} days, one piece a day, at most ${partSize / 60} h each.`
            : `Spread ${nItems} items from ${nProj} projects over ${usedDays} days, one item per project per day, about ${dailyMinutes / 60} h a day.`;
        })() +
        (remaining ? ` ${Math.round(remaining / 6) / 10} h of open project work does not fit in these days and is left as it is.` : '')
      : 'Nothing to spread: no open project items without a fixed date in the next days.',
    schedule_today: [],
    problems_found: problems,
    changes,
    assumptions: [
      `${dailyMinutes / 60} h of project work a day (say "3h a day" to change it).`,
      `Items longer than ${partSize} min stay one task with sessions of up to ${partSize} min inside, ticked off one by one.`,
      `Items without a length count as ${DEFAULT_ITEM_MINUTES} min.`,
      'Locked items, sport and Mind are not moved.',
    ],
    risks_and_uncertainties: crowded.length
      ? [`${crowded.length} item${crowded.length === 1 ? '' : 's'} already dated in these days did not fit in ${dailyMinutes / 60} h a day and kept ${crowded.length === 1 ? 'its' : 'their'} date: ${crowded.slice(0, 6).map((t) => t.title).join(', ')}${crowded.length > 6 ? '…' : ''}.`]
      : [],
    questions: [],
  };
  return { plan, placed };
}
