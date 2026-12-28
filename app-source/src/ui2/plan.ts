import type { EffortLog, Task } from '../types';
import { addDays } from './util';

/** Logged minutes on a task (all effort logs that name it). */
export const loggedMin = (taskId: string, logs: EffortLog[]) => logs.reduce((s, l) => (l.taskId === taskId ? s + (l.minutes || 0) : s), 0);
/** The whole job: totalMinutes if set, else the single duration. */
export const totalMin = (t: Task) => t.totalMinutes || t.duration || 0;
/** What is left. Never below zero. */
export const remainingMin = (t: Task, logs: EffortLog[]) => Math.max(0, totalMin(t) - (t.totalMinutes ? loggedMin(t.id, logs) : 0));

export const hm = (m: number) => {
  if (!m) return '0h';
  if (m < 60) return `${Math.round(m)}min`;
  const h = m / 60;
  return `${Number.isInteger(h) ? h : h.toFixed(1)}h`;
};

const DAY = 86400000;
export const dayIdx = (base: string, date: string) => Math.round((new Date(date + 'T12:00:00').getTime() - new Date(base + 'T12:00:00').getTime()) / DAY);
export const dateAt = (base: string, idx: number) => addDays(base, Math.floor(idx + 1e-6));

export interface Node {
  id: string;
  es: number; // earliest start (days from base)
  ef: number; // earliest finish
  ls: number; // latest start without moving the chain's end
  lf: number;
  slack: number; // days this task can slip without moving the end
  dur: number; // days of remaining work
  critical: boolean;
  linked: boolean; // part of a chain (has a predecessor or a successor)
  pushed: boolean; // starts later than its own date because of a predecessor
}
export interface Plan {
  base: string;
  nodes: Map<string, Node>;
  ends: { end: number; ids: string[] }[]; // one per chain: finish day and the tasks on its critical path
}

/** Open parts that have their own day, in date order. */
export const datedUnits = (t: Task) => (t.completed ? [] : (t.units || []).filter((u) => u.date && !u.done).sort((a, b) => a.date!.localeCompare(b.date!)));

/** Days of work a task still needs at `hpd` hours a day. Finished tasks take no time. */
export const durDays = (t: Task, logs: EffortLog[], hpd: number) => {
  if (t.completed) return 0;
  const du = datedUnits(t);
  if (du.length) {
    // parts on their own days: the bar runs from the first part to the end of the last one
    const last = du[du.length - 1];
    return dayIdx(du[0].date!, last.date!) + Math.min(1, Math.max(0.25, last.minutes / (hpd * 60)));
  }
  const rem = t.totalMinutes ? remainingMin(t, logs) : t.duration || 60;
  return Math.max(15, rem) / (hpd * 60);
};

/** Would linking from → to create a loop? (to already leads to from) */
export const makesLoop = (tasks: Task[], from: string, to: string) => {
  if (from === to) return true;
  const succ = new Map<string, string[]>();
  tasks.forEach((t) => (t.dependencies || []).forEach((d) => succ.set(d, [...(succ.get(d) || []), t.id])));
  const seen = new Set<string>();
  const stack = [to];
  while (stack.length) {
    const x = stack.pop()!;
    if (x === from) return true;
    if (seen.has(x)) continue;
    seen.add(x);
    (succ.get(x) || []).forEach((y) => stack.push(y));
  }
  return false;
};

/**
 * Critical path, finish-to-start. Each task starts on its own date or when all its predecessors are finished,
 * whichever is later. Every chain (tasks joined by arrows) gets its own end date and its own longest path.
 */
