import { addCount } from '../lib/trackers';
import { Task } from '../types';
import { ProposedChange } from './validator';
import { updateAgentLog } from './log';

export interface ApplyContext {
  addTask: (taskData: Partial<Task>) => Promise<any>;
  /** one save for many new items (used when it is available) */
  addTasksBulk?: (list: Partial<Task>[]) => Promise<string[]>;
  updateTask: (id: string, updates: Partial<Task>) => Promise<void>;
  deleteTask: (id: string) => Promise<void>;
  defaultCategoryId: string;
  addEffortLog?: (entry: { date: string; minutes: number; categoryId: string; taskId?: string; note?: string }) => string;
  /** Current tasks, used to remember previous values so the apply can be undone. */
  tasks?: Task[];
  /** op 'project': creates a course project; categories lists the existing ones */
  addCategory?: (data: { name: string; color?: string; icon?: string }) => Promise<string>;
  categories?: { id: string; name: string }[];
  fallbackCategoryId?: string;
}

export interface UndoRecord {
  id: string;
  prev: Partial<Task>;
}

export interface ApplyResult {
  appliedCount: number;
  rejectedIds: string[];
  /** Previous values of every updated task, for "Undo last apply" */
  updated: UndoRecord[];
  /** Ids of time logs created, removed again on undo */
  logged: string[];
  /** Items deleted, re-created on undo */
  deleted: Partial<Task>[];
  /** Habit counters raised (Sport, Jobs), lowered again on undo */
  counted: { trackerId: string; date: string; n: number }[];
  /** Ids of projects created, removed again on undo */
  projects: string[];
}

/**
 * Applies only user-selected changes through the existing AppContext CRUD actions.
 * Never writes to localStorage directly, ensuring Firestore syncing and undo/redo work seamlessly.
 * Newly created items receive the description "Created by agent" and the run id.
 */
