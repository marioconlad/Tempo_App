import React from 'react';
import { ArrowUp, ArrowDown } from '../lib/icons';
import { SortField, SortDir } from '../lib/taskSort';

interface Props {
  field: SortField;
  dir: SortDir;
  onField: (f: SortField) => void;
  onDir: (d: SortDir) => void;
}

/** Sort control: an up and a down arrow. Pressing one sorts by title / number in that direction. */
export const SortControl: React.FC<Props> = ({ field, dir, onField, onDir }) => {
  const press = (d: SortDir) => {
    if (field === 'manual') onField('title');
    onDir(d);
  };
  const active = (d: SortDir) => field !== 'manual' && dir === d;
  const cls = (d: SortDir) =>
    `p-1.5 rounded-[8px] transition cursor-pointer ${
      active(d) ? 'bg-[#0A84FF]/12 text-[#0A84FF]' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-black/5 dark:hover:bg-white/10'
    }`;
  return (
    <div className="flex items-center gap-0.5 shrink-0" onClick={(e) => e.stopPropagation()}>
      <button type="button" onClick={() => press('asc')} title="Sort ascending" aria-label="Sort ascending" className={cls('asc')}>
        <ArrowUp className="w-4 h-4" />
      </button>
      <button type="button" onClick={() => press('desc')} title="Sort descending" aria-label="Sort descending" className={cls('desc')}>
        <ArrowDown className="w-4 h-4" />
      </button>
    </div>
  );
};
