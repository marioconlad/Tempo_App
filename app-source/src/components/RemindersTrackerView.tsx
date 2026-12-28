import { isOverdue, isVacationDay } from '../lib/vacation';
import React, { useState, useMemo, useEffect } from 'react';
import { Check, Clock, Trash2, Edit2, Plus, Brain, X, CheckCircle2, Eye, EyeOff } from '../lib/icons';
import { isTextEntry } from '../lib/taskSort';
import { useApp, isMenCategory } from '../context/AppContext';
import { Task } from '../types';
import { formatLocalDate } from '../lib/streak';
import { cleanDescription, dueLabel, isEventTask } from '../lib/display';

/**
 * Priority matrix (Eisenhower).
 *  Urgent    = overdue, or due within the next 2 days.
 *  Important = priority medium or high (low = not important).
 * Dragging an item to another quadrant changes its priority and, if needed, its due date.
 */
const URGENT_DAYS = 2;

interface Quad {
  id: 1 | 2 | 3 | 4;
  numeral: string;
  title: string;
  color: string;
  urgent: boolean;
  important: boolean;
}
const QUADS: Quad[] = [
  { id: 1, numeral: 'I', title: 'Urgent & important', color: '#FF453A', urgent: true, important: true },
  { id: 2, numeral: 'II', title: 'Not urgent & important', color: '#FF9F0A', urgent: false, important: true },
  { id: 3, numeral: 'III', title: 'Urgent & unimportant', color: '#0A84FF', urgent: true, important: false },
  { id: 4, numeral: 'IV', title: 'Not urgent & unimportant', color: '#30B866', urgent: false, important: false },
];