export function computePlan(all: Task[], logs: EffortLog[], hpd: number, base: string): Plan {
  const dated = all.filter((t) => t.dueDate);
  const byId = new Map(dated.map((t) => [t.id, t]));
  const preds = new Map<string, string[]>();
  const succs = new Map<string, string[]>();
  dated.forEach((t) => {
    const ps = (t.dependencies || []).filter((d) => byId.has(d) && d !== t.id);
    preds.set(t.id, ps);
    ps.forEach((p) => succs.set(p, [...(succs.get(p) || []), t.id]));
  });
  // topological order (Kahn). Anything left in a loop keeps only its own date.
  const indeg = new Map(dated.map((t) => [t.id, preds.get(t.id)!.length]));
  const order: string[] = [];
  const q = dated.filter((t) => indeg.get(t.id) === 0).map((t) => t.id);
  while (q.length) {
    const x = q.shift()!;
    order.push(x);
    (succs.get(x) || []).forEach((y) => { indeg.set(y, indeg.get(y)! - 1); if (indeg.get(y) === 0) q.push(y); });
  }
  const inLoop = dated.filter((t) => !order.includes(t.id)).map((t) => t.id);
  inLoop.forEach((id) => { preds.set(id, []); order.push(id); });

  const nodes = new Map<string, Node>();
  order.forEach((id) => {
    const t = byId.get(id)!;
    const du = datedUnits(t);
    const own = du.length ? dayIdx(base, du[0].date!) : dayIdx(base, t.dueDate!);
    const dur = durDays(t, logs, hpd);
    const pEf = Math.max(-Infinity, ...preds.get(id)!.map((p) => nodes.get(p)!.ef));
    const es = Math.max(own, pEf);
    const linked = !inLoop.includes(id) && (preds.get(id)!.length > 0 || (succs.get(id) || []).length > 0); // tasks caught in a loop are not part of a chain
    nodes.set(id, { id, es, ef: es + dur, ls: es, lf: es + dur, slack: 0, dur, critical: false, linked, pushed: pEf > own + 1e-6 });
  });

  // chains = connected groups of linked tasks
  const comp = new Map<string, number>();
  let k = 0;
  dated.forEach((t) => {
    if (comp.has(t.id) || !nodes.get(t.id)!.linked) return;
    const stack = [t.id];
    while (stack.length) {
      const x = stack.pop()!;
      if (comp.has(x)) continue;
      comp.set(x, k);
      [...(preds.get(x) || []), ...(succs.get(x) || [])].forEach((y) => stack.push(y));
    }
    k++;
  });
  const ends: Plan['ends'] = [];
  for (let c = 0; c < k; c++) {
    const ids = order.filter((id) => comp.get(id) === c);
    const end = Math.max(...ids.map((id) => nodes.get(id)!.ef));
    [...ids].reverse().forEach((id) => {
      const n = nodes.get(id)!;
      const ss = (succs.get(id) || []).filter((s) => comp.get(s) === c);
      n.lf = ss.length ? Math.min(...ss.map((s) => nodes.get(s)!.ls)) : end;
      n.ls = n.lf - n.dur;
      n.slack = Math.max(0, n.ls - n.es);
      n.critical = n.slack < 0.01;
    });
    ends.push({ end, ids: ids.filter((id) => nodes.get(id)!.critical) });
  }
  return { base, nodes, ends };
}

/** After a move: successors that would now start before their predecessors finish get a later date. */
export function pushedDates(all: Task[], logs: EffortLog[], hpd: number, base: string): { id: string; updates: Partial<Task> }[] {
  const plan = computePlan(all, logs, hpd, base);
  const out: { id: string; updates: Partial<Task> }[] = [];
  all.forEach((t) => {
    const n = plan.nodes.get(t.id);
    if (!n || !t.dueDate || !n.pushed) return;
    const d = dateAt(base, n.es);
    const du = datedUnits(t);
    if (du.length) {
      const delta = Math.floor(n.es + 1e-6) - dayIdx(base, du[0].date!);
      if (delta > 0) out.push({ id: t.id, updates: { dueDate: d, units: (t.units || []).map((u) => (u.date && !u.done ? { ...u, date: addDays(u.date, delta) } : u)) } });
    } else if (d > t.dueDate) out.push({ id: t.id, updates: { dueDate: d } });
  });
  return out;
}

/** Hours a day you put into one task (Gantt setting). */
export const getHpd = () => { try { return Math.max(0.5, Number(localStorage.getItem('tempo_gantt_hpd')) || 2); } catch { return 2; } };
export const setHpd = (v: number) => { try { localStorage.setItem('tempo_gantt_hpd', String(v)); } catch { /* ignore */ } };

const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const p2 = (n: number) => String(n).padStart(2, '0');

/**
 * Move several tasks at once.
 * With a time: they line up one after another from that time on that day (each takes its session length, else 30 min).
 * Date only: the earliest goes to that date and the others keep their distance from it; undated ones land on the date.
 * Chains are kept valid: successors that would start too early move later.
 */
export function movePatches(all: Task[], ids: string[], date: string, time: string | undefined, logs: EffortLog[]) {
  const picked = all.filter((t) => ids.includes(t.id)).sort((a, b) => ((a.dueDate || '9999') + (a.dueTime || '99:99')).localeCompare((b.dueDate || '9999') + (b.dueTime || '99:99')) || (a.order ?? 0) - (b.order ?? 0));
  const patches = new Map<string, Partial<Task>>();
  if (time) {
    let m = toMin(time);
    picked.forEach((t) => {
      const mm = Math.min(m, 23 * 60 + 45);
      patches.set(t.id, { dueDate: date, dueTime: `${p2(Math.floor(mm / 60))}:${p2(mm % 60)}` });
      m += t.duration || 30;
    });
  } else {
    const dated = picked.filter((t) => t.dueDate).map((t) => t.dueDate!).sort();
    const first = dated[0];
    picked.forEach((t) => patches.set(t.id, { dueDate: t.dueDate && first ? addDays(date, dayIdx(first, t.dueDate)) : date }));
  }
  // tasks with parts on their own days: the parts travel with the task
  patches.forEach((pt, id) => {
    const t = all.find((x) => x.id === id);
    const du = t ? datedUnits(t) : [];
    if (t && du.length && pt.dueDate) {
      const delta = dayIdx(du[0].date!, pt.dueDate);
      if (delta) pt.units = (t.units || []).map((u) => (u.date && !u.done ? { ...u, date: addDays(u.date, delta) } : u));
    }
  });
  const next = all.map((t) => (patches.has(t.id) ? { ...t, ...patches.get(t.id) } : t));
  pushedDates(next, logs, getHpd(), date).forEach((p) => patches.set(p.id, { ...(patches.get(p.id) || {}), ...p.updates }));
  return [...patches].map(([id, updates]) => ({ id, updates }));
}
