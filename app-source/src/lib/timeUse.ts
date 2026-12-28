import { Task, EffortLog } from '../types';

/** One format everywhere: "45m" under an hour, otherwise one decimal in hours ("1.5h", "5.8h"). */
export const fmtMin = (m: number): string => {
  const x = Math.round(m || 0);
  if (x < 60) return `${x}m`;
  return `${(x / 60).toFixed(1)}h`;
};

/** Same format; kept as an alias so every screen shows identical text. */
export const shortMin = fmtMin;

const localDay = (iso: string): string => {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return String(iso).slice(0, 10);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
/**
 * The day a finished task counts on, everywhere in the app (reports, streaks, trackers).
 * It is the day the task was planned for, not the moment it was ticked: a task for Tuesday
 * ticked at 1 am on Wednesday still counts on Tuesday. A task finished early (planned for a
 * later day) counts on the day it was done, so nothing is ever counted in the future.
 */
export const completionDate = (t: Pick<Task, 'completedAt' | 'dueDate'>): string => {
  const done = t.completedAt ? localDay(String(t.completedAt)) : '';
  if (t.dueDate && (!done || t.dueDate <= done)) return t.dueDate;
  return done || t.dueDate || '';
};

/**
 * Time on a day. logged = time the user or the agent logged ("I spent 8h on ..."),
 * planned = durations of open items scheduled that day,
 * done = logged time plus durations of items finished that day that have no log of their own.
 */
export function dayLoad(date: string, tasks: Task[], logs: EffortLog[], skip?: (t: Task) => boolean) {
  const dayLogs = logs.filter((l) => l.date === date);
  const logged = dayLogs.reduce((n, l) => n + l.minutes, 0);
  const loggedTaskIds = new Set(dayLogs.map((l) => l.taskId).filter(Boolean) as string[]);
  const usable = tasks.filter((t) => !(skip && skip(t)));
  const planned = usable.filter((t) => !t.completed && t.dueDate === date).reduce((n, t) => n + (t.duration || 0), 0);
  const doneFromTasks = usable
    .filter((t) => t.completed && completionDate(t) === date && !loggedTaskIds.has(t.id))
    .reduce((n, t) => n + (t.duration || 0), 0);
  return { logged, planned, done: logged + doneFromTasks };
}

/**
 * THE definition of a day's hours: sum of the durations of tasks completed that day
 * (by completedAt, falling back to the task's date). Tasks without a duration count 0.
 * Time logged by hand or by the agent ("I spent 2h on X") is added once; a log tied to a
 * task completed the same day replaces that task's duration so nothing is counted twice.
 */
export function dayMinutes(date: string, tasks: Task[], logs: EffortLog[] = [], skip?: (t: Task) => boolean) {
  const usable = tasks.filter((t) => !(skip && skip(t)));
  const doneTasks = usable.filter((t) => t.completed && completionDate(t) === date);
  const dayLogs = logs.filter((l) => l.date === date);
  const loggedTaskIds = new Set(dayLogs.map((l) => l.taskId).filter(Boolean) as string[]);
  const fromTasks = doneTasks.filter((t) => !loggedTaskIds.has(t.id)).reduce((n, t) => n + (t.duration || 0), 0);
  const fromLogs = dayLogs.reduce((n, l) => n + (l.minutes || 0), 0);
  const scheduled = usable.filter((t) => t.dueDate === date);
  return {
    minutes: fromTasks + fromLogs,
    done: doneTasks.length,
    noDuration: doneTasks.filter((t) => !t.duration && !loggedTaskIds.has(t.id)).length,
    scheduled: scheduled.length,
    scheduledDone: scheduled.filter((t) => t.completed).length,
  };
}

export interface DayDot {
  id: string;
  title: string;
  categoryId: string;
  filled: boolean;
}

/** One dot per task for a day: filled = completed, ring = open. Never the same task twice. */
export function dayDots(date: string, tasks: Task[]): DayDot[] {
  const seen = new Set<string>();
  const out: DayDot[] = [];
  const add = (t: Task) => {
    if (seen.has(t.id)) return;
    seen.add(t.id);
    out.push({ id: t.id, title: t.title, categoryId: t.categoryId, filled: !!t.completed });
  };
  tasks.filter((t) => (t.completed ? completionDate(t) === date : t.dueDate === date)).forEach(add);
  return out;
}
