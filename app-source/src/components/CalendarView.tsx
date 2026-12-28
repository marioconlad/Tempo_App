import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  ChevronLeft,
  Folder,
  ChevronRight,
  ChevronDown,
  Plus,
  Check,
  Clock,
  Trash2,
  Edit2,
  Copy,
  Brain,
  X,
  CalendarDays,
  Inbox as InboxIcon,
} from '../lib/icons';
import { SortControl } from './SortControl';
import { sortTasksBy, useTaskSort, isTextEntry } from '../lib/taskSort';
import { useApp, isMenCategory } from '../context/AppContext';
import { Task, Category } from '../types';
import { CategoryIcon } from './CategoryIcon';
import { formatLocalDate } from '../lib/streak';
import { cleanDescription, isEventTask } from '../lib/display';
import { notCountable } from '../lib/dayStats';
import { markersOn, useTrackers } from '../lib/trackers';
import { useToday } from '../lib/useToday';
import { selectClick, setSelectAnchor } from '../lib/selection';
import { eventsOn, moveCalendarEvent, useCalendar, type CalEvent } from '../lib/appleCalendar';
import { cleanEventTitle, projectOfEvent, setEventProject, useEventLinks } from '../lib/eventProjects';
import { completionDate, dayLoad, dayMinutes, dayDots, fmtMin, shortMin } from '../lib/timeUse';

