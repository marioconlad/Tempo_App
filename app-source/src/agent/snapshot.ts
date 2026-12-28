import { Task, Category, HabitLog } from '../types';

export interface SnapshotTask {
  id: string;
  categoryId: string;
  title: string;
  itemType: string;
  status: string;
  priority?: string;
  dueDate?: string;
  dueTime?: string;
  missed_from?: string;
  duration?: number;
  completed?: boolean;
  order?: number;
  targetValue?: number;
  currentValue?: number;
  unit?: string;
}

export interface SnapshotCategory {
  id: string;
  name: string;
}

export interface SnapshotHabitLog {
  taskId: string;
  categoryId?: string;
  date: string;
  completed: boolean;
}

export interface AppSnapshot {
  today: {
    dateTime: string;
    date: string;
    time: string;
    dayOfWeek: string;
    timezone: 'Europe/Berlin';
  };
  tasks: SnapshotTask[];
  categories: SnapshotCategory[];
  habitLogs: SnapshotHabitLog[];
}

/**
 * Helper to get current date & time in Europe/Berlin timezone
 */
export function getEuropeBerlinDateTime(): {
  dateTime: string;
  date: string;
  time: string;
  dayOfWeek: string;
  timezone: 'Europe/Berlin';
} {
  const now = new Date();

  // Format YYYY-MM-DD
  const dateParts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Berlin',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now); // e.g. "2026-11-02"

  // Format HH:mm
  const timeParts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Berlin',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(now); // e.g. "10:45"

  // Weekday
  const dayOfWeek = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Europe/Berlin',
    weekday: 'long',
  }).format(now); // e.g. "Monday"

  return {
    dateTime: `${dateParts}T${timeParts}:00 (Europe/Berlin)`,
    date: dateParts,
    time: timeParts,
    dayOfWeek,
    timezone: 'Europe/Berlin',
  };
}

/**
 * Builds a sanitized, strictly allowlisted snapshot of the app data.
 * EXCLUDES COMPLETELY:
 * - Burns Checklist and any mental health / CBT data
 * - Any task where task.wellbeing is true
 * - Any MEN category tasks (categoryId === 'CAT_MEN' || categoryId === 'MEN')
 * - description
 * - link
 * - userId
 * - Any other field not in the strict allowlist
 */
export function buildSnapshot(
  tasks: Task[],
  categories: Category[],
  habitLogs: HabitLog[]
): AppSnapshot {
  const today = getEuropeBerlinDateTime();

  // Compute 14-day cutoff date in Europe/Berlin
  const now = new Date();
  const fourteenDaysAgo = new Date(now.getTime() - 14 * 24 * 60 * 60 * 1000);
  const cutoffDate = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Berlin',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(fourteenDaysAgo);

  // Filter and map tasks with STRICT ALLOWLIST
  const safeTasks: SnapshotTask[] = tasks
    .filter((t) => {
      // Exclude every task where wellbeing is true or in MEN category
      if (t.wellbeing) return false;
      const cat = String(t.categoryId || '').toUpperCase().trim();
      if (cat === 'CAT_MEN' || cat === 'MEN') return false;
      return true;
    })
    .map((t) => {
      const allowed: SnapshotTask = {
        id: String(t.id),
        categoryId: String(t.categoryId),
        title: String(t.title || ''),
        itemType: String(t.itemType || 'reminder'),
        status: String(t.status || 'todo'),
      };

      if (t.priority !== undefined) allowed.priority = String(t.priority);
      if (t.dueDate !== undefined && t.dueDate !== '') allowed.dueDate = String(t.dueDate);
      if (t.dueTime !== undefined && t.dueTime !== '') allowed.dueTime = String(t.dueTime);
      if (t.missedFrom && !t.dueDate && !t.completed) allowed.missed_from = String(t.missedFrom);
      if (t.duration !== undefined && typeof t.duration === 'number') allowed.duration = t.duration;
      if (t.completed !== undefined) allowed.completed = Boolean(t.completed);
      if (t.order !== undefined && typeof t.order === 'number') allowed.order = t.order;
      if (t.targetValue !== undefined && typeof t.targetValue === 'number') allowed.targetValue = t.targetValue;
      if (t.currentValue !== undefined && typeof t.currentValue === 'number') allowed.currentValue = t.currentValue;
      if (t.unit !== undefined && t.unit !== '') allowed.unit = String(t.unit);

      return allowed;
    });

  // Filter and map categories with STRICT ALLOWLIST
  const safeCategories: SnapshotCategory[] = categories
    .filter((c) => {
      const idUpper = String(c.id || '').toUpperCase().trim();
      const nameUpper = String(c.name || '').toUpperCase().trim();
      return idUpper !== 'CAT_MEN' && idUpper !== 'MEN' && nameUpper !== 'MEN';
    })
    .map((c) => ({
      id: String(c.id),
      name: String(c.name),
    }));

  // Filter habit logs from the last 14 days only with STRICT ALLOWLIST
  const safeHabitLogs: SnapshotHabitLog[] = (habitLogs || [])
    .filter((h) => {
      if (!h.date || h.date < cutoffDate) return false;
      // Exclude if it belongs to an excluded wellbeing / MEN category or task
      const cat = String(h.categoryId || '').toUpperCase().trim();
      if (cat === 'CAT_MEN' || cat === 'MEN') return false;
      return true;
    })
    .map((h) => ({
      taskId: String(h.taskId),
      ...(h.categoryId ? { categoryId: String(h.categoryId) } : {}),
      date: String(h.date),
      completed: Boolean(h.completed),
    }));

  return {
    today,
    tasks: safeTasks,
    categories: safeCategories,
    habitLogs: safeHabitLogs,
  };
}
