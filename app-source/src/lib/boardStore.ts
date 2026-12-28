import { useEffect, useState } from 'react';

/** Freeform whiteboards, kept per project page. */
export type Side = 'n' | 'e' | 's' | 'w';
export type BoardTool = 'rect' | 'ellipse' | 'diamond' | 'sticky' | 'text' | 'arrow' | 'line' | 'pen';
export interface BoardItem {
  id: string;
  type: BoardTool;
  x: number;
  y: number;
  w: number;
  h: number;
  color: string;
  text?: string;
  points?: [number, number][]; // pen (relative to x, y)
  size?: number; // text size
  from?: string; // arrow/line attached to these shapes (flow chart)
  to?: string;
  fa?: Side; // the side of the 'from' shape the line is snapped to
  ta?: Side;
}
export interface Board {
  id: string;
  pageId: string;
  title: string;
  items: BoardItem[];
  createdAt: string;
  updatedAt: string;
}

const KEY = 'tempo_boards_v1';
const EVT = 'tempo-boards';

export const loadBoards = (): Board[] => {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
};
const save = (b: Board[]) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(b));
  } catch {
    window.alert('This whiteboard could not be saved: the app storage is full.');
  }
  window.dispatchEvent(new Event(EVT));
};
export const createBoard = (pageId: string, title = 'Untitled'): Board => {
  const now = new Date().toISOString();
  const b: Board = { id: 'wb_' + Date.now().toString(36), pageId, title, items: [], createdAt: now, updatedAt: now };
  save([...loadBoards(), b]);
  return b;
};
export const updateBoard = (id: string, patch: Partial<Board>) =>
  save(loadBoards().map((b) => (b.id === id ? { ...b, ...patch, updatedAt: new Date().toISOString() } : b)));
export const deleteBoard = (id: string) => save(loadBoards().filter((b) => b.id !== id));
export const replaceBoards = (raw: any) => Array.isArray(raw) && save(raw);

export function useBoards(pageId?: string): Board[] {
  const [b, setB] = useState(loadBoards);
  useEffect(() => {
    const f = () => setB(loadBoards());
    window.addEventListener(EVT, f);
    window.addEventListener('storage', f);
    return () => {
      window.removeEventListener(EVT, f);
      window.removeEventListener('storage', f);
    };
  }, []);
  return pageId ? b.filter((x) => x.pageId === pageId) : b;
}
