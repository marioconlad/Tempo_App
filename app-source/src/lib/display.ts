import { Task } from '../types';

/** True for items imported as calendar events (shown with a small blue clock). */
export const isEventTask = (t: Pick<Task, 'description'>): boolean => /^\s*event\b/i.test(t.description || '');

/** Subtext for a task without the technical parts (run ids, "Created by agent", kind prefix). */
export const cleanDescription = (d?: string): string =>
  (d || '')
    .replace(/\s*\(run:\s*[^)]*\)/gi, '')
    .replace(/^\s*(event|reminder|deadline)\.\s*/i, '')
    .replace(/Created by agent:?\s*/gi, '')
    .replace(/\s+/g, ' ')
    .replace(/[\s,.;:]+$/, '')
    .trim();

/** "Today", "Tomorrow", a weekday within the next week, otherwise "Oct 18". */
export const dueLabel = (iso: string | undefined, todayIso: string): string => {
  if (!iso) return '';
  const day = (s: string) => new Date(s + 'T12:00:00').getTime();
  const diff = Math.round((day(iso) - day(todayIso)) / 86400000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  if (diff === -1) return 'Yesterday';
  const d = new Date(iso + 'T12:00:00');
  if (diff > 1 && diff < 7) return d.toLocaleDateString('en-GB', { weekday: 'short' });
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
};
