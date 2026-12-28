import { useMemo } from 'react';
import { useApp } from '../context/AppContext';
import { useArchive } from '../lib/archive';

/** Tasks, projects and logged time without archived projects: they show up only in the Archive. Nothing is deleted. */
export function useLive() {
  const { tasks, categories, effortLogs } = useApp();
  const archive = useArchive();
  return useMemo(() => {
    const hidden = new Set(archive.list.filter((a) => a.id.startsWith('cat:')).map((a) => a.id.slice(4)));
    if (hidden.size === 0) return { tasks, categories, effortLogs, hidden };
    return {
      tasks: tasks.filter((t) => !hidden.has(t.categoryId)),
      categories: categories.filter((c) => !hidden.has(c.id)),
      effortLogs: effortLogs.filter((l) => !hidden.has(l.categoryId)),
      hidden,
    };
  }, [tasks, categories, effortLogs, archive.list]);
}
