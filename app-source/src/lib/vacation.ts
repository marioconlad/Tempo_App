import { useEffect, useState } from 'react';

/**
 * One app-wide vacation switch. While on (and for past vacation ranges):
 * - items due on a vacation day are never counted as overdue (a pass, not a failure)
 * - streaks (Report, Mind, habits) pause instead of breaking
 * - habit goals shrink to the working days of the week, and habit reminders stop
 * You can still log hours, tasks and habits as usual.
 */
export interface VacRange {
  from: string;
  to?: string; // open-ended while the switch is on
}
const KEY = 'tempo_vacation_v1';
const EVT = 'tempo-vacation-changed';

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const shift = (day: string, n: number) => {
  const d = new Date(day + 'T12:00:00');
  d.setDate(d.getDate() + n);
  return iso(d);
};

export const loadVacations = (): VacRange[] => {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(v) ? v.filter((r) => r && typeof r.from === 'string') : [];
  } catch {
    return [];
  }
};
const save = (r: VacRange[]) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(r));
  } catch {
    /* ignore */
  }
  window.dispatchEvent(new Event(EVT));
};
export const replaceVacations = (raw: any) => Array.isArray(raw) && save(raw.filter((r: any) => r && typeof r.from === 'string'));

export const isVacationDay = (date: string, ranges: VacRange[] = loadVacations()) => ranges.some((v) => v.from <= date && (!v.to || date <= v.to));
export const isVacationNow = (ranges: VacRange[] = loadVacations()) => ranges.some((v) => !v.to);
export const vacationSince = (ranges: VacRange[] = loadVacations()) => ranges.find((v) => !v.to)?.from;

/** On: starts today, open-ended. Off: ends yesterday (a vacation started today is simply dropped). */
export const setVacationNow = (on: boolean, today: string = iso(new Date())) => {
  const list = [...loadVacations()];
  if (on) {
    if (!list.some((v) => !v.to)) list.push({ from: today });
  } else {
    const y = shift(today, -1);
    for (let i = list.length - 1; i >= 0; i--) {
      if (list[i].to) continue;
      if (list[i].from > y) list.splice(i, 1);
      else list[i] = { ...list[i], to: y };
    }
  }
  save(list);
};
export const toggleVacation = () => setVacationNow(!isVacationNow());

/** Overdue = open, due before today, and the due day was not a vacation day. */
export const isOverdue = (t: { completed?: boolean; dueDate?: string }, today: string) =>
  !t.completed && !!t.dueDate && t.dueDate < today && !isVacationDay(t.dueDate);

export function useVacation() {
  const [r, setR] = useState(loadVacations);
  useEffect(() => {
    const f = () => setR(loadVacations());
    window.addEventListener(EVT, f);
    window.addEventListener('storage', f);
    return () => {
      window.removeEventListener(EVT, f);
      window.removeEventListener('storage', f);
    };
  }, []);
  return { ranges: r, on: isVacationNow(r), since: vacationSince(r) };
}
