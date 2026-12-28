import { useEffect, useState } from 'react';

/** Lines from books, shown one at a time in Mind. Kept apart from all other notes. */
export interface BookLine {
  id: string;
  text: string;
  source: string; // book, author
  createdAt: string;
}

const KEY = 'tempo_book_lines_v1';
const EVT = 'tempo-book-lines';

export const loadLines = (): BookLine[] => {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
};
const save = (l: BookLine[]) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(l));
  } catch {
    /* ignore */
  }
  window.dispatchEvent(new Event(EVT));
};

export const addLine = (text: string, source: string): BookLine => {
  const line = { id: 'bl_' + Date.now().toString(36), text: text.trim(), source: source.trim(), createdAt: new Date().toISOString() };
  save([...loadLines(), line]);
  return line;
};
export const updateLine = (id: string, text: string, source: string) =>
  save(loadLines().map((l) => (l.id === id ? { ...l, text: text.trim(), source: source.trim() } : l)));
export const deleteLine = (id: string) => save(loadLines().filter((l) => l.id !== id));

export function useLines(): BookLine[] {
  const [l, setL] = useState(loadLines);
  useEffect(() => {
    const f = () => setL(loadLines());
    window.addEventListener(EVT, f);
    window.addEventListener('storage', f);
    return () => {
      window.removeEventListener(EVT, f);
      window.removeEventListener('storage', f);
    };
  }, []);
  return l;
}
