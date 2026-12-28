import React, { useEffect, useMemo, useRef, useState } from 'react';
import { setNoteTagScope } from '../lib/noteTags';
import { Check, FileText, FileSpreadsheet, FileImage, File as FileIcon, Plus, Search, Trash2, Upload, X, Presentation, StickyNote, Shapes } from '../lib/icons';
import { useApp } from '../context/AppContext';
import { CategoryIcon } from './CategoryIcon';
import { NoteEditor } from './NoteEditor';
import { openNoteWindow } from './NoteWindow';
import { ProjectTags } from './ProjectTags';
import { askProjects, searchTasks } from '../agent/projectAsk';
import { Hit, addFiles, deletePage, ensurePage, htmlToText, loadPages, openDoc, removeDoc, searchPages, uid, updatePage, usePages } from '../lib/projectStore';
import { OPEN_EVT, setFreePage, takePending, useFreePage } from '../lib/projectNav';
import { useTabEmojis } from '../lib/tabEmojis';
import { archiveProject, restoreProject, useArchive } from '../lib/archive';
import { Whiteboard } from './Whiteboard';
import { createBoard, deleteBoard, updateBoard, useBoards } from '../lib/boardStore';
import { useCalendar } from '../lib/appleCalendar';
import { cleanEventTitle, projectOfEvent, useEventLinks } from '../lib/eventProjects';

const fmtSize = (b: number) => (b < 1024 ? `${b} B` : b < 1048576 ? `${Math.round(b / 1024)} KB` : `${(b / 1048576).toFixed(1)} MB`);
const fmtWhen = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const docIcon = (name: string) => {
  const n = name.toLowerCase();
  if (/\.(png|jpe?g|gif|webp|heic|svg)$/.test(n)) return <FileImage className="w-4 h-4" />;
  if (/\.(xlsx?|csv|tsv)$/.test(n)) return <FileSpreadsheet className="w-4 h-4" />;
  if (/\.(pptx?|key)$/.test(n)) return <Presentation className="w-4 h-4" />;
  if (/\.(pdf|docx?|txt|md|rtf)$/.test(n)) return <FileText className="w-4 h-4" />;
  return <FileIcon className="w-4 h-4" />;
};

const H2: React.FC<{ children: React.ReactNode; action?: React.ReactNode }> = ({ children, action }) => (
  <div className="mt-10 mb-2 flex items-center border-b border-[rgba(55,53,47,0.09)] dark:border-white/[0.09] pb-1.5">
    <h2 className="text-[17px] font-bold text-[var(--text-primary)]">{children}</h2>
    {action && <div className="ml-auto">{action}</div>}
  </div>
);
const actionCls = 'inline-flex items-center gap-1 text-[12px] text-[#8E8E93] hover:text-[#0A84FF] cursor-pointer';

