import React, { useState } from 'react';
import { Plus, X } from '../lib/icons';
import { addTag, MAX_TAGS_PER_ENTRY, useMindTags } from '../lib/mindTags';

/** Multi-select of colored tag chips (max 5) with an inline "+ new tag". Controlled: value = tag ids. */
export const TagPicker: React.FC<{ value: string[]; onChange: (ids: string[]) => void }> = ({ value, onChange }) => {
  const { tags } = useMindTags();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const full = value.length >= MAX_TAGS_PER_ENTRY;

  const toggle = (id: string) => {
    if (value.includes(id)) onChange(value.filter((x) => x !== id));
    else if (!full) onChange([...value, id]);
  };
  const create = () => {
    const t = addTag(name);
    setName('');
    setAdding(false);
    if (t && !value.includes(t.id) && !full) onChange([...value, t.id]);
  };

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {tags.map((t) => {
        const on = value.includes(t.id);
        return (
          <button
            key={t.id}
            type="button"
            onClick={() => toggle(t.id)}
            disabled={!on && full}
            title={!on && full ? `Up to ${MAX_TAGS_PER_ENTRY} tags` : t.name}
            className="px-2.5 py-1 rounded-full text-[11px] font-medium transition cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
            style={on ? { backgroundColor: t.color, color: '#fff' } : { backgroundColor: t.color + '22', color: 'var(--text-primary)' }}
          >
            {t.name}
          </button>
        );
      })}
      {adding ? (
        <span className="inline-flex items-center gap-1">
          <input
            autoFocus
            value={name}
            maxLength={24}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                e.stopPropagation();
                create();
              } else if (e.key === 'Escape') {
                e.stopPropagation();
                setAdding(false);
                setName('');
              }
            }}
            placeholder=""
            className="w-24 px-2 py-1 rounded-full text-[11px] bg-white/70 dark:bg-black/20 border border-[rgba(60,60,67,0.15)] dark:border-white/10 focus:outline-none"
          />
          <button type="button" onClick={() => { setAdding(false); setName(''); }} aria-label="Cancel" className="p-0.5 text-[#8E8E93] cursor-pointer">
            <X className="w-3 h-3" />
          </button>
        </span>
      ) : (
        <button type="button" onClick={() => setAdding(true)} className="inline-flex items-center gap-0.5 px-2 py-1 rounded-full text-[11px] text-[#8E8E93] hover:text-[var(--text-primary)] cursor-pointer">
          <Plus className="w-3 h-3" /> new tag
        </button>
      )}
    </div>
  );
};
