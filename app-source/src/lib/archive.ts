import { celebrate } from './celebrate';
import { useEffect, useState } from 'react';

/**
 * Completed projects are archived: hidden from the sidebar and the Projects list, nothing is deleted.
 * Ids are project page ids: 'cat:<categoryId>' for a category, 'p_…' for a free page.
 */
const KEY = 'tempo_archived_projects_v1';
const EVT = 'tempo-archive-changed';
export interface ArchiveEntry {
  id: string;
  at: string; // when it was completed
}
export const loadArchive = (): ArchiveEntry[] => {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(v) ? v.filter((x) => x && typeof x.id === 'string') : [];
  } catch {
    return [];
  }
};
const save = (a: ArchiveEntry[]) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(a));
  } catch {
    /* ignore */
  }
  window.dispatchEvent(new Event(EVT));
};
export const replaceArchive = (raw: any) => Array.isArray(raw) && save(raw.filter((x: any) => x && typeof x.id === 'string'));
export const isArchived = (id: string, list: ArchiveEntry[] = loadArchive()) => list.some((x) => x.id === id);
export const archiveProject = (id: string) => {
  if (isArchived(id)) return;
  save([...loadArchive(), { id, at: new Date().toISOString() }]);
  celebrate();
};
export const restoreProject = (id: string) => save(loadArchive().filter((x) => x.id !== id));
export function useArchive() {
  const [a, setA] = useState(loadArchive);
  useEffect(() => {
    const f = () => setA(loadArchive());
    window.addEventListener(EVT, f);
    return () => window.removeEventListener(EVT, f);
  }, []);
  return { list: a, has: (id: string) => a.some((x) => x.id === id) };
}
