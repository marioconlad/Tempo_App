import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Trash2, X } from '../lib/icons';
import { useApp } from '../context/AppContext';
import { completionDate } from '../lib/timeUse';
import { setEventProject, type MeetingTime } from '../lib/eventProjects';

const inp = 'bg-transparent text-[12px] text-[var(--text-secondary)] focus:outline-hidden tabular-nums';

/**
 * Right-click on a project's piece of a day bar in the Report: everything that makes up that time,
 * each editable — finished tasks (day, time, duration, delete), logged time (day, duration, delete)
 * and linked calendar meetings (unlink only; edit those in Apple Calendar).
 */
export const DayBlockMenu: React.FC<{
  x: number;
  y: number;
  date: string;
  categoryId: string;
  meetings: MeetingTime[];
  maxDate: string;
  onClose: () => void;
}> = ({ x, y, date, categoryId, meetings, maxDate, onClose }) => {
  const { tasks, categories, effortLogs, updateTask, deleteTask, updateEffortLog, removeEffortLog } = useApp();
  const ref = useRef<HTMLDivElement>(null);
  const cat = categories.find((c) => c.id === categoryId);
  const done = tasks.filter((t) => t.completed && t.itemType !== 'habit' && t.categoryId === categoryId && completionDate(t) === date);
  const logs = effortLogs.filter((l) => l.date === date && l.categoryId === categoryId);
  const meet = meetings.filter((m) => m.date === date && m.categoryId === categoryId);

  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);

  const moveTask = (id: string, day: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day > maxDate) return;
    const [yy, mm, dd] = day.split('-').map(Number);
    updateTask(id, { dueDate: day, completedAt: new Date(yy, mm - 1, dd, 12).toISOString() });
  };
  const mins = (v: string) => {
    const n = Math.round(Number(v));
    return Number.isFinite(n) && n > 0 ? Math.min(24 * 60, n) : undefined;
  };
  const left = Math.min(x, window.innerWidth - 470);
  const top = Math.min(y, window.innerHeight - 320);
  const empty = !done.length && !logs.length && !meet.length;

  // rendered on <body> so no parent container can clip or shift it
  return createPortal(
    <div className="fixed inset-0 z-[90]" onMouseDown={(e) => e.target === e.currentTarget && onClose()} onContextMenu={(e) => (e.preventDefault(), onClose())}>
      <div
        ref={ref}
        role="dialog"
        className="absolute w-[450px] max-h-[320px] overflow-y-auto rounded-xl bg-white dark:bg-[#2C2C2E] shadow-[0_8px_30px_rgba(0,0,0,0.18)] px-3 py-2.5 text-[13px]"
        style={{ left, top }}
      >
        <div className="flex items-center gap-2 mb-1.5">
          <span className="w-2 h-2 rounded-full" style={{ backgroundColor: cat?.color || '#8E8E93' }} />
          <b className="text-[var(--text-primary)]">{cat?.name || 'Project'}</b>
          <span className="text-[#8E8E93]">{new Date(date + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}</span>
          <button type="button" aria-label="Close" onClick={onClose} className="ml-auto p-0.5 text-[#8E8E93] hover:text-[var(--text-primary)] cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
        {empty && <div className="text-[#8E8E93] py-1">Nothing here.</div>}

        {done.map((t) => (
          <div key={t.id} className="flex items-center gap-2 py-1">
            <span className="flex-1 min-w-0 truncate text-[var(--text-primary)]" title={t.title}>
              {t.title}
            </span>
            <input type="date" aria-label="Day" value={date} max={maxDate} onChange={(e) => moveTask(t.id, e.target.value)} className={inp} />
            <input type="time" aria-label="Time" value={t.dueTime || ''} onChange={(e) => updateTask(t.id, { dueTime: e.target.value || undefined })} className={inp} />
            <input
              type="number"
              aria-label="Minutes"
              min={5}
              step={5}
              defaultValue={t.duration || ''}
              onBlur={(e) => updateTask(t.id, { duration: mins(e.target.value) })}
              onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
              className={`${inp} w-11 text-right`}
            />
            <span className="text-[11px] text-[#AEAEB2]">min</span>
            <button type="button" title="Delete task" aria-label="Delete task" onClick={() => deleteTask(t.id)} className="p-0.5 text-[#AEAEB2] hover:text-red-500 cursor-pointer">
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}

        {logs.map((l) => (
          <div key={l.id} className="flex items-center gap-2 py-1">
            <span className="flex-1 min-w-0 truncate text-[var(--text-primary)]">{(l.taskId && tasks.find((t) => t.id === l.taskId)?.title) || l.note || 'Time logged'}</span>
            <input type="date" aria-label="Day" value={l.date} max={maxDate} onChange={(e) => e.target.value && e.target.value <= maxDate && updateEffortLog(l.id, { date: e.target.value })} className={inp} />
            <input
              type="number"
              aria-label="Minutes"
              min={5}
              step={5}
              defaultValue={l.minutes}
              onBlur={(e) => {
                const m = mins(e.target.value);
                if (m) updateEffortLog(l.id, { minutes: m });
              }}
              onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
              className={`${inp} w-11 text-right`}
            />
            <span className="text-[11px] text-[#AEAEB2]">min</span>
            <button type="button" title="Delete logged time" aria-label="Delete logged time" onClick={() => removeEffortLog(l.id)} className="p-0.5 text-[#AEAEB2] hover:text-red-500 cursor-pointer">
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}

        {meet.map((m) => (
          <div key={m.id + m.date} className="flex items-center gap-2 py-1" title="Meeting from your calendar. Change its time in Apple Calendar.">
            <span className="w-1.5 h-1.5 rounded-[1px] shrink-0" style={{ backgroundColor: cat?.color }} />
            <span className="flex-1 min-w-0 truncate text-[var(--text-primary)]">{m.title}</span>
            <span className={`${inp} text-[#8E8E93]`}>{m.minutes} min</span>
            <button type="button" title="Unlink from this project" aria-label="Unlink meeting" onClick={() => setEventProject(m.id.split(':')[0], 'none')} className="p-0.5 text-[#AEAEB2] hover:text-red-500 cursor-pointer">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </div>
    </div>,
    document.body
  );
};
