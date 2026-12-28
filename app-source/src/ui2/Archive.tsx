import React from 'react';
import { useApp } from '../context/AppContext';
import { restoreProject, useArchive } from '../lib/archive';

export const ArchiveView: React.FC<{ onOpen: (catId: string) => void }> = ({ onOpen }) => {
  const { categories, tasks } = useApp();
  const archive = useArchive();
  const items = archive.list
    .map((a) => ({ a, c: categories.find((c) => 'cat:' + c.id === a.id) }))
    .filter((x) => x.c);
  return (
    <div className="h-full overflow-y-auto px-12 pb-20">
      <h1 className="text-[34px] font-bold tracking-tight pt-6">Archive</h1>
      <h2 className="h2">Finished projects</h2>
      {items.length === 0 && <div className="mute text-[14px] py-4">Nothing archived yet. Archive a project from its page.</div>}
      {items.map(({ a, c }) => (
        <div key={a.id} className="rowl flex items-center gap-4 h-[46px] text-[15px]">
          <span className="u2-dot" style={{ background: c!.color }} />
          <span className="flex-1 truncate cursor-pointer" onClick={() => onOpen(c!.id)}>{c!.icon && /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(c!.icon) ? c!.icon + ' ' : ''}{c!.name}</span>
          <span className="mute text-[13px]">{tasks.filter((t) => t.categoryId === c!.id && t.completed).length} done</span>
          <span className="mute text-[13px] w-24 text-right">{new Date(a.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</span>
          <button type="button" className="ghost" onClick={() => onOpen(c!.id)}>Open</button>
          <button type="button" className="ghost" onClick={() => restoreProject(a.id)}>Restore</button>
        </div>
      ))}
    </div>
  );
};