const ACCENT = '#0A84FF';
const HOUR_H = 52;
const DAY_GOAL_MIN = 480;
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** Darken pale colours so they stay readable as text */
const readable = (hex: string): string => {
  const m = /^#?([0-9a-f]{6})$/i.exec((hex || '').trim());
  if (!m) return hex || 'inherit';
  const n = parseInt(m[1], 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  const k = (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.62 ? 0.62 : 1;
  return `rgb(${Math.round(r * k)}, ${Math.round(g * k)}, ${Math.round(b * k)})`;
};

const toMin = (hhmm: string): number => {
  const [h, m] = hhmm.split(':').map((x) => parseInt(x, 10));
  return (h || 0) * 60 + (m || 0);
};
const hhmm = (m: number): string => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const parseLocal = (s: string): Date => new Date(s + 'T12:00:00');
const mondayOf = (d: Date): Date => {
  const x = new Date(d);
  x.setHours(12, 0, 0, 0);
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return x;
};
const addDays = (d: Date, n: number): Date => {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
};

interface Block {
  key: string;
  title: string;
  color: string;
  start: number;
  dur: number;
  kind: 'planned' | 'logged' | 'calendar';
  sub?: string;
  done?: boolean;
  task?: Task;
  logId?: string;
  eventId?: string;
  projId?: string;
  ev?: CalEvent; // the Apple Calendar event behind a calendar block
  col: number;
  cols: number;
}

export const CalendarView: React.FC = () => {
  const {
    tasks,
    categories,
    displayCategories,
    selectedCategory,
    effortLogs,
    removeEffortLog,
    toggleTaskCompletion,
    openTaskModal,
    duplicateTask,
    deleteTask,
    bulkDeleteTasks,
    bulkSetDate,
    bulkClearDateTime,
    updateTask,
  } = useApp();

  const [currentDate, setCurrentDate] = useState<Date>(new Date());
  const [calView, setCalView] = useState<'week' | 'month'>(() => {
    try {
      return localStorage.getItem('tempo_cal_view') === 'month' ? 'month' : 'week';
    } catch {
      return 'week';
    }
  });
  const changeCalView = (v: 'week' | 'month') => {
    setCalView(v);
    try {
      localStorage.setItem('tempo_cal_view', v);
    } catch {
      // ignore
    }
  };
  const [selectedDateStr, setSelectedDateStr] = useState<string>(formatLocalDate(new Date()));
  const [selectedTaskIds, setSelectedTaskIds] = useState<Set<string>>(new Set());
  const [openAssigned, setOpenAssigned] = useState(true);
  const [openBacklog, setOpenBacklog] = useState(true);
  const [collapsedCats, setCollapsedCats] = useState<Record<string, boolean>>({});
  const [bulkDate, setBulkDate] = useState('');
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const sort = useTaskSort('calendar');

  const todayStr = formatLocalDate(new Date());
  const catById = useMemo(() => new Map(categories.map((c) => [c.id, c] as [string, Category])), [categories]);
  const colorOf = (t: Task) => catById.get(t.categoryId)?.color || ACCENT;
  const skipMen = (t: Task) => isMenCategory(t.categoryId);

  // Week strip
  const weekDays = useMemo(() => {
    const mon = mondayOf(currentDate);
    return Array.from({ length: 7 }, (_, i) => {
      const d = addDays(mon, i);
      return { str: formatLocalDate(d), num: d.getDate(), label: WEEKDAYS[i] };
    });
  }, [currentDate]);

  // Month grid (Monday first, whole weeks)
  const monthCells = useMemo(() => {
    const y = currentDate.getFullYear();
    const m = currentDate.getMonth();
    const first = new Date(y, m, 1, 12);
    const last = new Date(y, m + 1, 0, 12);
    const start = mondayOf(first);
    const end = addDays(mondayOf(last), 6);
    const cells: { str: string; num: number; inMonth: boolean }[] = [];
    for (let d = start; d <= end; d = addDays(d, 1)) {
      cells.push({ str: formatLocalDate(d), num: d.getDate(), inMonth: d.getMonth() === m });
    }
    return cells;
  }, [currentDate]);

  // Open items are listed on their date; finished items stay on the day they count for (ticked, struck through).
  // The backlog only holds open items without a date.
  const loadTasks = useMemo(() => tasks.filter((t) => !skipMen(t) && (selectedCategory === 'all' || t.categoryId === selectedCategory)), [tasks, selectedCategory]);
  const visibleTasks = useMemo(() => loadTasks.filter((t) => !t.completed), [loadTasks]);

  const tasksByDate = useMemo(() => {
    const map = new Map<string, Task[]>();
    loadTasks.forEach((t) => {
      if (t.completed && t.itemType === 'habit') return;
      const day = t.completed ? completionDate(t) : t.dueDate;
      if (!day) return;
      const arr = map.get(day) || [];
      arr.push(t);
      map.set(day, arr);
    });
    return map;
  }, [loadTasks]);

  const trk = useTrackers();
  const { settings: calSet, events: calEvents } = useCalendar();
  const calOn = (date: string) => (calSet.enabled ? eventsOn(date, calEvents) : []);
  const evLinks = useEventLinks();
  const projOf = (e: CalEvent) => projectOfEvent(e, categories, evLinks);
  /** An invisible project menu laid over an event: click the event, pick a project. */
  const projectPick = (eventId: string, value?: string) => (
    <select
      aria-label="Project for this event"
      title="Link to a project"
      value={value || ''}
      onChange={(ev) => setEventProject(eventId, ev.target.value || 'none')}
      className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
    >
      <option value="">No project</option>
      {displayCategories.map((c) => (
        <option key={c.id} value={c.id}>
          {c.name}
        </option>
      ))}
    </select>
  );
  useToday(); // re-render when the day changes while the window stays open
  const renderMarkers = (date: string, onBlue = false) =>
    markersOn(trk, date).map((m) => (
      <span
        key={m.tracker.id}
        title={`${m.tracker.name}: ${m.count}`}
        className="text-[11px] font-bold leading-none tabular-nums"
        style={{ color: onBlue ? '#fff' : m.tracker.color }}
      >
        {m.count}
      </span>
    ));
  const minsFor = (date: string) =>
    dayMinutes(date, loadTasks, effortLogs.filter((l) => selectedCategory === 'all' || l.categoryId === selectedCategory), notCountable).minutes;
  const dotsFor = (date: string) => dayDots(date, loadTasks);
  const loadFor = (date: string) => dayLoad(date, loadTasks, effortLogs.filter((l) => selectedCategory === 'all' || l.categoryId === selectedCategory));

  // Filled dot = completed, ring = still open. Capped, then "+N". Title on hover.
  const renderDots = (dots: ReturnType<typeof dayDots>, cap: number, onBlue = false) => (
    <>
      {dots.slice(0, cap).map((d) => {
        const col = colorOf({ categoryId: d.categoryId } as Task);
        return (
          <span
            key={d.id}
            title={`${d.title}${d.filled ? ' (done)' : ''}`}
            className="w-1.5 h-1.5 rounded-full box-border"
            style={d.filled ? { backgroundColor: onBlue ? '#fff' : col } : { border: `1.5px solid ${onBlue ? '#fff' : col}` }}
          />
        );
      })}
      {dots.length > cap && <span className="text-[10px] leading-none text-[var(--text-tertiary)]">+{dots.length - cap}</span>}
    </>
  );

  // Your calendar events as small squares (tasks are round)
  const renderCalDots = (date: string, onBlue = false) =>
    calOn(date)
      .slice(0, 4)
      .map((e) => <span key={e.id + e.start} title={`${e.title} · ${e.calendar}`} className="w-1.5 h-1.5 rounded-[1px]" style={{ backgroundColor: onBlue ? '#fff' : e.color }} />);

  const assigned = useMemo(
    () => {
      const all = tasksByDate.get(selectedDateStr) || [];
      return [...sortTasksBy(all.filter((t) => !t.completed), sort.field, sort.dir), ...sortTasksBy(all.filter((t) => t.completed), sort.field, sort.dir)];
    },
    [tasksByDate, selectedDateStr, sort.field, sort.dir]
  );
  const backlog = useMemo(() => sortTasksBy(visibleTasks.filter((t) => !t.dueDate), sort.field, sort.dir), [visibleTasks, sort.field, sort.dir]);
  const backlogByCat = useMemo(() => {
    const cats = selectedCategory === 'all' ? displayCategories : displayCategories.filter((c) => c.id === selectedCategory);
    return cats.map((c) => ({ cat: c, items: backlog.filter((t) => t.categoryId === c.id) })).filter((g) => g.items.length > 0);
  }, [displayCategories, backlog, selectedCategory]);

  // Keyboard: Esc clears selection
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTextEntry(document.activeElement)) return;
      if (e.key === 'Escape') setSelectedTaskIds(new Set());
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // ---- Day timeline blocks -------------------------------------------------
  const dayBlocks = useMemo(() => {
    const logs = effortLogs.filter((l) => l.date === selectedDateStr && (selectedCategory === 'all' || l.categoryId === selectedCategory));
    const loggedTaskIds = new Set(logs.map((l) => l.taskId).filter(Boolean) as string[]);
    const dayTasks = tasksByDate.get(selectedDateStr) || [];

    const fixed: Block[] = [];
    const floating: Omit<Block, 'start' | 'col' | 'cols'>[] = [];

    dayTasks.forEach((t) => {
      if (t.dueTime) {
        fixed.push({
          key: 't' + t.id,
          title: t.title,
          color: colorOf(t),
          start: toMin(t.dueTime),
          dur: t.duration || 60,
          kind: 'planned',
          done: !!t.completed,
          task: t,
          col: 0,
          cols: 1,
        });
      } else if (t.duration && !loggedTaskIds.has(t.id)) {
        floating.push({ key: 't' + t.id, title: t.title, color: colorOf(t), dur: t.duration, kind: 'planned', done: !!t.completed, task: t });
      }
    });
    // Your own calendar events: fixed, read-only
    const d0 = new Date(selectedDateStr + 'T00:00:00').getTime();
    calOn(selectedDateStr)
      .filter((e) => !e.allDay)
      .forEach((e) => {
        const st = Math.max(0, Math.round((e.start - d0) / 60000));
        const en = Math.min(24 * 60, Math.round((e.end - d0) / 60000));
        const pid = projOf(e);
        const pc = pid ? catById.get(pid) : undefined;
        fixed.push({ key: 'c' + e.id + e.start, title: cleanEventTitle(e.title, categories), color: pc?.color || e.color, start: st, dur: Math.max(15, en - st), kind: 'calendar', sub: pc ? `${pc.name} · ${e.calendar}` : e.calendar, eventId: e.id, projId: pid, ev: e, col: 0, cols: 1 });
      });
    logs.forEach((l) => {
      const t = l.taskId ? tasks.find((x) => x.id === l.taskId) : undefined;
      const cat = catById.get(l.categoryId);
      floating.push({
        key: 'l' + l.id,
        title: t?.title || l.note || cat?.name || 'Time logged',
        color: cat?.color || ACCENT,
        dur: l.minutes,
        kind: 'logged',
        logId: l.id,
        task: t,
      });
    });

    // Items without a clock time fill the day from 08:00, skipping fixed events
    const placed: Block[] = [...fixed];
    let cursor = 8 * 60;
    floating.forEach((f) => {
      let start = cursor;
      let moved = true;
      while (moved) {
        moved = false;
        for (const x of fixed) {
          if (start < x.start + x.dur && start + f.dur > x.start) {
            start = x.start + x.dur;
            moved = true;
          }
        }
      }
      if (start + f.dur > 24 * 60) start = Math.max(0, 24 * 60 - f.dur);
      placed.push({ ...f, start, col: 0, cols: 1 });
      cursor = start + f.dur;
    });

    // Columns for overlapping blocks
    placed.sort((a, b) => a.start - b.start);
    const colEnds: number[] = [];
    placed.forEach((b) => {
      let c = colEnds.findIndex((e) => e <= b.start);
      if (c === -1) {
        c = colEnds.length;
        colEnds.push(0);
      }
      colEnds[c] = b.start + b.dur;
      b.col = c;
    });
    const total = Math.max(1, colEnds.length);
    placed.forEach((b) => (b.cols = total));
    return placed;
  }, [effortLogs, tasksByDate, selectedDateStr, selectedCategory, tasks, catById, calEvents, calSet.enabled, evLinks, categories]);

  const noTimeTasks = useMemo(
    () => (tasksByDate.get(selectedDateStr) || []).filter((t) => !t.dueTime && !t.duration),
    [tasksByDate, selectedDateStr]
  );

  const startHour = Math.max(0, Math.min(7, ...dayBlocks.map((b) => Math.floor(b.start / 60))));
  const endHour = Math.min(24, Math.max(20, ...dayBlocks.map((b) => Math.ceil((b.start + b.dur) / 60))));
  const gridH = (endHour - startHour) * HOUR_H;
  const dayStats = loadFor(selectedDateStr);
  const nowMin = (() => {
    const n = new Date();
    return n.getHours() * 60 + n.getMinutes();
  })();

  // ---- Drag a block up or down in the day view to change its time ------------------
  // Works for timed tasks, tasks with only a length (they get a time where you drop them) and Apple Calendar events.
  // Snaps to 15 minutes. A press without movement is a normal click.
  // mode: 'move' the whole block, or stretch its 'top' (start) or 'bottom' (end) edge like in Teams
  type DragMode = 'move' | 'top' | 'bottom';
  const [timeDrag, setTimeDrag] = useState<{ key: string; dy: number; mode: DragMode } | null>(null);
  const dragRef = useRef<{ key: string; y0: number; moved: boolean; mode: DragMode } | null>(null);
  /** New start and length for a block after a drag of dy pixels. Length never below 15 min, never past midnight. */
  const dragged = (b: Block, dy: number, mode: DragMode) => {
    const delta = snapDelta(dy);
    if (mode === 'bottom') return { start: b.start, dur: Math.max(15, Math.min(24 * 60 - b.start, b.dur + delta)) };
    if (mode === 'top') {
      const end = b.start + b.dur;
      const start = Math.max(0, Math.min(end - 15, b.start + delta));
      return { start, dur: end - start };
    }
    return { start: Math.max(0, Math.min(24 * 60 - b.dur, b.start + delta)), dur: b.dur };
  };
  const [calMsg, setCalMsg] = useState<string | null>(null);
  const snapDelta = (dy: number) => Math.round(((dy / HOUR_H) * 60) / 15) * 15;
  const canDrag = (b: Block) => (b.kind === 'calendar' ? Boolean(b.ev && !b.ev.allDay) : Boolean(b.task && b.kind !== 'logged' && !b.done));
  const blockDragProps = (b: Block) =>
    canDrag(b)
      ? {
          onPointerDown: (e: React.PointerEvent) => {
            if (e.button !== 0 || (e.target as Element).closest('button, select, input, a')) return;
            const edge = (e.target as Element).closest('[data-edge]')?.getAttribute('data-edge') as DragMode | null;
            dragRef.current = { key: b.key, y0: e.clientY, moved: false, mode: edge || 'move' };
            (e.currentTarget as Element).setPointerCapture(e.pointerId);
          },
          onPointerMove: (e: React.PointerEvent) => {
            const d = dragRef.current;
            if (!d || d.key !== b.key) return;
            const dy = e.clientY - d.y0;
            if (!d.moved && Math.abs(dy) < 4) return;
            d.moved = true;
            setTimeDrag({ key: b.key, dy, mode: d.mode });
          },
          onPointerUp: async (e: React.PointerEvent) => {
            const d = dragRef.current;
            dragRef.current = null;
            setTimeDrag(null);
            if (!d || !d.moved) return;
            if (!snapDelta(e.clientY - d.y0)) return;
            const { start, dur } = dragged(b, e.clientY - d.y0, d.mode);
            if (b.kind === 'calendar' && b.ev) {
              const err = await moveCalendarEvent(b.ev, b.ev.start + (start - b.start) * 60000, dur * 60000);
              setCalMsg(err);
              if (err) setTimeout(() => setCalMsg(null), 5000);
            } else if (b.task) {
              // stretching only the end of a task without a time keeps it without a time
              const keepFloating = d.mode === 'bottom' && !b.task.dueTime;
              await updateTask(b.task.id, keepFloating ? { duration: dur } : { dueTime: hhmm(start), duration: dur });
            }
          },
          onPointerCancel: () => {
            dragRef.current = null;
            setTimeDrag(null);
          },
          style: { cursor: 'grab', touchAction: 'none' as const },
        }
      : {};
  /** Where a block is drawn: its own place, or under the pointer while it is dragged. */
  const shownStart = (b: Block) => (timeDrag?.key === b.key ? dragged(b, timeDrag.dy, timeDrag.mode).start : b.start);
  const shownDur = (b: Block) => (timeDrag?.key === b.key ? dragged(b, timeDrag.dy, timeDrag.mode).dur : b.dur);
  /** Thin grab zones on the top and bottom edge of a block. */
  const edges = (b: Block) =>
    canDrag(b) ? (
      <>
        <div data-edge="top" className="absolute left-0 right-0 top-0 h-[6px] cursor-ns-resize" />
        <div data-edge="bottom" className="absolute left-0 right-0 bottom-0 h-[6px] cursor-ns-resize" />
      </>
    ) : null;

  // ---- Selection + drag ----------------------------------------------------
  const onRowClick = (e: React.MouseEvent, task: Task) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey) {
      const ev = { shiftKey: e.shiftKey, currentTarget: e.currentTarget };
      setSelectedTaskIds((prev) => selectClick(ev, task.id, prev));
    } else {
      setSelectAnchor(task.id);
      setSelectedTaskIds((prev) => (prev.size === 1 && prev.has(task.id) ? new Set() : new Set([task.id])));
    }
  };

  const onDragStart = (e: React.DragEvent, task: Task) => {
    const ids = selectedTaskIds.has(task.id) ? Array.from(selectedTaskIds) : [task.id];
    e.dataTransfer.setData('text/tempo-ids', JSON.stringify(ids));
    e.dataTransfer.effectAllowed = 'move';
  };
  const readIds = (e: React.DragEvent): string[] => {
    try {
      const v = JSON.parse(e.dataTransfer.getData('text/tempo-ids') || '[]');
      return Array.isArray(v) ? v : [];
    } catch {
      return [];
    }
  };
  const dropOnDate = async (e: React.DragEvent, date: string) => {
    e.preventDefault();
    setDropTarget(null);
    const ids = readIds(e);
    if (ids.length) {
      await bulkSetDate(ids, date);
      setSelectedTaskIds(new Set());
    }
  };
  const dropOnBacklog = async (e: React.DragEvent) => {
    e.preventDefault();
    setDropTarget(null);
    const ids = readIds(e);
    if (ids.length) {
      await bulkClearDateTime(ids);
      setSelectedTaskIds(new Set());
    }
  };
  const dateDropProps = (date: string) => ({
    onDragOver: (e: React.DragEvent) => {
      e.preventDefault();
      if (dropTarget !== date) setDropTarget(date);
    },
    onDragLeave: () => setDropTarget((c) => (c === date ? null : c)),
    onDrop: (e: React.DragEvent) => dropOnDate(e, date),
  });

  // ---- Navigation ----------------------------------------------------------
  const go = (dir: -1 | 1) => {
    const d = new Date(currentDate);
    if (calView === 'week') d.setDate(d.getDate() + dir * 7);
    else d.setMonth(d.getMonth() + dir, 1);
    setCurrentDate(d);
  };
  const goToday = () => {
    setCurrentDate(new Date());
    setSelectedDateStr(todayStr);
  };
  const selectDay = (str: string) => {
    setSelectedDateStr(str);
    const d = parseLocal(str);
    if (calView === 'month' && (d.getMonth() !== currentDate.getMonth() || d.getFullYear() !== currentDate.getFullYear())) setCurrentDate(d);
  };
  const title = currentDate.toLocaleString('default', { month: 'long', year: 'numeric' });
  const selectedLabel = parseLocal(selectedDateStr).toLocaleDateString('default', { weekday: 'long', day: 'numeric', month: 'long' });

  // ---- Pieces --------------------------------------------------------------
  const IconBtn: React.FC<{ onClick: () => void; label: string; children: React.ReactNode; danger?: boolean }> = ({ onClick, label, children, danger }) => (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className={`p-1 rounded-md text-[var(--text-secondary)] ${danger ? 'hover:text-red-500' : 'hover:text-[#0A84FF]'} cursor-pointer`}
    >
      {children}
    </button>
  );

  // plain function (not a component) so the dragged row is not remounted while hovering drop targets
  const renderRow = (task: Task) => {
    const sel = selectedTaskIds.has(task.id);
    const sub = cleanDescription(task.description);
    const color = colorOf(task);
    return (
      <div
        key={task.id}
        draggable
        onDragStart={(e) => onDragStart(e, task)}
        data-task-id={task.id}
        onClick={(e) => onRowClick(e, task)}
        className={`group relative flex items-start gap-2.5 px-3 py-2 cursor-pointer select-none transition-colors ${
          sel ? 'bg-black/[0.06] dark:bg-white/[0.10]' : 'hover:bg-black/[0.03] dark:hover:bg-white/[0.04]'
        }`}
      >
        <span className="absolute left-0 top-2 bottom-2 w-[3px] rounded-full" style={{ backgroundColor: color }} />
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            toggleTaskCompletion(task.id);
          }}
          aria-label="Complete"
          className={`mt-[1px] w-[18px] h-[18px] rounded-full flex items-center justify-center shrink-0 cursor-pointer transition ${
            task.completed ? 'text-white border' : 'border-[1.5px] border-[rgba(60,60,67,0.35)] dark:border-[rgba(255,255,255,0.45)]'
          }`}
          style={task.completed ? { backgroundColor: ACCENT, borderColor: ACCENT } : undefined}
        >
          {task.completed && <Check className="w-2.5 h-2.5 stroke-[3]" />}
        </button>
        <div className="min-w-0 flex-1">
          <span className={`text-[13px] leading-snug block break-words ${task.completed ? 'line-through text-[var(--text-secondary)]' : 'text-[var(--text-primary)]'}`}>
            {task.title}
          </span>
          {sub && <span className="text-[11px] text-[var(--text-tertiary)] block truncate">{sub}</span>}
        </div>
        <div className="flex items-center gap-1.5 shrink-0 pt-0.5">
          {task.duration ? <span className="text-[11px] text-[var(--text-tertiary)]">{shortMin(task.duration)}</span> : null}
          {isEventTask(task) && <Clock className="w-3.5 h-3.5 text-[#0A84FF]" aria-label="Event" />}
          {task.wellbeing && <Brain className="w-3.5 h-3.5 text-pink-500" aria-label="Counts for Mind" />}
        </div>
        <div className="absolute right-2 top-1.5 hidden group-hover:flex items-center gap-0.5 px-1 rounded-lg bg-white dark:bg-[#2C2C2E]">
          <IconBtn label="Duplicate" onClick={() => duplicateTask(task.id)}>
            <Copy className="w-3 h-3" />
          </IconBtn>
          <IconBtn label="Edit" onClick={() => openTaskModal(task)}>
            <Edit2 className="w-3 h-3" />
          </IconBtn>
          <IconBtn label="Delete" danger onClick={() => deleteTask(task.id)}>
            <Trash2 className="w-3 h-3" />
          </IconBtn>
        </div>
      </div>
    );
  };

  const SectionHead: React.FC<{ icon: React.ReactNode; title: string; count: number; open: boolean; toggle: () => void; extra?: React.ReactNode }> = ({
    icon,
    title: t,
    count,
    open,
    toggle,
    extra,
  }) => (
    <div className="flex items-center gap-2 px-4 py-3">
      <button type="button" onClick={toggle} aria-expanded={open} className="flex items-center gap-2 flex-1 min-w-0 text-left cursor-pointer">
        <ChevronDown className={`w-4 h-4 text-[var(--text-secondary)] transition-transform ${open ? '' : '-rotate-90'}`} />
        <span className="text-[#0A84FF]">{icon}</span>
        <span className="text-sm font-semibold text-[var(--text-primary)] truncate">{t}</span>
        <span className="text-xs text-[var(--text-tertiary)]">{count}</span>
      </button>
      {extra}
    </div>
  );

  return (
    <div className="h-full flex flex-col gap-3 min-h-0">
      {/* Header */}
      <div className="apple-panel rounded-[22px] px-5 py-3.5 shrink-0">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <h2 className="text-lg font-semibold tracking-tight text-[var(--text-primary)] truncate">{title}</h2>
            <button type="button" onClick={goToday} className="px-3 py-1 rounded-full text-[13px] font-medium text-[#0A84FF] bg-[#0A84FF]/10 cursor-pointer">
              Today
            </button>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex items-center apple-segmented-pill p-0.5 rounded-lg text-xs font-medium">
              {(['week', 'month'] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => changeCalView(v)}
                  className={`px-3 py-1 rounded-[6px] cursor-pointer transition ${
                    calView === v ? 'bg-white dark:bg-[#3A3A3C] text-[#0A84FF]' : 'text-[var(--text-secondary)]'
                  }`}
                >
                  {v === 'week' ? 'Week' : 'Month'}
                </button>
              ))}
            </div>
            <button type="button" onClick={() => go(-1)} aria-label="Previous" className="p-1.5 rounded-full text-[var(--text-secondary)] hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer">
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button type="button" onClick={() => go(1)} aria-label="Next" className="p-1.5 rounded-full text-[var(--text-secondary)] hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer">
              <ChevronRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => openTaskModal(null, selectedCategory !== 'all' ? selectedCategory : undefined, undefined, undefined, selectedDateStr)}
              aria-label="New item"
              title="New item"
              className="w-8 h-8 rounded-full bg-[#0A84FF] text-white flex items-center justify-center cursor-pointer"
            >
              <Plus className="w-4 h-4 stroke-[2.5]" />
            </button>
          </div>
        </div>

        {calView === 'week' && (
          <div className="grid grid-cols-7 gap-2 mt-3">
            {weekDays.map((d) => {
              const mins = minsFor(d.str);
              const dots = dotsFor(d.str);
              const isSel = d.str === selectedDateStr;
              const isToday = d.str === todayStr;
              return (
                <button
                  key={d.str}
                  type="button"
                  onClick={() => selectDay(d.str)}
                  {...dateDropProps(d.str)}
                  className={`rounded-2xl py-2.5 px-2 text-center cursor-pointer transition ${
                    isSel ? 'bg-[#0A84FF] text-white' : dropTarget === d.str ? 'bg-[#0A84FF]/15' : 'hover:bg-black/[0.04] dark:hover:bg-white/[0.06]'
                  }`}
                >
                  <div className={`text-[12px] ${isSel ? 'text-white/80' : 'text-[var(--text-secondary)]'}`}>{d.label}</div>
                  <div className={`text-xl font-bold leading-tight ${!isSel && isToday ? 'text-[#0A84FF]' : ''}`}>{d.num}</div>
                  <div className={`mt-1.5 mx-auto h-1 w-10 rounded-full overflow-hidden ${isSel ? 'bg-white/30' : 'bg-black/[0.07] dark:bg-white/10'}`}>
                    <div className={`h-full rounded-full ${isSel ? 'bg-white' : 'bg-[#0A84FF]'}`} style={{ width: `${Math.min(100, (mins / DAY_GOAL_MIN) * 100)}%` }} />
                  </div>
                  <div className={`text-[11px] mt-1 h-4 tabular-nums ${isSel ? 'text-white/85' : 'text-[var(--text-tertiary)]'}`}>{mins > 0 ? shortMin(mins) : ''}</div>
                  <div className="mt-1 flex flex-wrap justify-center gap-1 min-h-[10px]">
                    {renderDots(dots, 8, isSel)}
                    {renderCalDots(d.str, isSel)}
                  </div>
                  <div className="mt-1 flex flex-wrap justify-center gap-1 min-h-[16px]">{renderMarkers(d.str, isSel)}</div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="flex-1 min-h-0 flex gap-3">
        {/* Main: day timeline (week) or month grid */}
        <div className="flex-1 min-w-0 apple-panel rounded-[22px] flex flex-col overflow-hidden" {...(calView === 'week' ? dateDropProps(selectedDateStr) : {})}>
          {calView === 'week' ? (
            <>
              <div className="px-5 pt-4 pb-3 flex items-end justify-between gap-3 shrink-0">
                <div>
                  {selectedDateStr !== todayStr && <div className="text-base font-semibold text-[var(--text-primary)]">{selectedLabel}</div>}
                  <div className="text-xs text-[var(--text-secondary)] mt-0.5">
                    {dayStats.done > 0 && <span>{fmtMin(dayStats.done)} done</span>}
                    {dayStats.done > 0 && dayStats.planned > 0 && ' · '}
                    {dayStats.planned > 0 && <span>{fmtMin(dayStats.planned)} planned</span>}
                    
                  </div>
                </div>
                <div className="flex items-center gap-2 w-40">
                  <div className="flex-1 h-1.5 rounded-full bg-black/[0.07] dark:bg-white/10 overflow-hidden">
                    <div className="h-full rounded-full bg-[#0A84FF] transition-all" style={{ width: `${Math.min(100, (dayStats.done / DAY_GOAL_MIN) * 100)}%` }} />
                  </div>
                  <span className="text-[11px] text-[var(--text-tertiary)] w-8 text-right">{Math.round(Math.min(100, (dayStats.done / DAY_GOAL_MIN) * 100))}%</span>
                </div>
              </div>

              {(noTimeTasks.length > 0 || calOn(selectedDateStr).some((e) => e.allDay)) && (
                <div className="px-5 pb-2 flex flex-wrap gap-1.5 shrink-0">
                  {calOn(selectedDateStr)
                    .filter((e) => e.allDay)
                    .map((e) => {
                      const pid = projOf(e);
                      const pc = pid ? catById.get(pid) : undefined;
                      return (
                        <span key={'c' + e.id + e.start} title={pc ? `${pc.name} · ${e.calendar}` : e.calendar} className="relative px-2.5 py-1 rounded-full text-[12px] text-[var(--text-secondary)]" style={{ backgroundColor: (pc?.color || e.color) + '1F' }}>
                          {cleanEventTitle(e.title, categories)}
                          {pc && <b className="ml-1.5 text-[11px]" style={{ color: pc.color }}>{pc.name}</b>}
                          {projectPick(e.id, pid)}
                        </span>
                      );
                    })}
                  {noTimeTasks.map((t) => (
                    <span
                      key={t.id}
                      className={`px-2.5 py-1 rounded-full text-[12px] ${t.completed ? 'line-through opacity-60' : ''}`}
                      style={{ backgroundColor: colorOf(t) + '22', color: 'var(--text-primary)' }}
                    >
                      {t.title}
                    </span>
                  ))}
                </div>
              )}

              <div className="flex-1 overflow-y-auto px-5 pt-3 pb-5">
                <div className="relative" style={{ height: gridH }}>
                  {Array.from({ length: endHour - startHour + 1 }, (_, i) => (
                    <div key={i} className="absolute left-0 right-0 flex items-start" style={{ top: i * HOUR_H }}>
                      <span className="w-12 -mt-[7px] text-[11px] text-[var(--text-tertiary)]">{hhmm((startHour + i) * 60)}</span>
                      <div className="flex-1 border-t border-black/[0.06] dark:border-white/[0.08]" />
                    </div>
                  ))}

                  {selectedDateStr === todayStr && nowMin >= startHour * 60 && nowMin <= endHour * 60 && (
                    <div className="absolute left-10 right-0 z-10 flex items-center" style={{ top: ((nowMin - startHour * 60) / 60) * HOUR_H }}>
                      <span className="w-2 h-2 rounded-full bg-[#0A84FF] -ml-1" />
                      <div className="flex-1 border-t border-[#0A84FF]" />
                    </div>
                  )}

                  {calMsg && <div className="absolute top-0 right-0 z-30 text-[12px] text-red-500 bg-white/95 dark:bg-[#1C1C1E]/95 px-2 py-1 rounded-md">{calMsg}</div>}
                  <div className="absolute top-0 bottom-0 left-14 right-0">
                    {dayBlocks.map((b) => {
                      const top = ((shownStart(b) - startHour * 60) / 60) * HOUR_H;
                      const dragging = timeDrag?.key === b.key;
                      const dp = blockDragProps(b);
                      const h = Math.max(24, (shownDur(b) / 60) * HOUR_H - 2);
                      const logged = b.kind === 'logged';
                      if (b.kind === 'calendar')
                        return (
                          <div
                            key={b.key}
                            title={b.sub}
                            {...dp}
                            className={`group absolute rounded-xl px-2.5 py-1.5 overflow-hidden select-none ${dragging ? 'z-20 shadow-lg' : ''}`}
                            style={{ ...(dp.style || {}), top, height: h, left: `calc(${(b.col / b.cols) * 100}% + 2px)`, width: `calc(${100 / b.cols}% - 4px)`, backgroundColor: b.projId ? b.color + '22' : 'rgba(120,120,128,0.10)', borderLeft: `3px solid ${b.color}` }}
                          >
                            <div className="text-[12.5px] font-medium leading-tight text-[var(--text-secondary)]">
                              {b.title}
                              {b.projId && <b className="ml-2 text-[11px]" style={{ color: b.color }}>{catById.get(b.projId)?.name}</b>}
                            </div>
                            {(h > 38 || dragging) && <div className="text-[11px] mt-0.5 text-[var(--text-tertiary)]">{`${hhmm(shownStart(b))}–${hhmm(shownStart(b) + shownDur(b))}`}</div>}
                            {edges(b)}
                            {b.eventId && (
                              <span className="absolute right-1.5 top-1 hidden group-hover:flex w-6 h-6 items-center justify-center rounded-md bg-white/90 dark:bg-[#2C2C2E]/90 text-[var(--text-secondary)]" title="Link to a project">
                                <Folder className="w-3 h-3" />
                                {projectPick(b.eventId, b.projId)}
                              </span>
                            )}
                          </div>
                        );
                      return (
                        <div
                          key={b.key}
                          {...dp}
                          className={`group absolute rounded-xl px-2.5 py-1.5 overflow-hidden select-none ${b.done ? 'opacity-55' : ''} ${dragging ? 'z-20 shadow-lg' : ''}`}
                          style={{
                            ...(dp.style || {}),
                            top,
                            height: h,
                            left: `calc(${(b.col / b.cols) * 100}% + 2px)`,
                            width: `calc(${100 / b.cols}% - 4px)`,
                            backgroundColor: logged ? b.color : b.color + '2B',
                            borderLeft: logged ? undefined : `3px solid ${b.color}`,
                          }}
                        >
                          <div className={`text-[12.5px] font-medium leading-tight ${b.done ? 'line-through' : ''} ${logged ? 'text-white' : 'text-[var(--text-primary)]'}`}>
                            {b.title}
                          </div>
                          {h > 38 && (
                            <div className={`text-[11px] mt-0.5 ${logged ? 'text-white/85' : 'text-[var(--text-secondary)]'}`}>
                              {(b.task?.dueTime || (dragging && timeDrag?.mode !== 'bottom')) && !logged ? `${hhmm(shownStart(b))}–${hhmm(shownStart(b) + shownDur(b))} · ` : ''}
                              {fmtMin(shownDur(b))}
                              {logged ? ' logged' : ''}
                            </div>
                          )}
                          <div className="absolute right-1.5 top-1 hidden group-hover:flex items-center gap-0.5 px-1 rounded-md bg-white/90 dark:bg-[#2C2C2E]/90">
                            {b.task && !logged && (
                              <IconBtn label="Complete" onClick={() => toggleTaskCompletion(b.task!.id)}>
                                <Check className="w-3 h-3" />
                              </IconBtn>
                            )}
                            {b.task && !logged && (
                              <IconBtn label="Edit" onClick={() => openTaskModal(b.task!)}>
                                <Edit2 className="w-3 h-3" />
                              </IconBtn>
                            )}
                            {logged && b.logId && (
                              <IconBtn label="Remove logged time" danger onClick={() => removeEffortLog(b.logId!)}>
                                <Trash2 className="w-3 h-3" />
                              </IconBtn>
                            )}
                          </div>
                          {edges(b)}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </>
          ) : (
            <div className="flex-1 min-w-0 overflow-y-auto overflow-x-hidden p-4">
              <div className="grid grid-cols-[repeat(7,minmax(0,1fr))] gap-1.5 mb-1">
                {WEEKDAYS.map((d) => (
                  <div key={d} className="text-center text-[12px] text-[var(--text-secondary)] pb-1">
                    {d}
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-[repeat(7,minmax(0,1fr))] gap-y-1">
                {monthCells.map((c) => {
                  const dots = dotsFor(c.str);
                  const isSel = c.str === selectedDateStr;
                  const isToday = c.str === todayStr;
                  return (
                    <button
                      key={c.str}
                      type="button"
                      onClick={() => selectDay(c.str)}
                      {...dateDropProps(c.str)}
                      title={minsFor(c.str) > 0 ? shortMin(minsFor(c.str)) : undefined}
                      className={`group flex flex-col items-center gap-1.5 pt-1.5 pb-3 min-h-[76px] min-w-0 cursor-pointer ${c.inMonth ? '' : 'opacity-35'}`}
                    >
                      <span
                        className={`w-8 h-8 flex items-center justify-center rounded-full text-[15px] tabular-nums transition ${
                          isToday
                            ? 'bg-[#0A84FF] text-white font-semibold'
                            : isSel || dropTarget === c.str
                            ? 'bg-black/[0.07] dark:bg-white/[0.12] text-[var(--text-primary)] font-semibold'
                            : 'text-[var(--text-primary)] group-hover:bg-black/[0.04] dark:group-hover:bg-white/[0.06]'
                        }`}
                      >
                        {c.num}
                      </span>
                      <span className="flex flex-wrap justify-center gap-[3px] max-w-[48px] min-h-[6px]">
                        {renderDots(dots, 8)}
                        {renderCalDots(c.str)}
                      </span>
                      <span className="flex flex-wrap justify-center gap-1.5">{renderMarkers(c.str)}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Side window: Assigned (top) and Backlog (bottom), both collapsible */}
        <div className="w-[340px] shrink-0 apple-panel rounded-[22px] flex flex-col overflow-hidden">
          <div className="flex-1 overflow-y-auto">
            <SectionHead
              icon={<CalendarDays className="w-4 h-4" />}
              title={selectedDateStr === todayStr ? 'Today' : parseLocal(selectedDateStr).toLocaleDateString('default', { weekday: 'short', day: 'numeric', month: 'short' })}
              count={assigned.length}
              open={openAssigned}
              toggle={() => setOpenAssigned(!openAssigned)}
              extra={<SortControl field={sort.field} dir={sort.dir} onField={sort.setField} onDir={sort.setDir} />}
            />
            {openAssigned && (
              <div {...dateDropProps(selectedDateStr)} className={dropTarget === selectedDateStr ? 'bg-[#0A84FF]/8' : ''}>
                {assigned.length === 0 ? (
                  <p className="px-4 pb-4 text-xs text-[var(--text-tertiary)]">Nothing assigned.</p>
                ) : (
                  assigned.map((t) => renderRow(t))
                )}
              </div>
            )}

            <div className="h-px bg-black/[0.06] dark:bg-white/10 mx-4" />

            <SectionHead icon={<InboxIcon className="w-4 h-4" />} title="Backlog" count={backlog.length} open={openBacklog} toggle={() => setOpenBacklog(!openBacklog)} />
            {openBacklog && (
              <div onDragOver={(e) => { e.preventDefault(); setDropTarget('backlog'); }} onDragLeave={() => setDropTarget((c) => (c === 'backlog' ? null : c))} onDrop={dropOnBacklog} className={`pb-3 ${dropTarget === 'backlog' ? 'bg-[#0A84FF]/8' : ''}`}>
                {backlogByCat.length === 0 && <p className="px-4 pb-2 text-xs text-[var(--text-tertiary)]">No unscheduled items.</p>}
                {backlogByCat.map(({ cat, items }) => {
                  const collapsed = collapsedCats[cat.id];
                  return (
                    <div key={cat.id}>
                      <button
                        type="button"
                        onClick={() => setCollapsedCats((p) => ({ ...p, [cat.id]: !p[cat.id] }))}
                        className="w-full flex items-center gap-2 px-4 py-1.5 cursor-pointer text-left"
                      >
                        <ChevronRight className={`w-3.5 h-3.5 text-[var(--text-secondary)] transition-transform ${collapsed ? '' : 'rotate-90'}`} />
                        <span style={{ color: cat.color }} className="shrink-0"><CategoryIcon name={cat.icon || cat.type || 'Folder'} size={14} className="w-4 h-4" /></span>
                        <span className="text-[13px] font-medium" style={{ color: cat.color }}>
                          {cat.name}
                        </span>
                        <span className="text-xs text-[var(--text-tertiary)]">{items.length}</span>
                      </button>
                      {!collapsed && items.map((t) => renderRow(t))}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {selectedTaskIds.size > 0 && (
            <div className="shrink-0 border-t border-black/[0.06] dark:border-white/10 px-3 py-2.5 flex items-center gap-2">
              <span className="text-xs font-medium text-[var(--text-primary)]">{selectedTaskIds.size}</span>
              <input
                type="date"
                value={bulkDate}
                onChange={(e) => setBulkDate(e.target.value)}
                className="flex-1 min-w-0 text-xs rounded-lg px-2 py-1 bg-black/[0.05] dark:bg-white/10 text-[var(--text-primary)] outline-none"
              />
              <button
                type="button"
                disabled={!bulkDate}
                onClick={async () => {
                  await bulkSetDate(Array.from(selectedTaskIds), bulkDate);
                  setSelectedTaskIds(new Set());
                  setBulkDate('');
                }}
                aria-label="Move to date"
                title="Move to date"
                className="p-1.5 rounded-full bg-[#0A84FF] text-white disabled:opacity-40 cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={async () => {
                  await bulkClearDateTime(Array.from(selectedTaskIds));
                  setSelectedTaskIds(new Set());
                }}
                aria-label="Move to backlog"
                title="Move to backlog"
                className="p-1.5 rounded-full text-[var(--text-secondary)] hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
              >
                <InboxIcon className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={async () => {
                  await bulkDeleteTasks(Array.from(selectedTaskIds));
                  setSelectedTaskIds(new Set());
                }}
                aria-label="Delete selected"
                title="Delete selected"
                className="p-1.5 rounded-full text-[var(--text-secondary)] hover:text-red-500 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
              <button type="button" onClick={() => setSelectedTaskIds(new Set())} aria-label="Clear selection" className="p-1.5 rounded-full text-[var(--text-secondary)] cursor-pointer">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
