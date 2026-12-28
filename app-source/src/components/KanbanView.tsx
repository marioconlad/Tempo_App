import React, { useState, useMemo, useEffect } from 'react';
import { QuickInputBar } from './QuickInputBar';
import { completionDate } from '../lib/timeUse';
import { isMissed } from '../lib/missed';
import { selectClick, setSelectAnchor } from '../lib/selection';
import {
  Plus,
  ArrowRight,
  ArrowLeft,
  Flame,
  Calendar,
  CheckCircle2,
  CircleDot,
  Clock,
  Edit2,
  Trash2,
  GripVertical,
  Move,
  ExternalLink,
  Brain,
  ChevronRight,
  ChevronDown,
} from '../lib/icons';
import { useApp, isMenCategory } from '../context/AppContext';
import { Task, TaskStatus } from '../types';
import { CategoryIcon } from './CategoryIcon';
import { sounds } from '../lib/audio';
import { isTaskScheduledForDate, formatLocalDateStr } from '../lib/habitSchedule';
import { openExternalUrl } from '../lib/openLink';
import { SortControl } from './SortControl';
import { dueLabel, isEventTask } from '../lib/display';
import { sortTasksBy, useTaskSort, isTextEntry } from '../lib/taskSort';

export const KanbanView: React.FC = () => {
  const {
    tasks,
    categories,
    selectedCategory,
    updateTask,
    reorderTasks,
    openTaskModal,
    deleteTask,
    toggleTaskCompletion,
    bulkUpdateTasks,
    bulkDeleteTasks,
  } = useApp();

  const sort = useTaskSort('board');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // Tab State: "Today" vs "All Tasks" (all other tasks not scheduled for today)
  // The board shows today's items in status columns; everything else sits in the Backlog column
  const boardTab = 'today' as const;
  const [backlogCollapsed, setBacklogCollapsed] = useState<Record<string, boolean>>({});
  const [backlogOver, setBacklogOver] = useState(false);

  // Drag and Drop States
  const [draggedTaskId, setDraggedTaskId] = useState<string | null>(null);
  const [dragOverColId, setDragOverColId] = useState<TaskStatus | null>(null);
  const [dragOverTaskId, setDragOverTaskId] = useState<string | null>(null);
  const [dropPosition, setDropPosition] = useState<'before' | 'after' | null>(null);

  const todayStr = useMemo(() => formatLocalDateStr(new Date()), []);

  const filteredTasks = useMemo(() => {
    return tasks.filter((t) => {
      if (isMenCategory(t.categoryId)) return false;
      if (selectedCategory === 'all') return true;
      return t.categoryId === selectedCategory;
    });
  }, [tasks, selectedCategory]);

  const todayTasks = useMemo(() => {
    return filteredTasks.filter((t) => t.dueDate === todayStr);
  }, [filteredTasks, todayStr]);

  const otherTasks = useMemo(() => {
    return filteredTasks.filter((t) => t.dueDate !== todayStr);
  }, [filteredTasks, todayStr]);

  const activeBoardTasks = todayTasks;

  // Done on other days: shown under Completed as "Earlier", newest first
  const earlierDone = useMemo(
    () =>
      otherTasks
        .filter((t) => t.completed && t.itemType !== 'habit')
        .sort((a, b) => (completionDate(b) || b.updatedAt || '').localeCompare(completionDate(a) || a.updatedAt || '')),
    [otherTasks]
  );
  const [showEarlier, setShowEarlier] = useState(true);
  const [earlierLimit, setEarlierLimit] = useState(40);

  const backlogGroups = useMemo(() => {
    const sorted = sortTasksBy(otherTasks.filter((t) => !t.completed), sort.field, sort.dir);
    // Missed items ("!") first in each project
    const open = [...sorted.filter(isMissed), ...sorted.filter((t) => !isMissed(t))];
    return categories
      .filter((c) => !isMenCategory(c.id))
      .map((c) => ({ cat: c, items: open.filter((t) => t.categoryId === c.id) }))
      .filter((g) => g.items.length > 0);
  }, [otherTasks, categories, sort.field, sort.dir]);
  const backlogCount = backlogGroups.reduce((n, g) => n + g.items.length, 0);

  const columns: {
    id: TaskStatus;
    title: string;
    subtitle: string;
    icon: React.ReactNode;
    badgeColor: string;
    glowBorder: string;
  }[] = [
    {
      id: 'todo',
      title: 'To Do',
      subtitle: 'Upcoming & Backlog',
      icon: <Clock className="w-4 h-4 text-zinc-400" />,
      badgeColor: 'bg-zinc-200/80 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300',
      glowBorder: 'border-zinc-300 dark:border-zinc-700',
    },
    {
      id: 'in_progress',
      title: 'In Progress',
      subtitle: 'Active Habits & Goals',
      icon: <CircleDot className="w-4 h-4 text-amber-500 animate-pulse" />,
      badgeColor: 'bg-amber-100 dark:bg-amber-900/50 text-amber-800 dark:text-amber-300',
      glowBorder: 'border-amber-400 dark:border-amber-600',
    },
    {
      id: 'completed',
      title: 'Completed',
      subtitle: 'Achieved & Checked Off',
      icon: <CheckCircle2 className="w-4 h-4 text-emerald-500" />,
      badgeColor: 'bg-emerald-100 dark:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300',
      glowBorder: 'border-emerald-400 dark:border-emerald-600',
    },
  ];

  // Helper to sort tasks within a column by order for the active tab
  // Daily order (1, 2, 3 …): ranked open items of today, in rank order
  const rankedOpen = useMemo(
    () =>
      activeBoardTasks
        .filter((t) => !t.completed && t.dayRankDate === todayStr && t.dayRank != null)
        .sort((a, b) => (a.dayRank as number) - (b.dayRank as number)),
    [activeBoardTasks, todayStr]
  );
  const rankOf = (t: Task) => rankedOpen.findIndex((x) => x.id === t.id) + 1; // 0 = unranked
  const toggleRank = (t: Task) => {
    if (rankOf(t) > 0) {
      updateTask(t.id, { dayRank: 0, dayRankDate: '' });
    } else {
      const next = rankedOpen.length ? Math.max(...rankedOpen.map((x) => x.dayRank as number)) + 1 : 1;
      updateTask(t.id, { dayRank: next, dayRankDate: todayStr });
    }
  };

  const getSortedColTasks = (colId: TaskStatus) => {
    const base = sortTasksBy(
      activeBoardTasks.filter((t) => t.status === colId),
      sort.field,
      sort.dir
    );
    if (colId === 'completed') return base;
    const ranked = base.filter((t) => rankOf(t) > 0).sort((a, b) => rankOf(a) - rankOf(b));
    return [...ranked, ...base.filter((t) => rankOf(t) === 0)];
  };

  // Cmd/Ctrl+A selects every card on the current tab, Esc clears
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTextEntry(document.activeElement)) return;
      if (e.key === 'Escape') {
        setSelectedIds(new Set());
      } else if ((e.metaKey || e.ctrlKey) && (e.key === 'a' || e.key === 'A')) {
        e.preventDefault();
        setSelectedIds(new Set(activeBoardTasks.map((t) => t.id)));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeBoardTasks]);

  // Drop selections that are no longer on this tab
  useEffect(() => {
    setSelectedIds(new Set());
  }, [boardTab, selectedCategory]);

  const toggleSelected = (id: string) =>
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });

  const getCategory = (catId: string) => categories.find((c) => c.id === catId);

  // 1. Drag Start
  const handleDragStart = (e: React.DragEvent, task: Task) => {
    setDraggedTaskId(task.id);
    e.dataTransfer.setData('text/plain', task.id);
    e.dataTransfer.effectAllowed = 'move';
  };

  // 2. Drag End Cleanup
  const handleDragEnd = () => {
    setDraggedTaskId(null);
    setDragOverColId(null);
    setDragOverTaskId(null);
    setDropPosition(null);
  };

  // 3. Card Hover (Up/Down inside column or cross-column card hover)
  const handleCardDragOver = (e: React.DragEvent, targetTask: Task, targetColId: TaskStatus) => {
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'move';

    setDragOverColId(targetColId);

    if (draggedTaskId === targetTask.id) {
      setDragOverTaskId(null);
      setDropPosition(null);
      return;
    }

    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const middleY = rect.top + rect.height / 2;
    const pos = e.clientY < middleY ? 'before' : 'after';

    setDragOverTaskId(targetTask.id);
    setDropPosition(pos);
  };

  // 4. Column Hover
  const handleColumnDragOver = (e: React.DragEvent, colId: TaskStatus) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dragOverColId !== colId) {
      setDragOverColId(colId);
    }
  };

  const handleColumnDragLeave = (e: React.DragEvent, colId: TaskStatus) => {
    // Only clear if leaving the column boundary completely
    const related = e.relatedTarget as Node | null;
    if (!related || !(e.currentTarget as Node).contains(related)) {
      if (dragOverColId === colId) {
        setDragOverColId(null);
      }
    }
  };

  // 5. Drop Directly On a Card (Up / Down Reordering)
  const handleDropOnCard = (e: React.DragEvent, targetTask: Task, targetColId: TaskStatus) => {
    e.preventDefault();
    e.stopPropagation();

    const sourceTaskId = draggedTaskId || e.dataTransfer.getData('text/plain');
    if (!sourceTaskId) return;

    const sourceTask = tasks.find((t) => t.id === sourceTaskId);
    if (!sourceTask) return;
    if (sourceTask.dueDate !== todayStr) updateTask(sourceTask.id, { dueDate: todayStr });

    const currentSortedColTasks = getSortedColTasks(targetColId).filter((t) => t.id !== sourceTaskId);
    const targetIdx = currentSortedColTasks.findIndex((t) => t.id === targetTask.id);
    const insertIdx = dropPosition === 'after' ? targetIdx + 1 : Math.max(0, targetIdx);

    const isCompleted = targetColId === 'completed';
    const nowStr = new Date().toISOString().split('T')[0];

    const updatedSourceTask: Task = {
      ...sourceTask,
      status: targetColId,
      completed: isCompleted,
      completedAt: isCompleted ? (sourceTask.completedAt || nowStr) : undefined,
    };

    const newColTasks = [...currentSortedColTasks];
    newColTasks.splice(insertIdx, 0, updatedSourceTask);

    const updates = newColTasks.map((t, idx) => ({
      id: t.id,
      status: targetColId,
      order: idx * 10,
      completed: targetColId === 'completed',
    }));

    if (targetColId === 'completed' && !sourceTask.completed) {
      sounds.playCheck();
    }

    reorderTasks(updates);
    handleDragEnd();
  };

  // 6. Drop On Column Background (or empty column)
  const handleDropOnColumn = (e: React.DragEvent, targetColId: TaskStatus) => {
    e.preventDefault();
    const sourceTaskId = draggedTaskId || e.dataTransfer.getData('text/plain');
    if (!sourceTaskId) return;

    const sourceTask = tasks.find((t) => t.id === sourceTaskId);
    if (!sourceTask) return;
    if (sourceTask.dueDate !== todayStr) updateTask(sourceTask.id, { dueDate: todayStr });

    const currentSortedColTasks = getSortedColTasks(targetColId).filter((t) => t.id !== sourceTaskId);
    const isCompleted = targetColId === 'completed';
    const nowStr = new Date().toISOString().split('T')[0];

    const updatedSourceTask: Task = {
      ...sourceTask,
      status: targetColId,
      completed: isCompleted,
      completedAt: isCompleted ? (sourceTask.completedAt || nowStr) : undefined,
    };

    const newColTasks = [...currentSortedColTasks, updatedSourceTask];
    const updates = newColTasks.map((t, idx) => ({
      id: t.id,
      status: targetColId,
      order: idx * 10,
      completed: targetColId === 'completed',
    }));

    if (targetColId === 'completed' && !sourceTask.completed) {
      sounds.playCheck();
    }

    reorderTasks(updates);
    handleDragEnd();
  };

  // Arrow button move fallback
  const moveTask = (task: Task, direction: 'prev' | 'next') => {
    let nextStatus: TaskStatus = task.status;
    if (direction === 'next') {
      if (task.status === 'todo') nextStatus = 'in_progress';
      else if (task.status === 'in_progress') nextStatus = 'completed';
    } else {
      if (task.status === 'completed') nextStatus = 'in_progress';
      else if (task.status === 'in_progress') nextStatus = 'todo';
    }

    if (nextStatus === 'completed' && !task.completed) {
      toggleTaskCompletion(task.id);
    } else if (nextStatus !== 'completed' && task.completed) {
      toggleTaskCompletion(task.id);
    } else {
      updateTask(task.id, { status: nextStatus });
    }
  };

  return (
    <div className="h-full flex flex-col min-h-0 space-y-3 overflow-hidden select-none">
      <div className="shrink-0 flex items-start gap-4 pt-1">
        <div className="flex-1 min-w-0 select-text">
          <QuickInputBar />
        </div>
        <SortControl field={sort.field} dir={sort.dir} onField={sort.setField} onDir={sort.setDir} />
      </div>

      {/* Kanban Board Grid - Fixed flex container */}
      <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-4 gap-3 overflow-hidden">
        {columns.map((col) => {
          const colTasks = getSortedColTasks(col.id);
          const isOverThisCol = dragOverColId === col.id;

          return (
            <div
              key={col.id}
              onDragOver={(e) => handleColumnDragOver(e, col.id)}
              onDragLeave={(e) => handleColumnDragLeave(e, col.id)}
              onDrop={(e) => handleDropOnColumn(e, col.id)}
              className={`flex flex-col rounded-[18px] px-2 pt-1 pb-2 h-full min-h-0 overflow-hidden transition-colors duration-200 ${
                isOverThisCol ? 'bg-[#0A84FF]/8' : ''
              }`}
            >
              {/* Column Header: 13px medium, icon, light grey count, plain + Add - Fixed */}
              <div className="flex items-center justify-between pb-2.5 shrink-0">
                <div className="flex items-center gap-2">
                  <h3 className="font-semibold text-[var(--text-primary)] text-[15px] flex items-center gap-1.5">
                    {col.title}
                    <span className="text-[13px] text-[var(--text-tertiary)] font-normal">{colTasks.length}</span>
                  </h3>
                </div>

                <button
                  onClick={() =>
                    openTaskModal(
                      null,
                      selectedCategory !== 'all' ? selectedCategory : undefined,
                      undefined,
                      col.id
                    )
                  }
                  title={`Add to ${col.title}`}
                  aria-label="Add"
                  className="p-1 rounded-full text-[#0A84FF] hover:bg-[#0A84FF]/10 transition cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>

              {/* Cards List / Drop Target - Only this list scrolls vertically */}
              <div className="flex-1 min-h-0 overflow-y-auto pr-0.5">
                {colTasks.length === 0 ? (
                  <div className={`h-40 rounded-[10px] transition ${isOverThisCol ? 'bg-black/[0.04] dark:bg-white/[0.06]' : ''}`} />
                ) : (
                  <div className="space-y-2.5">
                    {colTasks.map((task) => {
                      const cat = getCategory(task.categoryId);
                      const isBeingDragged = draggedTaskId === task.id;
                      const isDropTargetBefore = dragOverTaskId === task.id && dropPosition === 'before';
                      const isDropTargetAfter = dragOverTaskId === task.id && dropPosition === 'after';

                      return (
                        <div key={task.id} className="relative">
                          {/* Insertion Slot Before Indicator */}
                          {isDropTargetBefore && (
                            <div className="h-0.5 bg-[#0A84FF] w-full" />
                          )}

                          {/* Flat Single-Line Row (32-36px height) */}
                          <div
                            draggable={true}
                            onDragStart={(e) => handleDragStart(e, task)}
                            onDragEnd={handleDragEnd}
                            onDragOver={(e) => handleCardDragOver(e, task, col.id)}
                            onDrop={(e) => handleDropOnCard(e, task, col.id)}
                            data-task-id={task.id}
                            onClickCapture={(e) => {
                              if (e.metaKey || e.ctrlKey || e.shiftKey) {
                                e.preventDefault();
                                e.stopPropagation();
                                const ev = { shiftKey: e.shiftKey, currentTarget: e.currentTarget };
                                setSelectedIds((prev) => selectClick(ev, task.id, prev));
                              } else setSelectAnchor(task.id);
                            }}
                            style={selectedIds.has(task.id) ? { backgroundColor: 'rgba(120,120,128,0.16)' } : undefined}
                            className={`relative apple-panel rounded-[14px] group min-h-[52px] py-2.5 px-3 flex items-center justify-between gap-2 cursor-grab active:cursor-grabbing select-none transition-all ${
                              isBeingDragged ? 'opacity-30 bg-black/5 dark:bg-white/5' : ''
                            }`}
                          >
                            {/* Left: Drag Handle + Round Checkbox 18px + Category Dot + Title */}
                            <div className="flex items-center gap-2 min-w-0 flex-1">
                              {/* Apple Round Checkbox 18px */}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleTaskCompletion(task.id);
                                }}
                                title={task.completed ? 'Mark incomplete' : 'Mark complete'}
                                className={`apple-checkbox ${task.completed ? 'checked' : ''}`}
                              >
                                {task.completed && <CheckCircle2 className="w-3 h-3 stroke-[3]" />}
                              </button>

                              {/* Daily order: click to give the next number, click again to clear */}
                              {col.id !== 'completed' && (
                                <button
                                  type="button"
                                  onClick={(e) => { e.stopPropagation(); toggleRank(task); }}
                                  title={rankOf(task) > 0 ? 'Remove from today\'s order' : 'Add to today\'s order'}
                                  className={`shrink-0 w-[18px] h-[18px] rounded-full text-[11px] font-semibold leading-none flex items-center justify-center transition ${
                                    rankOf(task) > 0
                                      ? 'bg-[#0A84FF] text-white'
                                      : 'opacity-0 group-hover:opacity-100 border border-dashed border-[rgba(60,60,67,0.35)] text-[var(--text-tertiary)]'
                                  }`}
                                >
                                  {rankOf(task) > 0 ? rankOf(task) : ''}
                                </button>
                              )}

                              {/* Counts for Wellbeing Indicator */}
                              {task.wellbeing && (
                                <span title="Counts for Mind" className="text-pink-500 shrink-0">
                                  <Brain className="w-3.5 h-3.5 stroke-[2.2]" />
                                </span>
                              )}

                              {/* Title with the date underneath, so the title always has room */}
                              <div className="flex-1 min-w-0 flex flex-col justify-center ">
                                <span
                                  onClick={() => openTaskModal(task)}
                                  title={task.title}
                                  className={`text-[14px] leading-snug font-normal break-words cursor-pointer ${
                                    task.completed
                                      ? 'line-through text-[var(--text-secondary)]'
                                      : 'text-[var(--text-primary)]'
                                  }`}
                                >
                                  {task.title}
                                </span>
                                {(task.dueDate || cat) && (
                                  <span className="flex items-center gap-2 mt-1 text-[12px] leading-tight">
                                    {task.dueDate && <span className="text-[#0A84FF]">{dueLabel(task.dueDate, todayStr)}</span>}
                                    {isEventTask(task) && <Clock className="w-3 h-3 text-[#0A84FF]" aria-label="Event" />}
                                    {cat && (
                                      <span className="px-1.5 py-[1px] rounded-md text-[10.5px] font-medium" style={{ backgroundColor: cat.color + '2E', color: 'var(--text-primary)' }}>
                                        {cat.name}
                                      </span>
                                    )}
                                  </span>
                                )}
                                {(task.itemType === 'habit' && (task.streakCount || 0) > 0) && (
                                  <span className="flex items-center gap-2 text-[11px] text-[var(--text-secondary)] leading-tight">
                                    {task.itemType === 'habit' && (task.streakCount || 0) > 0 && (
                                      <span className="inline-flex items-center gap-0.5 text-amber-600 dark:text-amber-400 font-medium">
                                        <Flame className="w-3 h-3 fill-amber-500" />
                                        <span>{task.streakCount}d</span>
                                      </span>
                                    )}
                                  </span>
                                )}
                              </div>
                            </div>

                            <div className="absolute right-1 top-1/2 -translate-y-1/2 hidden group-hover:flex items-center gap-0.5 pl-2 pr-1 rounded-lg bg-white dark:bg-[#2C2C2E] shadow-sm">
                            {/* External Link Button (if set) */}
                            {task.link && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openExternalUrl(task.link!);
                                }}
                                title={`Open link: ${task.link}`}
                                className="p-1 rounded-md text-[#0A84FF] hover:bg-[#0A84FF]/10 transition cursor-pointer shrink-0"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                              </button>
                            )}

                            {/* Action Buttons on Hover: Prev, Edit, Delete, Next */}
                            <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                              {col.id !== 'todo' && (
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    moveTask(task, 'prev');
                                  }}
                                  title="Move back"
                                  className="p-1 rounded text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition cursor-pointer"
                                >
                                  <ArrowLeft className="w-3.5 h-3.5 stroke-current" />
                                </button>
                              )}

                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openTaskModal(task);
                                }}
                                title="Edit item"
                                className="p-1 rounded text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition cursor-pointer"
                              >
                                <Edit2 className="w-3.5 h-3.5 stroke-current" />
                              </button>

                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  deleteTask(task.id);
                                }}
                                title="Delete"
                                className="p-1 rounded text-[var(--text-secondary)] hover:text-[#FF3B30] transition cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5 stroke-current" />
                              </button>

                              {col.id !== 'completed' && (
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    moveTask(task, 'next');
                                  }}
                                  title="Advance"
                                  className="p-1 rounded text-[#0A84FF] hover:text-[#0071E3] transition cursor-pointer"
                                >
                                  <ArrowRight className="w-3.5 h-3.5 stroke-current" />
                                </button>
                              )}
                            </div>
                            </div>
                          </div>

                          {/* Insertion Slot After Indicator */}
                          {isDropTargetAfter && (
                            <div className="h-0.5 bg-[#0A84FF] w-full" />
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {col.id === 'completed' && earlierDone.length > 0 && (
                  <div className="mt-4">
                    <button
                      type="button"
                      onClick={() => setShowEarlier((v) => !v)}
                      className="flex items-center gap-1.5 text-[13px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      {showEarlier ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                      Earlier <span className="font-normal text-[#AEAEB2]">{earlierDone.length}</span>
                    </button>
                    {showEarlier && (
                      <div className="mt-1">
                        {earlierDone.slice(0, earlierLimit).map((t) => {
                          const c = categories.find((x) => x.id === t.categoryId);
                          const when = completionDate(t) || (t.updatedAt || '').slice(0, 10);
                          return (
                            <div
                              key={t.id}
                              data-task-id={t.id}
                              onDoubleClick={() => openTaskModal(t)}
                              className="group flex items-center gap-2 py-1.5 border-b border-[rgba(55,53,47,0.06)] dark:border-white/[0.06] text-[13px]"
                            >
                              <button
                                type="button"
                                title="Mark incomplete"
                                onClick={() => toggleTaskCompletion(t.id)}
                                className="w-3.5 h-3.5 rounded-[4px] shrink-0 flex items-center justify-center cursor-pointer"
                                style={{ backgroundColor: c?.color || '#8E8E93' }}
                              >
                                <CheckCircle2 className="w-2.5 h-2.5 text-white stroke-[3]" />
                              </button>
                              <span className="flex-1 min-w-0 truncate text-[var(--text-secondary)]">{t.title}</span>
                              <span className="shrink-0 text-[11px] text-[#AEAEB2] tabular-nums">
                                {when ? new Date(when + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : ''}
                              </span>
                              <button
                                type="button"
                                title="Edit"
                                onClick={() => openTaskModal(t)}
                                className="opacity-0 group-hover:opacity-100 text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                              >
                                <Edit2 className="w-3 h-3" />
                              </button>
                            </div>
                          );
                        })}
                        {earlierDone.length > earlierLimit && (
                          <button type="button" onClick={() => setEarlierLimit((n) => n + 40)} className="mt-1.5 text-[12px] text-[#8E8E93] hover:text-[var(--text-primary)] cursor-pointer">
                            Show more
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Bottom Drop Zone when hovering over column below all cards */}
                {isOverThisCol && colTasks.length > 0 && !dragOverTaskId && (
                  <div className="p-2.5 rounded-xl border-2 border-dashed border-blue-400 bg-blue-50/40 dark:bg-blue-950/20 text-center text-xs font-semibold text-blue-600 dark:text-blue-400 animate-pulse">
                    Drop to bottom of {col.title}
                  </div>
                )}
              </div>
            </div>
          );
        })}

        {/* Backlog: every open item that is not scheduled for today */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setBacklogOver(true);
          }}
          onDragLeave={(e) => {
            if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node)) setBacklogOver(false);
          }}
          onDrop={(e) => {
            e.preventDefault();
            setBacklogOver(false);
            const id = draggedTaskId || e.dataTransfer.getData('text/plain');
            if (id) updateTask(id, { dueDate: undefined, dueTime: undefined, status: 'todo', completed: false });
            handleDragEnd();
          }}
          className={`flex flex-col rounded-[18px] px-2 pt-1 pb-2 h-full min-h-0 overflow-hidden transition-colors duration-200 ${backlogOver ? 'bg-[#0A84FF]/8' : ''}`}
        >
          <div className="flex items-center justify-between pb-2.5 shrink-0">
            <h3 className="font-semibold text-[var(--text-primary)] text-[15px] flex items-center gap-1.5">
              Backlog
              <span className="text-[13px] text-[var(--text-tertiary)] font-normal">{backlogCount}</span>
            </h3>
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto pr-0.5">
            {backlogGroups.length === 0 && <p className="text-xs text-[var(--text-tertiary)] px-1">Nothing waiting.</p>}
            {backlogGroups.map(({ cat, items }) => {
              const collapsed = backlogCollapsed[cat.id];
              return (
                <div key={cat.id} className="mb-2">
                  <button
                    type="button"
                    onClick={() => setBacklogCollapsed((p) => ({ ...p, [cat.id]: !p[cat.id] }))}
                    className="w-full flex items-center gap-2 px-1 py-1.5 cursor-pointer text-left"
                  >
                    <ChevronRight className={`w-3.5 h-3.5 text-[var(--text-secondary)] transition-transform ${collapsed ? '' : 'rotate-90'}`} />
                    <span style={{ color: cat.color }} className="shrink-0"><CategoryIcon name={cat.icon || cat.type || 'Folder'} size={14} className="w-4 h-4" /></span>
                    <span className="text-[13px] font-medium" style={{ color: cat.color }}>
                      {cat.name}
                    </span>
                    <span className="text-xs text-[var(--text-tertiary)]">{items.length}</span>
                  </button>
                  {!collapsed && (
                    <div className="space-y-2">
                      {items.map((task) => (
                        <div
                          key={task.id}
                          draggable
                          onDragStart={(e) => handleDragStart(e, task)}
                          onDragEnd={handleDragEnd}
                          data-task-id={task.id}
                          onClickCapture={(e) => {
                            if (e.metaKey || e.ctrlKey || e.shiftKey) {
                              e.preventDefault();
                              e.stopPropagation();
                              const ev = { shiftKey: e.shiftKey, currentTarget: e.currentTarget };
                              setSelectedIds((prev) => selectClick(ev, task.id, prev));
                            } else setSelectAnchor(task.id);
                          }}
                          style={selectedIds.has(task.id) ? { backgroundColor: 'rgba(120,120,128,0.16)' } : undefined}
                          className={`group relative apple-panel rounded-[14px] py-2.5 px-3 flex items-start gap-2.5 cursor-grab active:cursor-grabbing select-none ${draggedTaskId === task.id ? 'opacity-30' : ''}`}
                        >
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleTaskCompletion(task.id);
                            }}
                            title="Mark complete"
                            className="apple-checkbox mt-[1px]"
                          />
                          <div className="min-w-0 flex-1">
                            <span className="text-[13.5px] leading-snug text-[var(--text-primary)] break-words block">
                              {isMissed(task) && <span className="font-bold text-[#FF3B30] mr-1.5" title={`Planned for ${dueLabel(task.missedFrom, todayStr)}, not done`}>!</span>}
                              {task.title}
                            </span>
                            {(task.dueDate || isEventTask(task)) && (
                              <span className="flex items-center gap-2 mt-1 text-[12px] leading-tight">
                                {task.dueDate && <span className="text-[#0A84FF]">{dueLabel(task.dueDate, todayStr)}</span>}
                                {isEventTask(task) && <Clock className="w-3 h-3 text-[#0A84FF]" aria-label="Event" />}
                              </span>
                            )}
                          </div>
                          {task.wellbeing && <Brain className="w-3.5 h-3.5 text-pink-500 shrink-0 mt-0.5" aria-label="Counts for Mind" />}
                          <div className="absolute right-1.5 top-1.5 hidden group-hover:flex items-center gap-0.5 px-1 rounded-lg bg-white dark:bg-[#2C2C2E]">
                            <button type="button" aria-label="Edit" title="Edit" onClick={(e) => { e.stopPropagation(); openTaskModal(task); }} className="p-1 text-[var(--text-secondary)] hover:text-[#0A84FF] cursor-pointer">
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            <button type="button" aria-label="Delete" title="Delete" onClick={(e) => { e.stopPropagation(); deleteTask(task.id); }} className="p-1 text-[var(--text-secondary)] hover:text-red-500 cursor-pointer">
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
      {selectedIds.size > 0 && (
        <div className="shrink-0 flex flex-wrap items-center gap-2 apple-panel rounded-[12px] px-3 py-2 text-xs">
          <span className="font-medium text-[var(--text-primary)]">{selectedIds.size} selected</span>
          <button
            onClick={() => {
              const ids = Array.from(selectedIds);
              const anyOpen = tasks.some((t) => ids.includes(t.id) && !t.completed);
              bulkUpdateTasks(ids, { completed: anyOpen, status: anyOpen ? 'completed' : 'todo' }, `${anyOpen ? 'Completed' : 'Reopened'} ${ids.length} tasks`);
              setSelectedIds(new Set());
            }}
            className="px-2.5 py-1 rounded-[8px] bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 cursor-pointer"
          >
            Complete / reopen
          </button>
          <button
            onClick={() => {
              const ids = Array.from(selectedIds);
              bulkUpdateTasks(ids, { status: 'in_progress', completed: false }, `Moved ${ids.length} tasks to In Progress`);
              setSelectedIds(new Set());
            }}
            className="px-2.5 py-1 rounded-[8px] bg-amber-500/10 text-amber-600 dark:text-amber-400 cursor-pointer"
          >
            To In Progress
          </button>
          <button
            onClick={() => {
              const ids = Array.from(selectedIds);
              bulkUpdateTasks(ids, { status: 'todo', completed: false }, `Moved ${ids.length} tasks to To Do`);
              setSelectedIds(new Set());
            }}
            className="px-2.5 py-1 rounded-[8px] bg-black/5 dark:bg-white/10 text-[var(--text-primary)] cursor-pointer"
          >
            To To Do
          </button>
          <button
            onClick={() => {
              if (window.confirm(`Delete ${selectedIds.size} items?`)) {
                bulkDeleteTasks(Array.from(selectedIds));
                setSelectedIds(new Set());
              }
            }}
            className="px-2.5 py-1 rounded-[8px] bg-red-500/10 text-[#FF3B30] cursor-pointer"
          >
            Delete
          </button>
          <button onClick={() => setSelectedIds(new Set())} className="ml-auto text-[var(--text-secondary)] cursor-pointer">
            Clear
          </button>
        </div>
      )}
    </div>
  );
};
