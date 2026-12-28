import React, { useEffect } from 'react';
import { NoteEditor } from './NoteEditor';
import { htmlToText, loadPages, updatePage, usePages } from '../lib/projectStore';

/** A note on its own (separate window). Address: index.html#note=<pageId>/<noteId>. Saves to the same store as the main window. */
export const NoteWindow: React.FC<{ pageId: string; noteId: string }> = ({ pageId, noteId }) => {
  const pages = usePages();
  const page = pages.find((p) => p.id === pageId);
  const note = page?.notes.find((n) => n.id === noteId);

  // Same light/dark look as the main window
  useEffect(() => {
    const apply = () => {
      const mode = localStorage.getItem('tempo_theme_mode_v2') || 'system';
      const dark = mode === 'dark' || (mode === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
      document.documentElement.classList.toggle('dark', dark);
    };
    apply();
    window.addEventListener('storage', apply);
    return () => window.removeEventListener('storage', apply);
  }, []);
  // ⌘Z / ⇧⌘Z come from the app menu
  useEffect(() => {
    const api = (window as any).electronAPI;
    const u = api?.onUndo?.(() => document.execCommand('undo'));
    const r = api?.onRedo?.(() => document.execCommand('redo'));
    return () => {
      u?.();
      r?.();
    };
  }, []);
  useEffect(() => {
    document.title = note?.title?.trim() || 'Note';
  }, [note?.title]);

  const close = () => {
    const cur = loadPages().find((x) => x.id === pageId)?.notes.find((x) => x.id === noteId);
    if (cur && !cur.title.trim() && !htmlToText(cur.html)) updatePage(pageId, (p) => ({ ...p, notes: p.notes.filter((x) => x.id !== noteId) }));
    window.close();
  };

  if (!page || !note) return <div className="h-screen flex items-center justify-center text-[14px] text-[#8E8E93]">This note no longer exists.</div>;
  const isElectron = !!(window as any).electronAPI;
  return (
    <div className={`h-screen bg-white dark:bg-[#191919] px-8 ${isElectron ? 'pt-10' : 'pt-6'} pb-2 flex flex-col`}>
      <div className="fixed top-0 inset-x-0 h-9" style={{ WebkitAppRegion: 'drag' } as React.CSSProperties} />
      <NoteEditor
        key={note.id}
        note={note}
        pageTitle={page.title}
        standalone
        onChange={(patch) => updatePage(page.id, (p) => ({ ...p, notes: p.notes.map((n) => (n.id === note.id ? { ...n, ...patch, updatedAt: new Date().toISOString() } : n)) }))}
        onBack={close}
        onDelete={() => {
          if (!window.confirm('Delete this note?')) return;
          updatePage(page.id, (p) => ({ ...p, notes: p.notes.filter((x) => x.id !== note.id) }));
          window.close();
        }}
      />
    </div>
  );
};

/** Open a note in its own window (Mac app: native window; browser: new window). */
export const openNoteWindow = (pageId: string, noteId: string) => {
  const api = (window as any).electronAPI;
  if (api?.openNoteWindow) return api.openNoteWindow(pageId, noteId);
  window.open(`${location.pathname}#note=${encodeURIComponent(pageId)}/${encodeURIComponent(noteId)}`, `note_${noteId}`, 'width=900,height=900');
};
