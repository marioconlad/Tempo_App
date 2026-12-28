import { useApp } from '../context/AppContext';
import { useToday } from '../lib/useToday';
import type { Task, TaskUnit } from '../types';

/** n sessions that add up to `total` minutes, keeping sessions already done. */
export function makeUnits(t: Pick<Task, 'id' | 'units'>, total: number, n: number): TaskUnit[] {
  const done = (t.units || []).filter((u) => u.done);
  const left = Math.max(0, total - done.reduce((m, u) => m + u.minutes, 0));
  const k = Math.max(0, n - done.length);
  // sessions in 15-minute steps that add up exactly to what is left (the first ones get the extra quarter hours)
  const q = Math.round(left / 15), baseQ = k ? Math.floor(q / k) : 0, extra = k ? q - baseQ * k : 0;
  const stamp = Date.now().toString(36);
  const open: TaskUnit[] = Array.from({ length: k }, (_, i) => ({ id: `u_${t.id.slice(-6)}_${stamp}_${i}`, minutes: Math.max(15, (baseQ + (i < extra ? 1 : 0)) * 15) }));
  return [...done, ...open];
}

/** Tick a session off (logs its minutes today) or back on (removes that log). All ticked = task done. */
export function useUnitToggle() {
  const { updateTask, addEffortLog, removeEffortLog, toggleTaskCompletion } = useApp();
  const today = useToday();
  return async (t: Task, unitId: string) => {
    const units = (t.units || []).map((u) => ({ ...u }));
    const u = units.find((x) => x.id === unitId);
    if (!u) return;
    if (!u.done) {
      u.logId = addEffortLog({ date: today, minutes: u.minutes, categoryId: t.categoryId, taskId: t.id, note: 'session' });
      u.done = true;
    } else {
      if (u.logId) removeEffortLog(u.logId);
      u.done = false;
      delete u.logId;
    }
    const allDone = units.every((x) => x.done);
    await updateTask(t.id, { units }, `${u.done ? 'Ticked' : 'Unticked'} a session of "${t.title}"`);
    if (allDone !== !!t.completed) await toggleTaskCompletion(t.id);
  };
}
