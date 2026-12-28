import React from 'react';
import { convertToCounter } from './counterConvert';
import { useApp } from '../context/AppContext';
import { useToday } from '../lib/useToday';
import { clearSel, getClip, getSel, setClip, setSel, useSel } from './sel';
import { movePatches } from './plan';

const editable = (el: EventTarget | null) => {
  const t = el as HTMLElement | null;
  return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
};
const textSelected = () => (window.getSelection()?.toString() || '').trim().length > 0;
const modalOpen = () => Array.from(document.querySelectorAll<HTMLElement>('.fixed.inset-0')).some((o) => o.querySelector('button'));

/** ⌘C / ⌘V for tasks, Esc clears the selection. Works in every view of the new layout. */
export function useTaskShortcuts() {
  const { tasks, pasteTasks, triggerToast, bulkDeleteTasks, undo } = useApp() as any;
  const ref = React.useRef({ tasks, pasteTasks, triggerToast, bulkDeleteTasks, undo });
  ref.current = { tasks, pasteTasks, triggerToast, bulkDeleteTasks, undo };
  React.useEffect(() => {
    let last = 0;
    const copy = () => {
      const picked = ref.current.tasks.filter((t: any) => getSel().has(t.id));
      if (!picked.length) return false;
      setClip(picked);
      try { navigator.clipboard?.writeText(picked.map((t: any) => t.title).join('\n')).catch(() => {}); } catch { /* ignore */ }
      ref.current.triggerToast?.(`Copied ${picked.length} task${picked.length > 1 ? 's' : ''}`, 'OK', () => {});
      return true;
    };
    const paste = async () => {
      const c = getClip();
      if (!c.length) return false;
      const ids: string[] = await ref.current.pasteTasks(c);
      setSel(ids);
      return true;
    };
    // a click anywhere outside the task rows, the bar and open windows drops the selection
    const onDown = (e: MouseEvent) => {
      if (!getSel().size) return;
      const el = e.target as HTMLElement | null;
      if (el?.closest?.('[data-task-id], .u2-selbar, [role=dialog], .tm')) return;
      clearSel();
    };
    document.addEventListener('mousedown', onDown);
    const onKey = (e: KeyboardEvent) => {
      if (editable(e.target) || editable(document.activeElement)) return;
      if (e.key === 'Escape' && !modalOpen() && getSel().size) { clearSel(); return; }
      // Delete / Backspace removes the selected tasks (Undo in the toast)
      if ((e.key === 'Delete' || e.key === 'Backspace') && !e.metaKey && !e.ctrlKey && !e.altKey && getSel().size && !modalOpen()) {
        e.preventDefault();
        const ids = [...getSel()];
        clearSel();
        ref.current.bulkDeleteTasks(ids);
        ref.current.triggerToast?.(`Deleted ${ids.length} task${ids.length > 1 ? 's' : ''}`, 'Undo', () => ref.current.undo?.());
        return;
      }
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return;
      const k = e.key.toLowerCase();
      // ⌘A: every task row on screen
      if (k === 'a' && !modalOpen() && !textSelected()) {
        const ids = Array.from(new Set(Array.from(document.querySelectorAll<HTMLElement>('[data-task-id]')).map((el) => el.dataset.taskId!).filter(Boolean)));
        if (ids.length) { e.preventDefault(); setSel(ids); }
        return;
      }
      // ⌘D: duplicate the selection
      if (k === 'd' && getSel().size && !modalOpen()) {
        e.preventDefault();
        const picked = ref.current.tasks.filter((t: any) => getSel().has(t.id));
        ref.current.pasteTasks(picked).then((ids: string[]) => setSel(ids));
        return;
      }
      if (k === 'c' && getSel().size && !textSelected()) { if (copy()) { e.preventDefault(); last = Date.now(); } }
      else if (k === 'v' && getClip().length && !modalOpen()) { e.preventDefault(); last = Date.now(); paste(); }
    };
    // In the Mac app the Edit menu may take ⌘C/⌘V first: it then sends copy/paste events instead of the key
    const onCopy = (e: ClipboardEvent) => {
      if (Date.now() - last < 400 || editable(e.target) || textSelected() || !getSel().size) return;
      if (copy()) e.preventDefault();
    };
    const onPaste = (e: ClipboardEvent) => {
      if (Date.now() - last < 400 || editable(e.target) || editable(document.activeElement) || modalOpen() || !getClip().length) return;
      e.preventDefault();
      paste();
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('copy', onCopy);
    document.addEventListener('paste', onPaste);
    return () => { window.removeEventListener('keydown', onKey); document.removeEventListener('mousedown', onDown); document.removeEventListener('copy', onCopy); document.removeEventListener('paste', onPaste); };
  }, []);
}

/** Bar at the bottom while tasks are selected: move them all to a date (and time), copy, delete. */
export const SelBar: React.FC = () => {
  const sel = useSel();
  const app = useApp();
  const { tasks, effortLogs, patchTasks, bulkDeleteTasks, displayCategories } = app;
  const [dur, setDur] = React.useState('');
  const [cat, setCat] = React.useState('');
  const [more, setMore] = React.useState(false);
  // hide the bar while any window (edit task, settings, agent card) is open on top
  const [covered, setCovered] = React.useState(false);
  React.useEffect(() => {
    const f = () => setCovered(modalOpen());
    f();
    const id = window.setInterval(f, 200);
    return () => window.clearInterval(id);
  }, []);
  const today = useToday();
  const [date, setDate] = React.useState(today);
  const [time, setTime] = React.useState('');
  // forget ids of tasks that no longer exist
  React.useEffect(() => {
    if (!sel.size) return;
    const ok = [...sel].filter((id) => tasks.some((t) => t.id === id));
    if (ok.length !== sel.size) setSel(ok);
  }, [tasks, sel.size]);
  if (!sel.size || covered || (app as any).isTaskOpen) return null;
  const ids = [...sel];
  const picked = tasks.filter((t) => sel.has(t.id));
  const sameName = picked.length >= 2 && picked.every((t) => t.categoryId === picked[0].categoryId && t.title.trim().toLowerCase() === picked[0].title.trim().toLowerCase());
  const makeCounter = async () => {
    if (!window.confirm(`Turn these ${picked.length} "${picked[0].title}" tasks into ONE weekly-counter row?\n\nDone ones become ticks on the day they were done (their time stays in Report). The open ones are removed. You can Undo right after. Tip: Data Backup > Export first.`)) return;
    if (await convertToCounter(app as any, ids)) clearSel();
  };
  const setDuration = async () => {
    const n = Math.round(Number(dur));
    if (!n || n < 1 || n > 1440) return;
    await patchTasks(ids.map((id) => ({ id, updates: { duration: n } })), `Set ${n} min on ${ids.length} task${ids.length > 1 ? 's' : ''}`);
    setDur('');
  };
  const setProject = async (c: string) => {
    if (!c) return;
    await patchTasks(ids.map((id) => ({ id, updates: { categoryId: c } })), `Moved ${ids.length} task${ids.length > 1 ? 's' : ''} to a project`);
    setCat('');
  };
  const markDone = async () => {
    const now = new Date().toISOString();
    await patchTasks(ids.map((id) => ({ id, updates: { status: 'completed' as const, completed: true, completedAt: now } })), `Marked ${ids.length} done`);
  };
  const move = async () => {
    if (!date) return;
    await patchTasks(movePatches(tasks, ids, date, time || undefined, effortLogs), `Moved ${ids.length} task${ids.length > 1 ? 's' : ''}`);
  };
  return (
    <div className="u2-selbar" onMouseDown={(e) => e.stopPropagation()}>
      <span className="font-semibold">{ids.length} selected</span>
      <span className="opacity-30">|</span>
      <span className="mute">Move to</span>
      <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      <input type="time" value={time} step={900} onChange={(e) => setTime(e.target.value)} title="Optional: with a time they line up one after another" />
      <button type="button" className="go" onClick={move}>Move</button>
      <span className="opacity-30">|</span>
      <button type="button" className="ghost" onClick={() => setMore((m) => !m)} title="Change duration, project or status of all selected">{more ? 'Edit ▾' : 'Edit ▸'}</button>
      {more && (<>
        <input type="number" min={1} max={1440} placeholder="min" value={dur} onChange={(e) => setDur(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') setDuration(); }} style={{ width: 52 }} title="Duration in minutes for all selected" />
        <button type="button" className="go" onClick={setDuration}>Set</button>
        <select value={cat} onChange={(e) => setProject(e.target.value)} className="bg-transparent text-[13px] border-b border-[var(--u2-sec)]" title="Move all selected to a project"><option value="">Project…</option>{(displayCategories || []).map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        <button type="button" className="ghost" onClick={markDone}>Done</button>
      </>)}
      <span className="opacity-30">|</span>
      {sameName && <button type="button" className="ghost" onClick={makeCounter} title="Replaces these tasks with one row in the weekly counter">Make counter row</button>}
      <button type="button" className="ghost" onClick={() => { setClip(tasks.filter((t) => sel.has(t.id))); }} title="⌘C">Copy</button>
      <button type="button" className="ghost" onClick={() => { bulkDeleteTasks(ids); clearSel(); }}>Delete</button>
      <button type="button" className="ghost" onClick={clearSel} title="Esc">✕</button>
    </div>
  );
};
