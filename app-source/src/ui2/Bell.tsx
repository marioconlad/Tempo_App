import React from 'react';
import { useLive } from './live';
import { createPortal } from 'react-dom';
import { useApp } from '../context/AppContext';
import { useToday } from '../lib/useToday';
import { addDays } from './util';
import { hm, remainingMin } from './plan';
import type { Task } from '../types';
import { isVacationDay, useVacation } from '../lib/vacation';

const localDay = (iso?: string) => { if (!iso) return ''; const d = new Date(iso); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

/** Bell at the top: what was missed and how the backlog is growing. */
export const Bell: React.FC = () => {
  const { isMenCategory, openTaskModal, patchTasks } = useApp();
  const { tasks, categories, effortLogs } = useLive();
  const today = useToday();
  const [open, setOpen] = React.useState(false);
  const vac = useVacation();
  const work = tasks.filter((t) => !isMenCategory(t.categoryId) && t.itemType !== 'habit' && !t.wellbeing);
  // travel mode: what fell on a travel day is not counted as missed
  const missed = work.filter((t) => !t.completed && ((t.dueDate && t.dueDate < today && !isVacationDay(t.dueDate, vac.ranges)) || (!t.dueDate && t.missedFrom && !isVacationDay(t.missedFrom, vac.ranges)))).sort((a, b) => (a.dueDate || a.missedFrom || '').localeCompare(b.dueDate || b.missedFrom || ''));
  const backlog = work.filter((t) => !t.completed && !t.dueDate);
  const mins = (t: Task) => (t.totalMinutes ? remainingMin(t, effortLogs) : t.duration || 30);
  const backlogH = backlog.reduce((m, t) => m + mins(t), 0);
  const weekAgo = addDays(today, -7);
  const addedWk = work.filter((t) => localDay(t.createdAt) > weekAgo).length;
  const doneWk = work.filter((t) => t.completed && localDay(t.completedAt) > weekAgo).length;
  const net = addedWk - doneWk;
  const cat = (id: string) => categories.find((c) => c.id === id);
  const n = missed.length;

  return (
    <>
      <button type="button" onClick={() => setOpen((o) => !o)} title="What you missed and the backlog" className="absolute right-6 top-[15px] z-30 w-8 h-8 flex items-center justify-center rounded-md hover:bg-[var(--u2-hover)] cursor-pointer">
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="opacity-70"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" /></svg>
        {n > 0 && !vac.on && <span className="absolute top-[3px] right-[2px] min-w-[15px] h-[15px] px-[3px] rounded-full bg-[#FF3B30] text-white text-[9.5px] font-bold leading-[15px] text-center">{n > 99 ? '99+' : n}</span>}
      </button>
      {open && createPortal(
        <div className="fixed inset-0 z-[60]" onClick={() => setOpen(false)}>
          <div className="u2 absolute right-5 top-14 w-[360px] max-h-[70vh] overflow-y-auto rounded-lg bg-white dark:bg-[#2a2a2c] shadow-[0_8px_30px_rgba(0,0,0,.2)] ring-1 ring-black/5 dark:ring-white/10 text-[13px] p-4" onClick={(e) => e.stopPropagation()}>
            <div className="text-[15px] font-bold pb-1.5 border-b-[1.5px] border-[var(--u2-sec)]">Backlog</div>
            <div className="flex items-baseline gap-5 py-3">
              <div><div className="text-[26px] font-bold leading-none">{backlog.length}</div><div className="mute text-[11px] mt-1">tasks</div></div>
              <div><div className="text-[26px] font-bold leading-none">{hm(backlogH)}</div><div className="mute text-[11px] mt-1">of work</div></div>
              <div><div className="text-[26px] font-bold leading-none" style={{ color: net > 0 ? '#C0563F' : net < 0 ? '#3E8760' : undefined }}>{net > 0 ? '+' : ''}{net}</div><div className="mute text-[11px] mt-1">this week ({addedWk} added, {doneWk} done)</div></div>
            </div>
            <div className="mute text-[12px] pb-2">{net > 0 ? 'Piling up: more came in than got done in the last 7 days.' : net < 0 ? 'Shrinking: you finished more than came in this week.' : 'Even: as much came in as got done this week.'}</div>
            <div className="text-[15px] font-bold pt-3 pb-1.5 border-b-[1.5px] border-[var(--u2-sec)] flex items-center">Missed <span className="mute font-normal ml-2">{n}</span>
              {n > 0 && <button type="button" className="ghost ml-auto !text-[12px] text-[#0A84FF]" onClick={async () => { await patchTasks(missed.map((t) => ({ id: t.id, updates: { dueDate: today } })), `Moved ${n} missed tasks to today`); setOpen(false); }}>Move all to today</button>}
            </div>
            {n === 0 && <div className="mute py-3">Nothing missed.</div>}
            {vac.on && <div className="mute py-1 text-[12px]">Travel mode is on: no red alerts, days away are not counted.</div>}
            {missed.slice(0, 40).map((t) => (
              <div key={t.id} onClick={() => { setOpen(false); openTaskModal(t); }} className="rowl py-1.5 flex items-center gap-2 cursor-pointer hover:bg-[var(--u2-hover)]">
                <span className="u2-dot" style={{ background: cat(t.categoryId)?.color || '#8E8E93' }} />
                <span className="flex-1 truncate">{t.title}</span>
                <span className="mute text-[11px]">{new Date((t.dueDate || t.missedFrom) + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</span>
              </div>
            ))}
          </div>
        </div>, document.body)}
    </>
  );
};
