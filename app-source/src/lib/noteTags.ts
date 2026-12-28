import { useEffect, useState } from 'react';

/** Coloured inline tags for notes (like option chips in Claude docs). Options are shared by all notes. */
export interface NoteTag {
  name: string;
  color: string;
}
const KEY = 'tempo_note_tags_v1';
const EVT = 'tempo-note-tags';
export const NOTE_TAG_COLORS = ['#0A84FF', '#F5A623', '#FF453A', '#8E8E93', '#30D158', '#BF5AF2', '#EC4899', '#64D2FF', '#A2845E'];
export const DEFAULT_NOTE_TAGS: NoteTag[] = [
  { name: 'concept', color: '#0A84FF' },
  { name: 'evidence', color: '#F5A623' },
  { name: 'risk', color: '#FF453A' },
  { name: 'your call', color: '#8E8E93' },
];

const KEY2 = 'tempo_note_tags_v2'; // { [project id]: NoteTag[] }: every project keeps its own set
let scope = '';
/** Tell the tag list which project page is open. A project starts with the old shared list (or the defaults) and then goes its own way. */
export const setNoteTagScope = (id: string) => {
  if (id === scope) return;
  scope = id;
  window.dispatchEvent(new Event(EVT));
};
const readAll = (): Record<string, NoteTag[]> => {
  try {
    const v = JSON.parse(localStorage.getItem(KEY2) || '{}');
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
};
export const legacy = (): NoteTag[] => {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || 'null');
    return Array.isArray(v) ? v.filter((t) => t && t.name) : DEFAULT_NOTE_TAGS;
  } catch {
    return DEFAULT_NOTE_TAGS;
  }
};
export const loadNoteTags = (): NoteTag[] => {
  const mine = readAll()[scope];
  return Array.isArray(mine) ? mine.filter((t) => t && t.name) : []; // a project starts with no tags of its own
};
const save = (t: NoteTag[]) => {
  try {
    localStorage.setItem(KEY2, JSON.stringify({ ...readAll(), [scope]: t }));
  } catch {
    /* ignore */
  }
  window.dispatchEvent(new Event(EVT));
};
export const addNoteTag = (name: string, color?: string): NoteTag | null => {
  const clean = name.trim().slice(0, 30);
  if (!clean) return null;
  const all = loadNoteTags();
  const found = all.find((t) => t.name.toLowerCase() === clean.toLowerCase());
  if (found) return found;
  const tag = { name: clean, color: color || NOTE_TAG_COLORS[all.length % NOTE_TAG_COLORS.length] };
  save([...all, tag]);
  return tag;
};
export const recolorNoteTag = (name: string) => {
  const all = loadNoteTags();
  save(all.map((t) => (t.name === name ? { ...t, color: NOTE_TAG_COLORS[(NOTE_TAG_COLORS.indexOf(t.color) + 1) % NOTE_TAG_COLORS.length] } : t)));
};
export const setNoteTagColor = (name: string, color: string) => save(loadNoteTags().map((t) => (t.name === name ? { ...t, color } : t)));
/** Bring chips in an element in line with the current option colours. */
export const syncChipColors = (root: HTMLElement | null) => {
  if (!root) return;
  const map = new Map(loadNoteTags().map((t) => [t.name, t.color]));
  root.querySelectorAll<HTMLElement>('.tchip').forEach((c) => {
    const col = map.get(c.dataset.tag || '');
    if (col) c.style.setProperty('--tc', col);
  });
};
export const deleteNoteTag = (name: string) => save(loadNoteTags().filter((t) => t.name !== name));
export function useNoteTags() {
  const [t, setT] = useState(loadNoteTags);
  useEffect(() => {
    const f = () => setT(loadNoteTags());
    window.addEventListener(EVT, f);
    return () => window.removeEventListener(EVT, f);
  }, []);
  return t;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** The chip itself: not editable as text, coloured through one CSS variable. */
export const chipHtml = (t: NoteTag) =>
  `<span class="tchip" contenteditable="false" data-tag="${esc(t.name)}" style="--tc: ${t.color}">${esc(t.name)}</span>`;
