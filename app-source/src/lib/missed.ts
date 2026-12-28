import { Task } from '../types';
import { isEventTask } from './display';

/**
 * Missed items: a planned (dated, one-off) item that was not done by its day.
 * It goes back to the backlog: the date is cleared, the planned day is kept in missedFrom,
 * and the item is shown with a small "!" until it is done or planned again.
 * Events (classes, meetings), repeating reminders, goals and habits are left alone.
 */
export const canGoBack = (t: Task) =>
  t.itemType === 'reminder' && !t.completed && !(t.repeatDays && t.repeatDays.length) && !isEventTask(t);

export const isMissed = (t: Task) => !!t.missedFrom && !t.dueDate && !t.completed;

/** Returns the updated list, or null when nothing changed. */
export const sweepMissed = (tasks: Task[], today: string): Task[] | null => {
  let changed = false;
  const at = new Date().toISOString();
  const next = tasks.map((t) => {
    // any day that has passed, vacation days included: what was not done goes back to the backlog
    if (canGoBack(t) && t.dueDate && t.dueDate < today) {
      changed = true;
      return { ...t, missedFrom: t.dueDate, dueDate: undefined, dueTime: undefined, status: 'todo' as const, dayRank: undefined, dayRankDate: undefined, updatedAt: at };
    }
    if (t.missedFrom && (t.dueDate || t.completed)) {
      changed = true;
      return { ...t, missedFrom: undefined, updatedAt: at };
    }
    return t;
  });
  return changed ? next : null;
};

/** Small red "!" marker. */
export const MISSED_MARK = '!';
