import React, { useEffect, useState } from 'react';
import { Plus, Trash2, Edit2, Check, X } from '../lib/icons';

export const MIND_NOTES_KEY = 'tempo_mind_notes_v1';
const CHANGED = 'tempo-notes-changed';

interface Note {
  id: string;
  text: string;
  createdAt: string;
}

function load(): Note[] {
  try {
    const raw = localStorage.getItem(MIND_NOTES_KEY);
    const v = raw ? JSON.parse(raw) : [];
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

/** Short notes to yourself. Stored on this device only and included in the backup file. */
export const MindNotes: React.FC = () => {
  const [notes, setNotes] = useState<Note[]>(load);
  const [draft, setDraft] = useState('');
  const [editId, setEditId] = useState<string | null>(null);
  const [editText, setEditText] = useState('');

  // Escape closes the open edit form
  useEffect(() => {
    if (editId === null) return;
    const f = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setEditId(null);
    };
    window.addEventListener('keydown', f);
    return () => window.removeEventListener('keydown', f);
  }, [editId]);

  useEffect(() => {
    const onChange = () => setNotes(load());
    window.addEventListener(CHANGED, onChange);
    return () => window.removeEventListener(CHANGED, onChange);
  }, []);

  const save = (next: Note[]) => {
    setNotes(next);
    try {
      localStorage.setItem(MIND_NOTES_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  const add = () => {
    const t = draft.trim();
    if (!t) return;
    save([{ id: 'n_' + Date.now().toString(36), text: t, createdAt: new Date().toISOString() }, ...notes]);
    setDraft('');
  };

  const fmt = (iso: string) => {
    const d = new Date(iso);
    return isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  };

  return (
    <div className="apple-panel rounded-[14px] p-4 space-y-3">
      <h2 className="text-sm font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">Notes</h2>

      <div className="flex items-start gap-2">
        <textarea
          rows={2}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              add();
            }
          }}
          placeholder=""
          className="flex-1 p-2.5 text-sm rounded-xl bg-white/70 dark:bg-black/20 border border-[rgba(60,60,67,0.15)] dark:border-white/10 text-[#1C1C1E] dark:text-[#F5F5F7] focus:outline-none focus:border-[#0A84FF] resize-none"
        />
        <button
          type="button"
          onClick={add}
          disabled={!draft.trim()}
          aria-label="Add note"
          className="p-2.5 rounded-xl bg-[#0A84FF] text-white hover:bg-[#0071E3] transition cursor-pointer disabled:opacity-40"
        >
          <Plus className="w-4 h-4" />
        </button>
      </div>

      {notes.length > 0 && (
        <ul className="divide-y divide-black/[0.06] dark:divide-white/10">
          {notes.map((n) => (
            <li key={n.id} className="group py-2.5 flex items-start gap-3">
              <span className="text-[11px] text-[#8E8E93] w-12 shrink-0 pt-0.5">{fmt(n.createdAt)}</span>
              {editId === n.id ? (
                <div className="flex-1 flex items-start gap-2">
                  <textarea
                    autoFocus
                    rows={2}
                    value={editText}
                    onChange={(e) => setEditText(e.target.value)}
                    className="flex-1 p-2 text-sm rounded-lg bg-white/70 dark:bg-black/20 border border-[rgba(60,60,67,0.15)] dark:border-white/10 text-[#1C1C1E] dark:text-[#F5F5F7] focus:outline-none focus:border-[#0A84FF] resize-none"
                  />
                  <button
                    type="button"
                    aria-label="Save"
                    onClick={() => {
                      const t = editText.trim();
                      if (t) save(notes.map((x) => (x.id === n.id ? { ...x, text: t } : x)));
                      setEditId(null);
                    }}
                    className="p-1.5 text-[#0A84FF] cursor-pointer"
                  >
                    <Check className="w-4 h-4" />
                  </button>
                  <button type="button" aria-label="Cancel" onClick={() => setEditId(null)} className="p-1.5 text-[#8E8E93] cursor-pointer">
                    <X className="w-4 h-4" />
                  </button>
                </div>
              ) : (
                <>
                  <p className="flex-1 text-sm leading-snug text-[#1C1C1E] dark:text-[#F5F5F7] whitespace-pre-wrap break-words">{n.text}</p>
                  <div className="opacity-0 group-hover:opacity-100 flex items-center gap-1 transition-opacity">
                    <button
                      type="button"
                      aria-label="Edit note"
                      onClick={() => {
                        setEditId(n.id);
                        setEditText(n.text);
                      }}
                      className="p-1 text-[#6E6E73] hover:text-[#0A84FF] cursor-pointer"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label="Delete note"
                      onClick={() => save(notes.filter((x) => x.id !== n.id))}
                      className="p-1 text-[#6E6E73] hover:text-red-500 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
