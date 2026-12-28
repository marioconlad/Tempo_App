import { useEffect, useState } from 'react';
import { selectClick, setSelectAnchor } from '../lib/selection';
import type { Task } from '../types';

/**
 * One selection for the whole new layout (lists, board, day calendar, Gantt).
 * ⌘/Ctrl-click adds or removes a task, ⇧-click selects the range on screen.
 * Rows carry data-task-id so the range follows what is visible.
 */
let sel = new Set<string>();
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

export const getSel = () => sel;
export const setSel = (next: Set<string> | string[]) => {
  sel = new Set(next);
  emit();
};
export const clearSel = () => {
  if (sel.size === 0) return;
  sel = new Set();
  setSelectAnchor(null);
  emit();
};
export const isMulti = (e: { metaKey?: boolean; ctrlKey?: boolean; shiftKey?: boolean }) => !!(e.metaKey || e.ctrlKey || e.shiftKey);

/** Call from a click handler. Returns true when the click was a selection click (so the caller skips opening the task). */
export const selClick = (e: React.MouseEvent, id: string): boolean => {
  if (!isMulti(e)) {
    // plain click only selects; editing opens with right-click or double-click
    setSel([id]);
    setSelectAnchor(id); // the next ⇧-click selects the range from here
    return true;
  }
  e.preventDefault();
  e.stopPropagation();
  setSel(selectClick({ shiftKey: e.shiftKey, currentTarget: e.currentTarget }, id, sel));
  return true;
};

export function useSel(): Set<string> {
  const [, force] = useState(0);
  useEffect(() => {
    const f = () => force((n) => n + 1);
    subs.add(f);
    return () => { subs.delete(f); };
  }, []);
  return sel;
}

/** In-app clipboard: full task copies. The system clipboard gets the titles as text. */
let clip: Task[] = [];
export const setClip = (ts: Task[]) => { clip = ts.map((t) => ({ ...t })); };
export const getClip = () => clip;

/** When a dragged task is part of the selection, the whole selection moves with it. */
export const dragIds = (id: string): string[] => (sel.has(id) && sel.size > 1 ? [...sel] : [id]);