/** Darken colours that would be hard to read as text on white. */
const readable = (hex: string): string => {
  const m = /^#?([0-9a-f]{6})$/i.exec((hex || '').trim());
  if (!m) return hex || 'inherit';
  const n = parseInt(m[1], 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  const k = lum > 0.62 ? 0.62 : 1;
  const c = (v: number) => Math.round(v * k);
  return `rgb(${c(r)}, ${c(g)}, ${c(b)})`;
};

const addDaysIso = (iso: string, n: number): string => {
  const d = new Date(iso + 'T12:00:00');
  d.setDate(d.getDate() + n);
  return formatLocalDate(d);
};

export const RemindersTrackerView: React.FC = () => {
  const { tasks, categories, selectedCategory, toggleTaskCompletion, deleteTask, openTaskModal, bulkUpdateTasks, bulkDeleteTasks } = useApp();

  const [showDone, setShowDone] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [overQuad, setOverQuad] = useState<number | null>(null);

  const today = formatLocalDate(new Date());
  const urgentLimit = addDaysIso(today, URGENT_DAYS);
  const catColor = useMemo(() => new Map(categories.map((c) => [c.id, c.color] as [string, string])), [categories]);

  const quadOf = (t: Task): Quad => {
    const urgent = !!t.dueDate && t.dueDate <= urgentLimit && !(t.dueDate < today && isVacationDay(t.dueDate));
    const important = t.priority !== 'low';
    return QUADS.find((q) => q.urgent === urgent && q.important === important)!;
  };

  const groups = useMemo(() => {
    const list = tasks.filter((t) => {
      if (isMenCategory(t.categoryId)) return false;
      if (t.itemType === 'habit') return false;
      if (selectedCategory !== 'all' && t.categoryId !== selectedCategory) return false;
      return showDone ? true : !t.completed;
    });
    const out = new Map<number, Task[]>(QUADS.map((q) => [q.id, []]));
    list.forEach((t) => out.get(quadOf(t).id)!.push(t));
    out.forEach((arr) =>
      arr.sort((a, b) => (a.dueDate || '9999').localeCompare(b.dueDate || '9999') || (a.dueTime || '').localeCompare(b.dueTime || '') || a.title.localeCompare(b.title, undefined, { numeric: true }))
    );
    return out;
  }, [tasks, selectedCategory, showDone, urgentLimit]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTextEntry(document.activeElement)) return;
      if (e.key === 'Escape') setSelected(new Set());
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const onRowClick = (e: React.MouseEvent, id: string) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey) {
      setSelected((p) => {
        const n = new Set(p);
        n.has(id) ? n.delete(id) : n.add(id);
        return n;
      });
    } else {
      setSelected((p) => (p.size === 1 && p.has(id) ? new Set() : new Set([id])));
    }
  };

  const onDrop = async (e: React.DragEvent, q: Quad) => {
    e.preventDefault();
    setOverQuad(null);
    let ids: string[] = [];
    try {
      ids = JSON.parse(e.dataTransfer.getData('text/tempo-ids') || '[]');
    } catch {
      ids = [];
    }
    const moving = tasks.filter((t) => ids.includes(t.id));
    if (!moving.length) return;
    for (const t of moving) {
      const cur = quadOf(t);
      if (cur.id === q.id) continue;
      const updates: Partial<Task> = {};
      if (cur.important !== q.important) updates.priority = q.important ? (t.priority === 'low' || !t.priority ? 'medium' : t.priority) : 'low';
      if (cur.urgent !== q.urgent) updates.dueDate = q.urgent ? today : addDaysIso(today, 7);
      await bulkUpdateTasks([t.id], updates, `Moved "${t.title}" to ${q.title}`);
    }
    setSelected(new Set());
  };

  const row = (t: Task, q: Quad) => {
    const isSel = selected.has(t.id);
    const sub = cleanDescription(t.description);
    return (
      <div
        key={t.id}
        draggable
        onDragStart={(e) => {
          const ids = selected.has(t.id) ? Array.from(selected) : [t.id];
          e.dataTransfer.setData('text/tempo-ids', JSON.stringify(ids));
          e.dataTransfer.effectAllowed = 'move';
        }}
        onClick={(e) => onRowClick(e, t.id)}
        className={`group relative flex items-start gap-3 py-2.5 px-2 -mx-2 cursor-pointer select-none transition-colors ${
          isSel ? 'bg-black/[0.06] dark:bg-white/[0.10]' : 'hover:bg-black/[0.025] dark:hover:bg-white/[0.04]'
        }`}
      >
        <button
          type="button"
          aria-label="Complete"
          onClick={(e) => {
            e.stopPropagation();
            toggleTaskCompletion(t.id);
          }}
          className="mt-[2px] w-[18px] h-[18px] rounded-[5px] border-[1.6px] flex items-center justify-center shrink-0 cursor-pointer"
          style={{ borderColor: q.color, backgroundColor: t.completed ? q.color : 'transparent', color: '#fff' }}
        >
          {t.completed && <Check className="w-3 h-3 stroke-[3]" />}
        </button>
        <div className="min-w-0 flex-1">
          <span className={`text-[14px] leading-snug block break-words ${t.completed ? 'line-through opacity-50' : ''}`} style={{ color: readable(catColor.get(t.categoryId) || '') }}>
            {t.title}
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0 pt-[2px]">
          {isEventTask(t) && <Clock className="w-3.5 h-3.5 text-[#0A84FF]" aria-label="Event" />}
          {t.wellbeing && <Brain className="w-3.5 h-3.5 text-pink-500" aria-label="Counts for Mind" />}
          {t.dueDate && <span className={`text-[12px] ${isOverdue(t, today) ? 'text-[#FF453A]' : 'text-[#0A84FF]'}`}>{dueLabel(t.dueDate, today)}</span>}
        </div>
        <div className="absolute right-1 top-1.5 hidden group-hover:flex items-center gap-0.5 px-1 rounded-lg bg-white dark:bg-[#2C2C2E]">
          <button
            type="button"
            aria-label="Edit"
            title="Edit"
            onClick={(e) => {
              e.stopPropagation();
              openTaskModal(t);
            }}
            className="p-1 text-[var(--text-secondary)] hover:text-[#0A84FF] cursor-pointer"
          >
            <Edit2 className="w-3 h-3" />
          </button>
          <button
            type="button"
            aria-label="Delete"
            title="Delete"
            onClick={(e) => {
              e.stopPropagation();
              deleteTask(t.id);
            }}
            className="p-1 text-[var(--text-secondary)] hover:text-red-500 cursor-pointer"
          >
            <Trash2 className="w-3 h-3" />
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="h-full flex flex-col gap-3 min-h-0">
      <div className="flex items-center justify-between px-1 shrink-0">
        <h2 className="text-lg font-semibold tracking-tight text-[var(--text-primary)]">Priority matrix</h2>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowDone(!showDone)}
            aria-label={showDone ? 'Hide completed' : 'Show completed'}
            title={showDone ? 'Hide completed' : 'Show completed'}
            className={`p-2 rounded-full cursor-pointer ${showDone ? 'bg-[#0A84FF]/12 text-[#0A84FF]' : 'text-[var(--text-secondary)] hover:bg-black/5 dark:hover:bg-white/10'}`}
          >
            {showDone ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={() => openTaskModal(null, selectedCategory !== 'all' ? selectedCategory : undefined)}
            aria-label="New item"
            title="New item"
            className="w-8 h-8 rounded-full bg-[#0A84FF] text-white flex items-center justify-center cursor-pointer"
          >
            <Plus className="w-4 h-4 stroke-[2.5]" />
          </button>
        </div>
      </div>

      <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-2 md:grid-rows-2 gap-3">
        {QUADS.map((q) => {
          const items = groups.get(q.id) || [];
          return (
            <section
              key={q.id}
              onDragOver={(e) => {
                e.preventDefault();
                if (overQuad !== q.id) setOverQuad(q.id);
              }}
              onDragLeave={(e) => {
                if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node)) setOverQuad(null);
              }}
              onDrop={(e) => onDrop(e, q)}
              className="apple-panel rounded-[22px] p-5 flex flex-col min-h-0 overflow-hidden"
              style={overQuad === q.id ? { backgroundColor: q.color + '14' } : undefined}
            >
              <header className="flex items-center gap-2.5 mb-2 shrink-0">
                <span className="w-[22px] h-[22px] rounded-full flex items-center justify-center text-[10px] font-bold text-white" style={{ backgroundColor: q.color }}>
                  {q.numeral}
                </span>
                <h3 className="text-[14px] font-semibold" style={{ color: q.color }}>
                  {q.title}
                </h3>
                <span className="text-[12px] text-[var(--text-tertiary)]">{items.length}</span>
              </header>
              <div className="flex-1 min-h-0 overflow-y-auto">{items.map((t) => row(t, q))}</div>
            </section>
          );
        })}
      </div>

      {selected.size > 0 && (
        <div className="shrink-0 flex items-center gap-2 apple-panel rounded-[16px] px-4 py-2 text-xs">
          <span className="font-medium text-[var(--text-primary)]">{selected.size}</span>
          <button
            type="button"
            aria-label="Complete selected"
            title="Complete selected"
            onClick={() => {
              const ids = Array.from(selected);
              bulkUpdateTasks(ids, { completed: true, status: 'completed' }, `Completed ${ids.length} tasks`);
              setSelected(new Set());
            }}
            className="p-1.5 rounded-full text-[#0A84FF] hover:bg-[#0A84FF]/10 cursor-pointer"
          >
            <CheckCircle2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            aria-label="Delete selected"
            title="Delete selected"
            onClick={() => {
              bulkDeleteTasks(Array.from(selected));
              setSelected(new Set());
            }}
            className="p-1.5 rounded-full text-[var(--text-secondary)] hover:text-red-500 cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
          </button>
          <button type="button" aria-label="Clear selection" onClick={() => setSelected(new Set())} className="ml-auto p-1.5 text-[var(--text-secondary)] cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
};
