import { useEffect, useState, useCallback } from 'react';

/**
 * Tags for Mind entries (thought chains, check-ins, Burns checklists).
 * Stored ONLY in this browser's localStorage, in their own keys, never on the entries themselves,
 * so they are never synced to Firebase or sent to any server or AI feature.
 */
export interface MindTag {
  id: string;
  name: string;
  color: string;
}
export type EntryKind = 'checkin' | 'burns' | 'chain';

export const TAGS_KEY = 'tempo_mind_tags_v1';
export const TAG_MAP_KEY = 'tempo_mind_tag_map_v1';
const EVT = 'tempo-mind-tags-changed';
export const MAX_TAGS_PER_ENTRY = 5;

export const TAG_COLORS = ['#EC4899', '#F0566F', '#F4744F', '#F5A03B', '#D4C23F', '#8FCB4A', '#30D158', '#0A84FF', '#64D2FF', '#8E8E93'];

export const DEFAULT_TAGS: MindTag[] = ['Work', 'Education', 'Family', 'Relationships', 'Health', 'Sleep', 'Sport', 'Money', 'Social', 'Other'].map((name, i) => ({
  id: 'tag_' + name.toLowerCase(),
  name,
  color: TAG_COLORS[i % TAG_COLORS.length],
}));

type TagMap = Record<string, string[]>;
interface Snap {
  tags: MindTag[];
  map: TagMap;
}

const readJson = <T,>(k: string, fallback: T): T => {
  try {
    const raw = localStorage.getItem(k);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
};

export const loadTags = (): MindTag[] => {
  const v = readJson<any>(TAGS_KEY, null);
  if (!Array.isArray(v)) return DEFAULT_TAGS;
  return v
    .filter((t) => t && typeof t === 'object' && t.id)
    .map((t) => ({ id: String(t.id), name: String(t.name ?? ''), color: String(t.color || '#8E8E93') }));
};
export const loadMap = (): TagMap => {
  const v = readJson<any>(TAG_MAP_KEY, {});
  if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
  const out: TagMap = {};
  Object.keys(v).forEach((k) => {
    if (Array.isArray(v[k])) out[k] = v[k].map(String);
  });
  return out;
};

const write = (tags: MindTag[], map: TagMap) => {
  try {
    localStorage.setItem(TAGS_KEY, JSON.stringify(tags));
    localStorage.setItem(TAG_MAP_KEY, JSON.stringify(map));
  } catch {
    // ignore
  }
  window.dispatchEvent(new Event(EVT));
};

// ---- undo (in memory, this session) ----------------------------------------
const undoStack: Snap[] = [];
const snapshot = () => {
  undoStack.push({ tags: loadTags(), map: loadMap() });
  if (undoStack.length > 30) undoStack.shift();
};
export const canUndoTags = () => undoStack.length > 0;
export const undoTags = () => {
  const s = undoStack.pop();
  if (s) write(s.tags, s.map);
};

export const entryKey = (kind: EntryKind, id: string) => `${kind}:${id}`;
export const tagsOf = (map: TagMap, kind: EntryKind, id: string): string[] => map[entryKey(kind, id)] || [];

export const setEntryTags = (kind: EntryKind, id: string, ids: string[]) => {
  const map = loadMap();
  const key = entryKey(kind, id);
  const next = ids.slice(0, MAX_TAGS_PER_ENTRY);
  if (JSON.stringify(map[key] || []) === JSON.stringify(next)) return;
  snapshot();
  if (next.length) map[key] = next;
  else delete map[key];
  write(loadTags(), map);
};

export const addTag = (name: string, color?: string): MindTag | null => {
  const clean = name.trim().slice(0, 24);
  if (!clean) return null;
  const tags = loadTags();
  const dup = tags.find((t) => t.name.toLowerCase() === clean.toLowerCase());
  if (dup) return dup;
  snapshot();
  const tag: MindTag = { id: 'tag_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), name: clean, color: color || TAG_COLORS[tags.length % TAG_COLORS.length] };
  write([...tags, tag], loadMap());
  return tag;
};
export const updateTag = (id: string, patch: Partial<Pick<MindTag, 'name' | 'color'>>) => {
  snapshot();
  write(
    loadTags().map((t) => (t.id === id ? { ...t, ...patch, name: (patch.name ?? t.name).trim().slice(0, 24) || t.name } : t)),
    loadMap()
  );
};
/** Removes the tag from every entry; never deletes an entry. */
export const deleteTag = (id: string) => {
  snapshot();
  const map = loadMap();
  Object.keys(map).forEach((k) => {
    map[k] = map[k].filter((x) => x !== id);
    if (!map[k].length) delete map[k];
  });
  write(
    loadTags().filter((t) => t.id !== id),
    map
  );
  setFilter(getFilter().filter((x) => x !== id));
};

// ---- filter shared by the Mind lists and charts -----------------------------
const FEVT = 'tempo-mind-tag-filter';
let filterIds: string[] = [];
export const getFilter = () => filterIds;
export const setFilter = (ids: string[]) => {
  filterIds = ids;
  window.dispatchEvent(new Event(FEVT));
};
export const toggleFilter = (id: string) => setFilter(filterIds.includes(id) ? filterIds.filter((x) => x !== id) : [...filterIds, id]);

export function useTagFilter() {
  const [ids, setIds] = useState<string[]>(filterIds);
  useEffect(() => {
    const f = () => setIds([...filterIds]);
    window.addEventListener(FEVT, f);
    return () => window.removeEventListener(FEVT, f);
  }, []);
  return ids;
}

/** Keeps an entry when no filter is set, or when it carries at least one selected tag. */
export const passesFilter = (map: TagMap, kind: EntryKind, id: string, filter: string[]) =>
  filter.length === 0 || tagsOf(map, kind, id).some((t) => filter.includes(t));

export function useMindTags() {
  const [state, setState] = useState(() => ({ tags: loadTags(), map: loadMap() }));
  useEffect(() => {
    const f = () => setState({ tags: loadTags(), map: loadMap() });
    window.addEventListener(EVT, f);
    return () => window.removeEventListener(EVT, f);
  }, []);
  const undo = useCallback(() => undoTags(), []);
  return { ...state, undo, canUndo: canUndoTags() };
}
