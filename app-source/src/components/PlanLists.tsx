import React, { useMemo } from 'react';
import { Check, Clock, Trash2, Edit2 } from '../lib/icons';
import { useApp, isMenCategory } from '../context/AppContext';
import { Task } from '../types';
import { useToday } from '../lib/useToday';
import { dueLabel, isEventTask } from '../lib/display';
import { isMissed } from '../lib/missed';
import { isOverdue } from '../lib/vacation';
import { CalEvent, useCalendar } from '../lib/appleCalendar';
import { formatLocalDate } from '../lib/streak';

/** Darken colours that would be hard to read as text on white. */
const readable = (hex: string): string => {
  const m = /^#?([0-9a-f]{6})$/i.exec((hex || '').trim());
  if (!m) return hex || 'inherit';
  const n = parseInt(m[1], 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  const k = (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.62 ? 0.62 : 1;
  return `rgb(${Math.round(r * k)}, ${Math.round(g * k)}, ${Math.round(b * k)})`;
};

/** Sunday of the current week (weeks run Monday → Sunday). */
const weekEnd = (today: string) => {
  const d = new Date(today + 'T12:00:00');
  d.setDate(d.getDate() + ((7 - d.getDay()) % 7));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const byPlan = (a: Task, b: Task) =>
  (a.dueDate || '9999').localeCompare(b.dueDate || '9999') ||
  (a.dueTime || '99:99').localeCompare(b.dueTime || '99:99') ||
  (a.dayRank || 99) - (b.dayRank || 99) ||
  a.title.localeCompare(b.title, undefined, { numeric: true });

/** Plan page: what is planned this week, then what was planned and not done. */
export const PlanLists: React.FC = () => {
  const { tasks, categories, selectedCategory, toggleTaskCompletion, deleteTask, openTaskModal } = useApp();
  const today = useToday();
  const end = weekEnd(today);
  const color = useMemo(() => new Map(categories.map((c) => [c.id, c.color] as [string, string])), [categories]);
  const { settings: cal, events } = useCalendar();

  const { week, forgot } = useMemo(() => {
    const open = tasks.filter(
      (t) => !t.completed && t.itemType !== 'habit' && !isMenCategory(t.categoryId) && (selectedCategory === 'all' || t.categoryId === selectedCategory)
    );
    return {
      week: open.filter((t) => t.dueDate && t.dueDate >= today && t.dueDate <= end).sort(byPlan),
      forgot: open
        .filter((t) => isMissed(t) || isOverdue(t, today))
        .sort((a, b) => (a.missedFrom || a.dueDate || '').localeCompare(b.missedFrom || b.dueDate || '') || a.title.localeCompare(b.title, undefined, { numeric: true })),
    };
  }, [tasks, selectedCategory, today, end]);

  // Your own calendar events this week (read-only), merged with the plan by time
  const weekRows = useMemo(() => {
    const evs = cal.enabled
      ? events.filter((e) => !e.tempo && e.end > Date.now() && formatLocalDate(new Date(e.start)) <= end)
      : [];
    const key = (x: { date: string; time: string }) => `${x.date} ${x.time}`;
    return [
      ...week.map((t) => ({ k: key({ date: t.dueDate!, time: t.dueTime || '99:99' }), t, e: undefined as CalEvent | undefined })),
      ...evs.map((e) => {
        const d = new Date(Math.max(e.start, new Date(today + 'T00:00:00').getTime()));
        const hhmm = e.allDay || e.start < new Date(today + 'T00:00:00').getTime() ? '00:00' : `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
        return { k: key({ date: formatLocalDate(d), time: hhmm }), t: undefined as Task | undefined, e };
      }),
    ].sort((a, b) => a.k.localeCompare(b.k));
  }, [week, events, cal.enabled, end, today]);

  const eventRow = (e: CalEvent) => {
    const date = formatLocalDate(new Date(Math.max(e.start, new Date(today + 'T00:00:00').getTime())));
    const time = e.allDay ? '' : new Date(e.start).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    return (
      <div key={'e' + e.id + e.start} title={e.calendar} className="flex items-center gap-3 h-10 border-b border-[rgba(55,53,47,0.08)] dark:border-white/[0.07] select-none">
        <span className="w-[17px] flex justify-center shrink-0">
          <span className="w-2 h-2 rounded-full" style={{ backgroundColor: e.color }} />
        </span>
        <span className="flex-1 min-w-0 truncate text-[14.5px] text-[var(--text-secondary)]">{e.title}</span>
        <span className="shrink-0 text-[13px] font-semibold text-[var(--text-primary)]">
          {dueLabel(date, today)}
          {time ? ` ${time}` : ''}
        </span>
      </div>
    );
  };

  const row = (t: Task, missed: boolean) => {
    const c = color.get(t.categoryId) || '#8E8E93';
    return (
      <div
        key={t.id}
        onDoubleClick={() => openTaskModal(t)}
        className="group relative flex items-center gap-3 h-10 border-b border-[rgba(55,53,47,0.08)] dark:border-white/[0.07] select-none"
      >
        <button
          type="button"
          aria-label="Complete"
          onClick={() => toggleTaskCompletion(t.id)}
          className="w-[17px] h-[17px] rounded-[5px] border-[1.6px] flex items-center justify-center shrink-0 cursor-pointer"
          style={{ borderColor: c }}
        >
          {t.completed && <Check className="w-3 h-3 stroke-[3]" />}
        </button>
        {missed && <span className="font-bold text-[#FF3B30] -mr-1">!</span>}
        <span className="flex-1 min-w-0 truncate text-[14.5px]" style={{ color: readable(c) }}>
          {t.title}
        </span>
        <span className="flex items-center gap-1.5 shrink-0 text-[13px] group-hover:opacity-0">
          {isEventTask(t) && <Clock className="w-3.5 h-3.5 text-[var(--text-secondary)]" />}
          {missed ? (
            <span className="text-[var(--text-secondary)]">{dueLabel(t.missedFrom || t.dueDate, today)}</span>
          ) : (
            <span className="font-semibold text-[var(--text-primary)]">
              {dueLabel(t.dueDate, today)}
              {t.dueTime ? ` ${t.dueTime}` : ''}
            </span>
          )}
        </span>
        <span className="absolute right-0 hidden group-hover:flex items-center gap-1">
          <button type="button" aria-label="Edit" title="Edit" onClick={() => openTaskModal(t)} className="p-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer">
            <Edit2 className="w-3.5 h-3.5" />
          </button>
          <button type="button" aria-label="Delete" title="Delete" onClick={() => deleteTask(t.id)} className="p-1 text-[var(--text-secondary)] hover:text-red-500 cursor-pointer">
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </span>
      </div>
    );
  };

  return (
    <div className="space-y-10 pb-10">
      <section>
        <h2 className="text-[22px] font-bold tracking-tight text-[var(--text-primary)] mb-2">This is what's planned for this week</h2>
        {weekRows.length ? weekRows.map((r) => (r.t ? row(r.t, false) : eventRow(r.e!))) : <p className="text-[14px] text-[var(--text-tertiary)] py-2">Nothing planned.</p>}
      </section>
      {forgot.length > 0 && (
        <section>
          <h2 className="text-[22px] font-bold tracking-tight text-[var(--text-primary)] mb-2">This is what you forgot about</h2>
          {forgot.map((t) => row(t, true))}
        </section>
      )}
    </div>
  );
};
