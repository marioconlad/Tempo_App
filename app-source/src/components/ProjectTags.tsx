import React, { useState } from 'react';
import { X } from '../lib/icons';
import { NOTE_TAG_COLORS, addNoteTag, deleteNoteTag, setNoteTagColor, useNoteTags } from '../lib/noteTags';

/** Manage the coloured tags used in notes: type #name, Enter, pick a colour. Click a tag to recolour it. */
export const ProjectTags: React.FC = () => {
  const tags = useNoteTags();
  const [text, setText] = useState('');
  const [pending, setPending] = useState<string | null>(null); // new tag waiting for its colour
  const [editing, setEditing] = useState<string | null>(null); // existing tag being recoloured

  const name = text.replace(/^#+/, '').trim();
  const swatches = (onPick: (c: string) => void, current?: string) => (
    <div className="flex items-center gap-1.5 mt-2">
      {NOTE_TAG_COLORS.map((c) => (
        <button
          key={c}
          type="button"
          aria-label={`Colour ${c}`}
          onClick={() => onPick(c)}
          className="w-5 h-5 rounded-full cursor-pointer"
          style={{ backgroundColor: c, boxShadow: current === c ? `0 0 0 2px #fff, 0 0 0 3.5px ${c}` : undefined }}
        />
      ))}
    </div>
  );

  return (
    <div>
      <div className="flex flex-wrap items-center gap-1.5">
        {tags.map((t) => (
          <span key={t.name} className="group relative inline-flex items-center">
            <span className="tchip" style={{ ['--tc' as any]: t.color }} onClick={() => setEditing(editing === t.name ? null : t.name)} title="Click to change the colour">
              {t.name}
            </span>
            <button
              type="button"
              aria-label={`Delete ${t.name}`}
              onClick={() => window.confirm(`Delete the tag "${t.name}"? Tags already in notes stay.`) && deleteNoteTag(t.name)}
              className="absolute -right-1.5 -top-1.5 w-4 h-4 rounded-full bg-white dark:bg-[#2C2C2E] shadow text-[#8E8E93] hover:text-red-500 hidden group-hover:flex items-center justify-center cursor-pointer"
            >
              <X className="w-2.5 h-2.5" />
            </button>
          </span>
        ))}
        <input
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setPending(null);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && name) setPending(name);
            if (e.key === 'Escape') {
              setText('');
              setPending(null);
            }
          }}
          placeholder=""
          maxLength={31}
          className="w-32 px-1 py-0.5 bg-transparent text-[14px] text-[var(--text-primary)] placeholder:text-[#AEAEB2] focus:outline-none"
        />
      </div>
      {pending &&
        swatches((c) => {
          addNoteTag(pending, c);
          setNoteTagColor(pending, c);
          setPending(null);
          setText('');
        })}
      {editing && !pending &&
        swatches((c) => {
          setNoteTagColor(editing, c);
          setEditing(null);
        }, tags.find((t) => t.name === editing)?.color)}
    </div>
  );
};
