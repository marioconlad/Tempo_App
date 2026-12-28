import React, { useState } from 'react';
import { Plus, Trash2, Undo2 } from '../lib/icons';
import { addTag, deleteTag, updateTag, useMindTags } from '../lib/mindTags';

/** Mind > Tags: add, rename, recolor, delete (entries are never deleted). */
export const MindTags: React.FC = () => {
  const { tags, canUndo, undo } = useMindTags();
  const [name, setName] = useState('');

  const remove = (id: string, label: string) => {
    if (window.confirm(`Delete the tag "${label}"? It is removed from all entries. The entries themselves are kept.`)) deleteTag(id);
  };

  return (
    <div className="apple-panel rounded-[22px] p-5 space-y-4">
      <ul className="space-y-1.5 max-w-xl">
        {tags.map((t) => (
          <li key={t.id} className="group flex items-center gap-3">
            <input
              type="color"
              value={/^#[0-9a-fA-F]{6}$/.test(t.color) ? t.color : '#8E8E93'}
              onChange={(e) => updateTag(t.id, { color: e.target.value })}
              aria-label={`Color of ${t.name}`}
              className="w-5 h-5 rounded-full border-0 p-0 bg-transparent cursor-pointer shrink-0"
            />
            <input
              defaultValue={t.name}
              key={t.id + t.name}
              maxLength={24}
              onBlur={(e) => {
                const v = e.target.value.trim();
                if (v && v !== t.name) updateTag(t.id, { name: v });
                else e.target.value = t.name;
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                if (e.key === 'Escape') {
                  (e.target as HTMLInputElement).value = t.name;
                  (e.target as HTMLInputElement).blur();
                }
              }}
              className="flex-1 min-w-0 px-2 py-1 rounded-lg text-sm bg-transparent border border-transparent hover:border-[rgba(60,60,67,0.15)] focus:border-[#EC4899] focus:outline-none text-[var(--text-primary)]"
            />
            <button type="button" onClick={() => remove(t.id, t.name)} aria-label={`Delete ${t.name}`} className="opacity-0 group-hover:opacity-100 p-1 text-[#6E6E73] hover:text-red-500 cursor-pointer">
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </li>
        ))}
      </ul>
      <div className="flex items-center gap-2 max-w-xl">
        <input
          value={name}
          maxLength={24}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && name.trim()) {
              addTag(name);
              setName('');
            }
          }}
          placeholder=""
          className="flex-1 px-3 py-2 text-sm rounded-2xl bg-white/70 dark:bg-black/20 border border-[rgba(60,60,67,0.12)] dark:border-white/10 focus:outline-none focus:border-[#EC4899]"
        />
        <button
          type="button"
          onClick={() => {
            if (name.trim()) {
              addTag(name);
              setName('');
            }
          }}
          aria-label="Add tag"
          className="p-2 rounded-full text-white cursor-pointer"
          style={{ background: 'var(--accent-mind)' }}
        >
          <Plus className="w-4 h-4" />
        </button>
        <button type="button" onClick={undo} disabled={!canUndo} aria-label="Undo tag change" title="Undo tag change" className="p-2 rounded-full bg-black/5 dark:bg-white/10 text-[#6E6E73] disabled:opacity-30 cursor-pointer">
          <Undo2 className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
