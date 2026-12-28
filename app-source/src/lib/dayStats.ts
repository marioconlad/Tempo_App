import { useMemo } from 'react';
import { useApp, isMenCategory } from '../context/AppContext';
import { Task } from '../types';
import { completionDate, dayMinutes } from './timeUse';

/** Items that count toward done/hours everywhere: not MEN, not repeating habits. */
export const isCountable = (t: Task): boolean => !isMenCategory(t.categoryId) && !(t.frequency && t.frequency !== 'once');
export const notCountable = (t: Task): boolean => !isCountable(t);

/** Single source for the Plan header, ring, weekly chart and Calendar. */
export function useDayStatsFn() {
  const { tasks, effortLogs } = useApp();
  return useMemo(() => {
    return (date: string) => {
      const m = dayMinutes(date, tasks, effortLogs, notCountable);
      const counted = tasks.filter(isCountable);
      const doneIds = new Set(counted.filter((t) => t.completed && completionDate(t) === date).map((t) => t.id));
      const scheduledIds = new Set(counted.filter((t) => t.dueDate === date).map((t) => t.id));
      doneIds.forEach((id) => scheduledIds.add(id));
      const done = doneIds.size;
      const scheduled = scheduledIds.size;
      return {
        minutes: m.minutes,
        done,
        scheduled,
        noDuration: m.noDuration,
        pct: scheduled > 0 ? Math.round((done / scheduled) * 100) : 0,
      };
    };
  }, [tasks, effortLogs]);
}
