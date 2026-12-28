import type { Task, EffortLog } from '../types/index';
import { shownTrackers, countOn } from '../lib/trackers';

export type DoneEntry = { key: string; date: string; title: string; categoryId: string; minutes: number; source: 'tick' | 'log'; color?: string };

/** One list of "done things": counter ticks and loose time logs (agent "I spent X on Y", log-time). Task bars cover their own logs. */
export function looseLogs(effortLogs: EffortLog[], tasks: Task[]): EffortLog[] {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  return effortLogs.filter((l) => {
    if ((l.note || '').startsWith('habit:')) return false;
    const t = l.taskId ? byId.get(l.taskId) : undefined;
    return !(t && (t.dueDate === l.date || (t.completedAt || '').slice(0,10) === l.date));
  });
}
export function logTitle(l: EffortLog, catName: string): string {
  const n = (l.note || '').trim();
  if (!n) return `${catName} time`;
  return n.split(' · ')[0] || `${catName} time`;
}
export function entriesOn(date: string, trk: any, trackers: any[], logs: EffortLog[], tasks: Task[], catName: (id: string) => string): DoneEntry[] {
  const out: DoneEntry[] = [];
  trackers.forEach((t) => { if (countOn(trk, t.id, date) > 0) out.push({ key: 't' + t.id, date, title: t.name, categoryId: t.categoryId || '', minutes: t.minutes || 0, source: 'tick', color: t.color }); });
  looseLogs(logs, tasks).filter((l) => l.date === date).forEach((l) => out.push({ key: 'l' + l.id, date, title: logTitle(l, catName(l.categoryId)), categoryId: l.categoryId, minutes: l.minutes, source: 'log' }));
  return out;
}
export { shownTrackers };
