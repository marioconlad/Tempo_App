import type { Category, Task } from '../types';

/**
 * Real lengths of course modules, in minutes, keyed by module number.
 * BIDA (CFI Business Intelligence & Data Analyst): from the CFI course page, Dec 2026.
 * Core 09 is 76 % done, so only the remaining ~1.5 h is planned.
 */
export const COURSE_MINUTES: Record<string, Record<number, number>> = {
  BIDA: { 9: 90, 10: 120, 11: 120, 12: 360, 13: 390, 14: 90, 15: 360, 16: 300, 17: 180 },
};
const FLAG = 'tempo_course_durations_v1';

/** Module number at the start of a title: "10. SQL Case Study", "Core 10 SQL…", "10 - SQL…". */
const moduleNo = (title: string): number | null => {
  const m = (title || '').trim().match(/^(?:core\s*)?0*(\d{1,2})(?:[.\s:)-]|$)/i);
  return m ? Number(m[1]) : null;
};

/**
 * One-time update: gives the open course tasks their real duration, so planning counts them correctly
 * (a 6 h module is not a one-evening task). Runs once per table version; later manual edits are kept.
 * Returns the changed task list, or null when there is nothing to do.
 */
export function applyCourseDurations(tasks: Task[], categories: Category[]): Task[] | null {
  try {
    if (localStorage.getItem(FLAG)) return null;
  } catch {
    return null;
  }
  if (!tasks.length || !categories.length) return null;
  let changed = false;
  const next = tasks.map((t) => {
    const cat = categories.find((c) => c.id === t.categoryId);
    const code = Object.keys(COURSE_MINUTES).find((k) => cat && (cat.name.toUpperCase() === k || String(cat.type || '').toUpperCase() === k));
    if (!code || t.completed) return t;
    const n = moduleNo(t.title);
    const mins = n !== null ? COURSE_MINUTES[code][n] : undefined;
    if (!mins || t.duration === mins) return t;
    changed = true;
    return { ...t, duration: mins, updatedAt: new Date().toISOString() };
  });
  try {
    localStorage.setItem(FLAG, new Date().toISOString());
  } catch {
    /* ignore */
  }
  return changed ? next : null;
}