export async function applyProposedChanges(
  selectedChanges: ProposedChange[],
  allProposedChanges: ProposedChange[],
  runId: string,
  logId: string,
  ctx: ApplyContext
): Promise<ApplyResult> {
  let appliedCount = 0;
  const updated: UndoRecord[] = [];
  const logged: string[] = [];
  const deleted: Partial<Task>[] = [];
  const counted: { trackerId: string; date: string; n: number }[] = [];
  const projects: string[] = [];
  const newCat = new Map<string, string>();
  const pendingAdds: Partial<Task>[] = [];
  const appliedSet = new Set(selectedChanges);

  // Compute rejected ids
  const rejectedIds: string[] = [];
  allProposedChanges.forEach((c) => {
    if (!appliedSet.has(c) && c.item_id) {
      rejectedIds.push(c.item_id);
    }
  });

  for (const change of selectedChanges) {
    if (change.op === 'project') {
      const name = (change.fields?.title || '').trim();
      if (!name || !ctx.addCategory) continue;
      const have = ctx.categories?.find((c) => c.name.trim().toLowerCase() === name.toLowerCase());
      if (have) { newCat.set(name.toLowerCase(), have.id); continue; }
      const id = await ctx.addCategory({ name, color: change.fields?.color, icon: change.fields?.icon });
      newCat.set(name.toLowerCase(), id);
      projects.push(id);
      appliedCount++;
    } else if (change.op === 'add') {
      const title = change.fields?.title?.trim() || 'New Agent Task';
      let categoryId = change.fields?.categoryId || ctx.defaultCategoryId;
      if (String(categoryId).startsWith('new:')) categoryId = newCat.get(String(categoryId).slice(4).toLowerCase()) || ctx.fallbackCategoryId || ctx.defaultCategoryId;
      const itemType = change.fields?.itemType === 'goal' ? 'goal' : 'reminder';
      const dueDate = change.fields?.dueDate || undefined;
      const dueTime = change.fields?.dueTime || undefined;
      const duration =
        change.fields?.duration !== undefined ? Number(change.fields.duration) : undefined;
      const priority = (change.fields?.priority as any) || 'medium';
      const status = (change.fields?.status as any) || 'todo';

      const newItem: Partial<Task> = {
        title,
        categoryId,
        itemType,
        dueDate,
        dueTime,
        duration,
        priority,
        status,
        // items the agent puts in the Mind category are wellbeing items, private to the Mind page
        ...(/(^|_)MEN$/i.test(String(categoryId)) ? { wellbeing: true } : {}),
        ...(change.fields?.reminder ? { reminderEnabled: true } : {}),
        description: `Created by agent (run: ${runId})${change.fields?.notes ? ' ' + change.fields.notes : ''}`,
      };
      if (ctx.addTasksBulk) pendingAdds.push(newItem); else await ctx.addTask(newItem);
      appliedCount++;
    } else if (change.op === 'move' || change.op === 'update') {
      if (change.item_id) {
        const updates: Partial<Task> = {};
        if (change.fields?.title !== undefined) updates.title = change.fields.title;
        if (change.fields?.categoryId !== undefined) updates.categoryId = change.fields.categoryId;
        if (change.fields?.itemType !== undefined) updates.itemType = change.fields.itemType;
        if (change.fields?.dueDate !== undefined) updates.dueDate = change.fields.dueDate;
        if (change.fields?.dueTime !== undefined) updates.dueTime = change.fields.dueTime;
        if (change.fields?.duration !== undefined) updates.duration = Number(change.fields.duration);
        if (change.fields?.totalMinutes !== undefined) updates.totalMinutes = Number(change.fields.totalMinutes);
        if (change.fields?.units !== undefined) updates.units = change.fields.units;
        if (change.fields?.priority !== undefined) updates.priority = change.fields.priority as any;
        if (change.fields?.status !== undefined) updates.status = change.fields.status as any;
        if (change.fields?.status === 'completed') { updates.completed = true; updates.completedAt = new Date().toISOString(); }

        const before = ctx.tasks?.find((t) => t.id === change.item_id);
        if (before) {
          const prev: Record<string, any> = {};
          (Object.keys(updates) as (keyof Task)[]).forEach((k) => {
            const v = before[k];
            // '' is how Tempo itself marks a cleared date/time
            prev[k as string] = v === undefined && (k === 'dueDate' || k === 'dueTime') ? '' : v;
          });
          updated.push({ id: change.item_id, prev });
        }
        await ctx.updateTask(change.item_id, updates);
        appliedCount++;
      }
    } else if (change.op === 'delete') {
      if (change.item_id) {
        const before = ctx.tasks?.find((t) => t.id === change.item_id);
        if (before) deleted.push({ ...before });
        await ctx.deleteTask(change.item_id);
        appliedCount++;
      }
    } else if (change.op === 'count') {
      // habit counter: item_id is the tracker id, minutes holds how many (sessions, applications)
      const n = Math.round(Number(change.fields?.minutes) || 0);
      const date = change.fields?.date || new Date().toISOString().slice(0, 10);
      if (change.item_id && n > 0) {
        addCount(change.item_id, date, n);
        counted.push({ trackerId: change.item_id, date, n });
        appliedCount++;
      }
    } else if (change.op === 'log') {
      const minutes = Number(change.fields?.minutes);
      if (ctx.addEffortLog && minutes > 0 && change.fields?.categoryId) {
        const id = ctx.addEffortLog({
          date: change.fields.date || new Date().toISOString().slice(0, 10),
          minutes,
          categoryId: change.fields.categoryId,
          taskId: change.item_id || undefined,
          note: change.fields.title || undefined,
        });
        logged.push(id);
        appliedCount++;
      }
    }
  }

  if (pendingAdds.length) await ctx.addTasksBulk!(pendingAdds);

  // Update audit log with final applied count and rejected ids
  updateAgentLog(logId, {
    appliedCount,
    rejectedIds,
  });

  return {
    appliedCount,
    rejectedIds,
    updated,
    logged,
    counted,
    deleted,
    projects,
  };
}
