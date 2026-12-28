import { useEffect, useState } from 'react';

/** Shared selection for the Projects view, so the main sidebar can switch pages. */
const EVT = 'tempo-project-sel';
let freePage: string | null = null; // a page that is not a category; null = follow the selected category
export const getFreePage = () => freePage;
export const setFreePage = (id: string | null) => {
  freePage = id;
  window.dispatchEvent(new Event(EVT));
};
export function useFreePage() {
  const [v, setV] = useState(freePage);
  useEffect(() => {
    const f = () => setV(freePage);
    window.addEventListener(EVT, f);
    return () => window.removeEventListener(EVT, f);
  }, []);
  return v;
}

/** Lets other screens (the agent) open a project page or note. */
let pending: { pageId: string; noteId?: string } | null = null;
export const OPEN_EVT = 'tempo-open-project';
export const requestOpen = (pageId: string, noteId?: string) => {
  pending = { pageId, noteId };
  window.dispatchEvent(new Event(OPEN_EVT));
};
export const takePending = () => {
  const p = pending;
  pending = null;
  return p;
};
