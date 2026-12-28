/**
 * Click selection shared by the task lists.
 * ⌘-click adds or removes one item; ⇧-click selects every item between the last clicked one and this one
 * (in the order they appear on screen). Rows carry data-task-id.
 */
let anchor: string | null = null;

export function selectClick(e: { shiftKey: boolean; currentTarget: EventTarget | null }, id: string, prev: Set<string>): Set<string> {
  if (e.shiftKey && anchor && anchor !== id) {
    const root = ((e.currentTarget as HTMLElement).closest('main') as HTMLElement | null) || document.body;
    const seen = new Set<string>();
    const ids: string[] = [];
    root.querySelectorAll<HTMLElement>('[data-task-id]').forEach((el) => {
      const v = el.dataset.taskId!;
      if (!seen.has(v)) {
        seen.add(v);
        ids.push(v);
      }
    });
    const a = ids.indexOf(anchor);
    const b = ids.indexOf(id);
    if (a >= 0 && b >= 0) {
      const next = new Set(prev);
      next.add(anchor);
      ids.slice(Math.min(a, b), Math.max(a, b) + 1).forEach((x) => next.add(x));
      return next;
    }
  }
  anchor = id;
  const next = new Set(prev);
  next.has(id) ? next.delete(id) : next.add(id);
  return next;
}

/** A plain click starts a new range from this item. */
export const setSelectAnchor = (id: string | null) => {
  anchor = id;
};
