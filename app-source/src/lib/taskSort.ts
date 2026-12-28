import { useCallback, useState } from 'react';
import { Task } from '../types';

export type SortField = 'manual' | 'title' | 'date' | 'added';
export type SortDir = 'asc' | 'desc';

export const SORT_LABELS: Record<SortField, string> = {
  manual: 'Manual',
  title: 'Title / number',
  date: 'Date',
  added: 'Date added',
};

const manualCmp = (a: Task, b: Task) => {
  if (a.order !== undefined && b.order !== undefined) return a.order - b.order;
  if (a.order !== undefined) return -1;
  if (b.order !== undefined) return 1;
  return (b.createdAt || '').localeCompare(a.createdAt || '');
};

/** Sorts a copy of the list. Titles use natural order, so 6.2 comes before 6.10. Undated items always go last on Date. */
export function sortTasksBy(list: Task[], field: SortField, dir: SortDir): Task[] {
  if (field === 'manual') return [...list].sort(manualCmp);
  const sign = dir === 'asc' ? 1 : -1;
  return [...list].sort((a, b) => {
    switch (field) {
      case 'title':
        return sign * (a.title || '').localeCompare(b.title || '', undefined, { numeric: true, sensitivity: 'base' });
      case 'date': {
        if (!a.dueDate && !b.dueDate) return 0;
        if (!a.dueDate) return 1;
        if (!b.dueDate) return -1;
        let c = a.dueDate.localeCompare(b.dueDate);
        if (c === 0) c = (a.dueTime || '').localeCompare(b.dueTime || '');
        if (c === 0) c = (a.title || '').localeCompare(b.title || '', undefined, { numeric: true });
        return sign * c;
      }
      case 'added':
        return sign * (a.createdAt || '').localeCompare(b.createdAt || '');
    }
    return 0;
  });
}

/** Sort preference saved per screen */
export function useTaskSort(scope: string) {
  const fk = `tempo_sort_field_${scope}`;
  const dk = `tempo_sort_dir_${scope}`;
  const [field, setFieldState] = useState<SortField>(() => {
    try {
      return (localStorage.getItem(fk) as SortField) || 'manual';
    } catch {
      return 'manual';
    }
  });
  const [dir, setDirState] = useState<SortDir>(() => {
    try {
      return (localStorage.getItem(dk) as SortDir) || 'asc';
    } catch {
      return 'asc';
    }
  });
  const setField = useCallback((f: SortField) => {
    setFieldState(f);
    try { localStorage.setItem(fk, f); } catch { /* ignore */ }
  }, [fk]);
  const setDir = useCallback((d: SortDir) => {
    setDirState(d);
    try { localStorage.setItem(dk, d); } catch { /* ignore */ }
  }, [dk]);
  return { field, dir, setField, setDir };
}

/** True while the user is typing in a text box, where Cmd+A must keep selecting text */
export function isTextEntry(el: Element | null): boolean {
  if (!el) return false;
  const h = el as HTMLElement;
  if (h.isContentEditable) return true;
  if (el.tagName === 'TEXTAREA') return true;
  if (el.tagName === 'INPUT') {
    const t = ((el as HTMLInputElement).type || 'text').toLowerCase();
    return ['text', 'search', 'email', 'url', 'tel', 'password', 'number'].includes(t);
  }
  return false;
}
