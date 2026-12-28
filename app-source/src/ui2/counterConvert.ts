import type { Task, EffortLog, Category } from '../types';
import { addCount, deleteTracker, saveHabit, updateTracker } from '../lib/trackers';
import { completionDate } from '../lib/timeUse';

interface App {
  tasks: Task[];
  categories: Category[];
  effortLogs: EffortLog[];
  addEffortLog: (e: Omit<EffortLog, 'id' | 'createdAt'>) => string;
  removeEffortLog: (id: string) => void;
  bulkDeleteTasks: (ids: string[]) => Promise<void>;
  restoreTasks: (items: Task[]) => Promise<void>;
  triggerToast: (msg: string, label?: string, fn?: () => void) => void;
}

/** Groups of 2+ open-or-done tasks with the same title in the same project (e.g. seven "Swimming"). */
export const repeatedGroups = (tasks: Task[]) => {
  const m = new Map<string, Task[]>();
  tasks.forEach((t) => {
    if (t.itemType === 'habit' || /^\s*\d+(\.\d+)*[.)]?\s/.test(t.title)) return;
    const k = t.categoryId + '|' + t.title.trim().toLowerCase();
    m.set(k, [...(m.get(k) || []), t]);
  });
  return [...m.values()].filter((g) => g.length >= 2);
};

/**
 * One click: the tasks become ONE weekly-counter row.
 * Done tasks become ticks on the day they were done (their time stays in Report), open ones are removed. Undo puts everything back.
 */
export async function convertToCounter(app: App, ids: string[]): Promise<boolean> {
  const group = app.tasks.filter((t) => ids.includes(t.id));
  if (group.length < 2) return false;
  const first = group[0];
  const cat = app.categories.find((c) => c.id === first.categoryId);
  const mins = group.map((t) => t.duration || 0).filter(Boolean);
  const minutes = mins.length ? mins.sort((a, b) => mins.filter((v) => v === b).length - mins.filter((v) => v === a).length)[0] : 0;
  const trackerId = saveHabit({ name: first.title, color: cat?.color || '#8E8E93', remindAt: '', days: [], noGoal: true, minutes, categoryId: first.categoryId });
  if (!trackerId) return false;
  // tasks that counted for Mind keep counting: the row carries the flag
  if (group.some((t) => t.wellbeing)) updateTracker(trackerId, { wellbeing: true });
  const addedLogs: string[] = [];
  const ticked: string[] = [];
  group.filter((t) => t.completed).forEach((t) => {
    const date = completionDate(t as any);
    if (!date) return;
    if (!ticked.includes(date)) { addCount(trackerId, date, 1); ticked.push(date); }
    // a done task without its own log counted by its duration: keep that time as a log so deleting the task loses nothing
    const own = app.effortLogs.some((l) => l.taskId === t.id);
    if (!own && (t.duration || minutes)) addedLogs.push(app.addEffortLog({ date, minutes: t.duration || minutes, categoryId: t.categoryId, note: 'habit:' + trackerId }));
  });
  await app.bulkDeleteTasks(group.map((t) => t.id));
  app.triggerToast(`Turned ${group.length} "${first.title}" tasks into one counter row (${ticked.length} done day${ticked.length === 1 ? '' : 's'} ticked)`, 'Undo', async () => {
    await app.restoreTasks(group);
    addedLogs.forEach((id) => app.removeEffortLog(id));
    deleteTracker(trackerId);
  });
  return true;
}