export const ProjectsView: React.FC = () => {
  const { categories, tasks, selectedCategory, setSelectedCategory, openTaskModal } = useApp();
  const pages = usePages();
  const freeSel = useFreePage();
  const tabEmojis = useTabEmojis();
  const archive = useArchive();
  const [noteOpen, setNoteOpen] = useState<{ pageId: string; noteId: string } | null>(null);
  const [boardOpen, setBoardOpen] = useState<string | null>(null);
  const allBoards = useBoards();
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [answer, setAnswer] = useState<{ q: string; text: string; sources: Hit[] } | null>(null);
  const [asking, setAsking] = useState(false);
  const [drag, setDrag] = useState(false);
  const [busy, setBusy] = useState(false);
  const [newItem, setNewItem] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);

  // Which page: a free page picked in the sidebar, else the selected category, else the overview
  const currentId = freeSel || (selectedCategory !== 'all' ? 'cat:' + selectedCategory : null);
  const cat = !freeSel && selectedCategory !== 'all' ? categories.find((c) => c.id === selectedCategory) : undefined;
  React.useEffect(() => { setNoteTagScope(currentId || ''); }, [currentId]);

  useEffect(() => {
    if (cat) ensurePage('cat:' + cat.id, { categoryId: cat.id, title: cat.name });
  }, [cat?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const go = (pageId: string, noteId?: string | null) => {
    if (pageId.startsWith('cat:')) {
      setFreePage(null);
      setSelectedCategory(pageId.slice(4));
    } else setFreePage(pageId);
    setNoteOpen(noteId ? { pageId, noteId } : null);
    setQ('');
  };

  // requests from the agent
  useEffect(() => {
    const f = () => {
      const x = takePending();
      if (x) go(x.pageId, x.noteId);
    };
    f();
    window.addEventListener(OPEN_EVT, f);
    return () => window.removeEventListener(OPEN_EVT, f);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // local search
  useEffect(() => {
    if (!q.trim()) {
      setHits(null);
      return;
    }
    let live = true;
    const t = window.setTimeout(
      () =>
        searchPages(q, pages, 15).then((h) => {
          if (!live) return;
          const th = searchTasks(q, tasks, categories, 10);
          setHits([...th.filter((x) => !tasks.find((t) => t.id === x.itemId)?.completed), ...h, ...th.filter((x) => tasks.find((t) => t.id === x.itemId)?.completed)]);
        }),
      200
    );
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [q, pages, tasks, categories]);

  // Enter: the agent answers from notes, files and tasks
  const ask = async () => {
    const question = q.trim();
    if (!question || asking) return;
    setAsking(true);
    try {
      const a = await askProjects(question, { tasks, categories });
      setAnswer({ q: question, text: a.answer, sources: a.sources });
    } catch (e: any) {
      setAnswer({ q: question, text: e?.message || 'Could not answer.', sources: [] });
    } finally {
      setAsking(false);
    }
  };
  const openHit = (h: Hit) => {
    if (h.kind === 'task') {
      const t = tasks.find((x) => x.id === h.itemId);
      if (t) openTaskModal(t);
    } else if (h.kind === 'doc' && h.itemId) {
      go(h.pageId);
      openDoc(h.itemId, h.itemTitle);
    } else go(h.pageId, h.kind === 'note' ? h.itemId : null);
  };

  const page = currentId ? pages.find((p) => p.id === currentId) || null : null;
  const title = cat ? cat.name : page?.title || '';
  const note = page && noteOpen?.pageId === page.id ? page.notes.find((n) => n.id === noteOpen.noteId) : undefined;

  const upload = async (files: FileList | File[] | null) => {
    if (!page || !files || !files.length) return;
    setBusy(true);
    try {
      await addFiles(page.id, Array.from(files));
    } finally {
      setBusy(false);
    }
  };
  const newNote = () => {
    if (!page) return;
    const id = uid('n_');
    updatePage(page.id, (p) => ({ ...p, notes: [{ id, title: '', html: '', updatedAt: new Date().toISOString() }, ...p.notes] }));
    setNoteOpen({ pageId: page.id, noteId: id });
  };
  const addItem = () => {
    if (!page || !newItem.trim()) return;
    updatePage(page.id, (p) => ({ ...p, checklist: [...p.checklist, { id: uid('c_'), text: newItem.trim().slice(0, 200), done: false }] }));
    setNewItem('');
  };
  const openTasks = cat ? tasks.filter((t) => t.categoryId === cat.id && !t.completed).sort((a, b) => (a.dueDate || '9999').localeCompare(b.dueDate || '9999')).slice(0, 6) : [];
  const accent = cat?.color || '#0A84FF';
  // Apple Calendar events linked to this project (by #tag or a pick in the calendar), last 2 weeks and ahead
  const { settings: calSet, events: calEvents } = useCalendar();
  const evLinks = useEventLinks();
  const meetings = useMemo(() => {
    if (!cat || !calSet.enabled) return [];
    const from = Date.now() - 14 * 86400000;
    return calEvents
      .filter((e) => !e.tempo && e.end >= from && projectOfEvent(e, categories, evLinks) === cat.id)
      .sort((a, b) => a.start - b.start)
      .slice(0, 12);
  }, [cat, calSet.enabled, calEvents, evLinks, categories]);

  const overview = useMemo(
    () =>
      [
        ...categories.map((c) => ({ id: 'cat:' + c.id, open: tasks.filter((t) => t.categoryId === c.id && !t.completed).length, done: tasks.filter((t) => t.categoryId === c.id && t.completed).length, title: c.name, icon: <span style={{ color: c.color }}><CategoryIcon name={c.icon || c.type || 'Folder'} size={16} /></span>, p: pages.find((x) => x.id === 'cat:' + c.id) })),
        ...pages.filter((p) => !p.categoryId).map((p) => ({ id: p.id, open: p.checklist.filter((c) => !c.done).length, done: p.checklist.filter((c) => c.done).length, title: p.title || 'Untitled', icon: <span className="text-[15px] leading-none">{p.icon || '📄'}</span>, p })),
      ],
    [categories, pages, tasks]
  );

  const searchBox = (
    <div className="relative w-[240px]">
      <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[#8E8E93]" />
      <input
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setAnswer(null);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') (setQ(''), setAnswer(null));
          if (e.key === 'Enter') ask();
        }}
        placeholder="Search or ask (Enter)"
        className="w-full pl-8 pr-7 py-1.5 rounded-md text-[13px] bg-[rgba(55,53,47,0.05)] dark:bg-white/[0.06] focus:outline-none"
      />
      {q && (
        <button type="button" onClick={() => (setQ(''), setAnswer(null))} aria-label="Clear search" className="absolute right-2 top-1/2 -translate-y-1/2 text-[#8E8E93] cursor-pointer">
          <X className="w-3.5 h-3.5" />
        </button>
      )}
      {(hits || answer || asking) && q.trim() && (
        <div className="absolute right-0 top-full mt-1 w-[420px] max-h-[65vh] overflow-y-auto z-30 rounded-lg bg-white dark:bg-[#252525] shadow-[0_8px_30px_rgba(0,0,0,0.18)] ring-1 ring-black/5 dark:ring-white/10 py-1">
          {asking && <p className="text-[12px] text-[#8E8E93] px-3 py-3">Looking through your notes and tasks…</p>}
          {answer && !asking && (
            <div className="px-3 py-2.5 border-b border-[rgba(55,53,47,0.09)] dark:border-white/[0.08]">
              <p className="text-[13px] text-[var(--text-primary)] whitespace-pre-wrap leading-relaxed">{answer.text}</p>
              {answer.sources.length > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1">
                  {answer.sources.map((h, i) => (
                    <button key={i} type="button" onClick={() => openHit(h)} className="text-[12px] font-semibold text-[var(--text-primary)] hover:underline cursor-pointer truncate max-w-[180px]">
                      {h.itemTitle}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          {!answer && !asking && (
            <button type="button" onClick={ask} className="w-full text-left px-3 py-2 text-[13px] text-[var(--text-primary)] hover:bg-[rgba(55,53,47,0.05)] dark:hover:bg-white/[0.05] cursor-pointer">
              ✨ Ask <span className="font-semibold">“{q.trim()}”</span>
            </button>
          )}
          {hits && hits.length === 0 && !answer && <p className="text-[12px] text-[#8E8E93] px-3 py-2">No matches.</p>}
          {hits?.map((h, i) => {
            const t = h.kind === 'task' ? tasks.find((x) => x.id === h.itemId) : undefined;
            return (
              <button key={i} type="button" onClick={() => openHit(h)} className="w-full text-left px-3 py-2 hover:bg-[rgba(55,53,47,0.05)] dark:hover:bg-white/[0.05] cursor-pointer">
                <div className={`text-[13px] font-medium text-[var(--text-primary)] truncate ${t?.completed ? 'line-through opacity-60' : ''}`}>
                  {h.kind === 'task' ? '☑️ ' : h.kind === 'doc' ? '📎 ' : h.kind === 'note' ? '📓 ' : ''}
                  {h.itemTitle}
                </div>
                <div className="text-[11px] text-[#8E8E93] truncate">{h.pageTitle}</div>
                <div className="text-[12px] text-[var(--text-secondary)] line-clamp-2 mt-0.5">{h.snippet}</div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );

  // ---------- note editor ----------
  const openBoard = page && boardOpen ? allBoards.find((b) => b.id === boardOpen && b.pageId === page.id) : undefined;
  if (page && openBoard) {
    return (
      <div className="h-full min-h-[560px] px-8 pt-6 pb-4 flex flex-col">
        <Whiteboard
          key={openBoard.id}
          board={openBoard}
          pageTitle={title}
          onChange={(patch) => updateBoard(openBoard.id, patch)}
          onBack={() => setBoardOpen(null)}
          onDelete={() => {
            if (!window.confirm('Delete this whiteboard?')) return;
            deleteBoard(openBoard.id);
            setBoardOpen(null);
          }}
        />
      </div>
    );
  }

  if (page && note) {
    return (
      <div className="h-full min-h-0 px-8 pt-6 pb-2 flex flex-col">
        <NoteEditor
          key={note.id}
          note={note}
          pageTitle={title}
          onChange={(patch) => updatePage(page.id, (p) => ({ ...p, notes: p.notes.map((n) => (n.id === note.id ? { ...n, ...patch, updatedAt: new Date().toISOString() } : n)) }))}
          onBack={() => {
            const cur = loadPages().find((x) => x.id === page.id)?.notes.find((x) => x.id === note.id);
            if (cur && !cur.title.trim() && !htmlToText(cur.html)) updatePage(page.id, (p) => ({ ...p, notes: p.notes.filter((x) => x.id !== note.id) }));
            setNoteOpen(null);
          }}
          onDelete={() => {
            if (!window.confirm('Delete this note?')) return;
            updatePage(page.id, (p) => ({ ...p, notes: p.notes.filter((x) => x.id !== note.id) }));
            setNoteOpen(null);
          }}
          onPopOut={() => {
            openNoteWindow(page.id, note.id);
            setNoteOpen(null);
          }}
        />
      </div>
    );
  }

  return (
    <div
      className="h-full min-h-0 overflow-y-auto relative"
      onDragOver={(e) => {
        if (!page) return;
        e.preventDefault();
        setDrag(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDrag(false);
      }}
      onDrop={(e) => {
        if (!page) return;
        e.preventDefault();
        setDrag(false);
        upload(e.dataTransfer.files);
      }}
    >
      <div className="absolute right-10 top-9 z-20">{searchBox}</div>

      <div className="px-10 pb-24">
        {!page ? (
          <>
            <div className="flex items-center gap-4 pt-8 pb-1">
              <span className="text-[46px] leading-none" aria-hidden>{tabEmojis.projects}</span>
              <h1 className="text-[40px] font-bold tracking-tight leading-none text-[var(--text-primary)]">Projects</h1>
            </div>
            <div className="mt-8 text-[15px]">
              <div className="grid grid-cols-[1fr_90px_110px_90px_90px_90px_120px] items-center px-2 h-9 border-b border-[rgba(55,53,47,0.16)] dark:border-white/[0.14] text-[13px] font-medium text-[var(--text-secondary)]">
                <span>Project</span>
                <span className="text-right">Notes</span>
                <span className="text-right">Documents</span>
                <span className="text-right">Shortlist</span>
                <span className="text-right">Open</span>
                <span className="text-right">Done</span>
                <span className="text-right">Edited</span>
              </div>
              {overview.filter((o) => !archive.has(o.id)).map((o) => {
                const n = (v?: number) => (v ? <span className="text-[var(--text-primary)]">{v}</span> : <span className="text-[#C7C7CC]">–</span>);
                return (
                  <button
                    key={o.id}
                    type="button"
                    onClick={() => go(o.id)}
                    className="w-full grid grid-cols-[1fr_90px_110px_90px_90px_90px_120px] items-center px-2 h-11 border-b border-[rgba(55,53,47,0.09)] dark:border-white/[0.08] hover:bg-[rgba(55,53,47,0.04)] dark:hover:bg-white/[0.04] text-left cursor-pointer tabular-nums"
                  >
                    <span className="flex items-center gap-3 min-w-0">
                      <span className="w-5 flex justify-center shrink-0">{o.icon}</span>
                      <span className="text-[var(--text-primary)] truncate">{o.title}</span>
                    </span>
                    <span className="text-right">{n(o.p?.notes.length)}</span>
                    <span className="text-right">{n(o.p?.docs.length)}</span>
                    <span className="text-right">{n(o.p?.checklist.length)}</span>
                    <span className="text-right">{n(o.open)}</span>
                    <span className="text-right">{n(o.done)}</span>
                    <span className="text-right text-[13px] text-[var(--text-secondary)]">{o.p?.updatedAt ? new Date(o.p.updatedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : <span className="text-[#C7C7CC]">–</span>}</span>
                  </button>
                );
              })}
            </div>
            {overview.some((o) => archive.has(o.id)) && (
              <>
                <H2>Archived</H2>
                <ul>
                  {overview
                    .filter((o) => archive.has(o.id))
                    .map((o) => (
                      <li key={o.id} className="group flex items-center gap-3 px-2 py-2 -mx-2 rounded-md hover:bg-[rgba(55,53,47,0.05)] dark:hover:bg-white/[0.05]">
                        <span className="w-5 flex justify-center opacity-60">{o.icon}</span>
                        <button type="button" onClick={() => go(o.id)} className="flex-1 text-left text-[15px] text-[#8E8E93] line-through truncate cursor-pointer">
                          {o.title}
                        </button>
                        <button type="button" onClick={() => restoreProject(o.id)} className="text-[13px] font-semibold text-[var(--text-primary)] opacity-0 group-hover:opacity-100 cursor-pointer">
                          ↩︎ Restore
                        </button>
                      </li>
                    ))}
                </ul>
              </>
            )}
          </>
        ) : (
          <>
            {/* Title: emoji to the left, same size and margins as every other page */}
            <div className="flex items-center gap-4 pt-8 pb-1 pr-[270px]">
              {cat ? (
                <span className="leading-none shrink-0" style={{ color: cat.color }}>
                  <CategoryIcon name={cat.icon || cat.type || 'Folder'} size={46} className="w-[52px] h-[52px] inline-flex items-center justify-center" />
                </span>
              ) : (
                <input
                  value={page.icon}
                  onChange={(e) => updatePage(page.id, (p) => ({ ...p, icon: [...e.target.value].slice(-2).join('') }))}
                  aria-label="Page icon (emoji)"
                  title="Type or paste an emoji"
                  placeholder="📄"
                  className="w-[52px] shrink-0 text-center text-[46px] leading-none bg-transparent focus:outline-none"
                />
              )}
              {cat ? (
                <h1 className="text-[40px] font-bold tracking-tight leading-none text-[var(--text-primary)] truncate">{title}</h1>
              ) : (
                <input
                  value={page.title}
                  onChange={(e) => updatePage(page.id, (p) => ({ ...p, title: e.target.value }))}
                  placeholder=""
                  className="flex-1 min-w-0 bg-transparent text-[40px] font-bold tracking-tight leading-none text-[var(--text-primary)] placeholder:text-[#D3D1CB] dark:placeholder:text-[#4A4A4A] focus:outline-none"
                />
              )}
              {archive.has(page.id) ? (
                <button type="button" onClick={() => restoreProject(page.id)} title="Bring this project back" className="ml-2 shrink-0 text-[14px] font-semibold text-[var(--text-primary)] hover:underline cursor-pointer">
                  ↩︎ Restore
                </button>
              ) : cat ? null : (
                <button
                  type="button"
                  onClick={() => {
                    if (!window.confirm(`Mark "${title}" as complete and archive it? Notes, files and tasks are kept, and you can restore it any time.`)) return;
                    archiveProject(page.id);
                    setFreePage(null);
                    setSelectedCategory('all');
                  }}
                  title="Mark the project complete and archive it"
                  className="ml-2 shrink-0 text-[14px] font-semibold text-[var(--text-primary)] hover:underline cursor-pointer"
                >
                  ✅ Complete
                </button>
              )}
              {!cat && (
                <button
                  type="button"
                  onClick={() => window.confirm(`Delete the page "${page.title || 'Untitled'}" with its notes and files?`) && (deletePage(page.id), setFreePage(null))}
                  aria-label="Delete page"
                  title="Delete page"
                  className="p-1.5 rounded-md text-[#8E8E93] hover:text-red-500 cursor-pointer shrink-0"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>

            {archive.has(page.id) && <p className="mt-3 text-[14px] text-[#8E8E93]">🗄️ Archived</p>}

            {/* Shortlist */}
            <H2>Shortlist</H2>
            <ul>
              {page.checklist.map((c) => (
                <li key={c.id} className="group relative flex items-center gap-2.5 py-[3px]">
                  <button
                    type="button"
                    onClick={() => updatePage(page.id, (p) => ({ ...p, checklist: p.checklist.map((x) => (x.id === c.id ? { ...x, done: !x.done } : x)) }))}
                    aria-label={c.done ? 'Mark open' : 'Mark done'}
                    className="w-4 h-4 rounded-[4px] border flex items-center justify-center shrink-0 cursor-pointer"
                    style={c.done ? { backgroundColor: accent, borderColor: accent, color: '#fff' } : { borderColor: 'rgba(120,120,128,0.55)' }}
                  >
                    {c.done && <Check className="w-3 h-3" strokeWidth={3} />}
                  </button>
                  <input
                    defaultValue={c.text}
                    key={c.id + c.text}
                    onBlur={(e) => e.target.value.trim() !== c.text && updatePage(page.id, (p) => ({ ...p, checklist: p.checklist.map((x) => (x.id === c.id ? { ...x, text: e.target.value.trim() || x.text } : x)) }))}
                    onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                    className={`flex-1 min-w-0 bg-transparent text-[15px] focus:outline-none ${c.done ? 'line-through text-[#8E8E93]' : 'text-[var(--text-primary)]'}`}
                  />
                  <button
                    type="button"
                    onClick={() => updatePage(page.id, (p) => ({ ...p, checklist: p.checklist.filter((x) => x.id !== c.id) }))}
                    aria-label="Remove item"
                    className="absolute right-0 opacity-0 group-hover:opacity-100 p-1 text-[#8E8E93] hover:text-red-500 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </li>
              ))}
              <li className="flex items-center gap-2.5 py-[3px]">
                <Plus className="w-4 h-4 text-[#AEAEB2] shrink-0" />
                <input
                  value={newItem}
                  onChange={(e) => setNewItem(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && addItem()}
                  onBlur={addItem}
                  placeholder="Add an item"
                  className="flex-1 bg-transparent text-[15px] text-[var(--text-primary)] placeholder:text-[#AEAEB2] focus:outline-none"
                />
              </li>
            </ul>

            {openTasks.length > 0 && (
              <>
                <H2>Open tasks</H2>
                <ul>
                  {openTasks.map((t) => (
                    <li key={t.id} className="flex items-center gap-2.5 py-[3px] text-[15px] text-[var(--text-primary)]">
                      <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: accent }} />
                      <span className="truncate flex-1">{t.title}</span>
                      {t.dueDate && <span className="text-[12px] text-[#0A84FF] tabular-nums">{fmtWhen(t.dueDate + 'T12:00:00')}</span>}
                    </li>
                  ))}
                </ul>
              </>
            )}

            {meetings.length > 0 && (
              <>
                <H2>Meetings</H2>
                <ul>
                  {meetings.map((e) => {
                    const d = new Date(e.start);
                    const past = e.end < Date.now();
                    return (
                      <li key={e.id + e.start} className={`flex items-center gap-2.5 py-[3px] text-[15px] ${past ? 'text-[#AEAEB2]' : 'text-[var(--text-primary)]'}`}>
                        <span className="w-1.5 h-1.5 rounded-[1px] shrink-0" style={{ backgroundColor: accent }} />
                        <span className="truncate flex-1">{cleanEventTitle(e.title, categories)}</span>
                        <span className="text-[12px] tabular-nums text-[#8E8E93]">
                          {d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}
                          {!e.allDay && ` · ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </>
            )}

            {/* Notes */}
            <H2
              action={
                <button type="button" onClick={newNote} className={actionCls}>
                  <Plus className="w-3.5 h-3.5" /> New note
                </button>
              }
            >
              Notes
            </H2>
            {page.notes.length === 0 ? (
              <button type="button" onClick={newNote} className="text-[14px] text-[#AEAEB2] hover:text-[var(--text-secondary)] py-1 cursor-pointer">
                Start a note
              </button>
            ) : (
              <ul>
                {[...page.notes].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map((n) => {
                  const txt = htmlToText(n.html).replace(/\s+/g, ' ');
                  return (
                    <li key={n.id}>
                      <button type="button" onClick={() => setNoteOpen({ pageId: page.id, noteId: n.id })} className="w-full flex items-center gap-2.5 px-2 py-1.5 -mx-2 rounded-md hover:bg-[rgba(55,53,47,0.05)] dark:hover:bg-white/[0.05] text-left cursor-pointer">
                        <StickyNote className="w-4 h-4 text-[#8E8E93] shrink-0" />
                        <span className="text-[15px] font-medium text-[var(--text-primary)] truncate shrink-0 max-w-[45%]">{n.title || 'Untitled'}</span>
                        <span className="text-[13px] text-[#8E8E93] truncate flex-1">{txt}</span>
                        <span className="text-[12px] text-[#AEAEB2] tabular-nums shrink-0">{fmtWhen(n.updatedAt)}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}

            {/* Whiteboards */}
            <H2
              action={
                <button
                  type="button"
                  onClick={() => setBoardOpen(createBoard(page.id).id)}
                  className={actionCls}
                >
                  <Plus className="w-3.5 h-3.5" /> New whiteboard
                </button>
              }
            >
              Whiteboards
            </H2>
            {allBoards.filter((b) => b.pageId === page.id).length > 0 && (
              <ul>
                {allBoards
                  .filter((b) => b.pageId === page.id)
                  .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
                  .map((b) => (
                    <li key={b.id}>
                      <button type="button" onClick={() => setBoardOpen(b.id)} className="w-full flex items-center gap-2.5 px-2 py-1.5 -mx-2 rounded-md hover:bg-[rgba(55,53,47,0.05)] dark:hover:bg-white/[0.05] text-left cursor-pointer">
                        <Shapes className="w-4 h-4 text-[#8E8E93] shrink-0" />
                        <span className="text-[15px] font-medium text-[var(--text-primary)] truncate flex-1">{b.title || 'Untitled'}</span>
                        <span className="text-[12px] text-[#AEAEB2] tabular-nums shrink-0">{fmtWhen(b.updatedAt)}</span>
                      </button>
                    </li>
                  ))}
              </ul>
            )}

            {/* Documents */}
            <H2
              action={
                <span className="flex items-center gap-3">
                  {busy && <span className="text-[12px] text-[#8E8E93]">Reading…</span>}
                  <button type="button" onClick={() => fileInput.current?.click()} className={actionCls}>
                    <Upload className="w-3.5 h-3.5" /> Add files
                  </button>
                </span>
              }
            >
              Documents
            </H2>
            <input
              ref={fileInput}
              type="file"
              multiple
              hidden
              onChange={(e) => {
                upload(e.target.files);
                e.target.value = '';
              }}
            />
            {page.docs.length === 0 ? (
              <button type="button" onClick={() => fileInput.current?.click()} className="text-[14px] text-[#AEAEB2] hover:text-[var(--text-secondary)] py-1 cursor-pointer">
                Drop files anywhere on this page (PDF, Word, PowerPoint, Excel, text, images)
              </button>
            ) : (
              <ul>
                {page.docs.map((d) => (
                  <li key={d.id} className="group relative flex items-center gap-2.5 px-2 py-1.5 -mx-2 rounded-md hover:bg-[rgba(55,53,47,0.05)] dark:hover:bg-white/[0.05]">
                    <span className="text-[#8E8E93]">{docIcon(d.name)}</span>
                    <button type="button" onClick={() => openDoc(d.id, d.name)} className="flex-1 min-w-0 text-left text-[15px] text-[var(--text-primary)] truncate cursor-pointer" title={d.name}>
                      {d.name}
                    </button>
                    <span className="text-[12px] text-[#AEAEB2] tabular-nums group-hover:opacity-0" title={d.textChars ? 'The agent can read this file' : 'No readable text (image, scan or unsupported format)'}>
                      {d.textChars ? 'readable · ' : ''}
                      {fmtSize(d.size)}
                    </span>
                    <button
                      type="button"
                      onClick={() => window.confirm(`Remove ${d.name}?`) && removeDoc(page.id, d.id)}
                      aria-label={`Remove ${d.name}`}
                      className="absolute right-2 opacity-0 group-hover:opacity-100 p-1 text-[#8E8E93] hover:text-red-500 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}

            {/* Colour tags used in notes */}
            <H2>Tags</H2>
            <ProjectTags />
          </>
        )}
      </div>
      {drag && page && (
        <div className="fixed inset-0 z-40 pointer-events-none flex items-center justify-center bg-[#0A84FF]/5">
          <div className="px-5 py-3 rounded-lg bg-white dark:bg-[#252525] shadow-lg text-[14px] font-medium text-[#0A84FF]">Drop to add to {title}</div>
        </div>
      )}
    </div>
  );
};
