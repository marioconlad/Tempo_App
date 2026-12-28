import { isOverdue } from '../lib/vacation';
import React, { useState, useMemo, useEffect } from 'react';
import {
  Flame,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  ChevronLeft,
  ChevronRight,
  TrendingUp,
  Layers,
  BarChart2,
  Target,
  AlertCircle,
  HelpCircle,
} from '../lib/icons';
import { useApp, isMenCategory } from '../context/AppContext';
import { Category, Task } from '../types';
import { CategoryIcon } from './CategoryIcon';
import { calculateCategoryStreak, formatLocalDate } from '../lib/streak';
import { fmtMin, dayMinutes, completionDate } from '../lib/timeUse';
import { useCalendar } from '../lib/appleCalendar';
import { meetingTime, useEventLinks } from '../lib/eventProjects';
import { DayBlockMenu } from './DayBlockMenu';

export const AnalyticsView: React.FC = () => {
  const {
    categories,
    displayCategories,
    tasks,
    habitLogs,
    selectedCategory,
    setSelectedCategory,
    updateCategory,
    bulkSetDate,
    bulkUpdateTasks,
    openTaskModal,
    effortLogs,
    addEffortLog,
    updateEffortLog,
    removeEffortLog,
    updateTask,
  } = useApp();

  // Apple Calendar meetings linked to a project count as time on that project
  const { settings: calSet, events: calEvents } = useCalendar();
  const evLinks = useEventLinks();
  const meetings = useMemo(() => (calSet.enabled ? meetingTime(calEvents, categories, evLinks) : []), [calSet.enabled, calEvents, categories, evLinks]);

  // Time invested (from logged hours)
  const [timeRange, setTimeRange] = useState<7 | 30 | 0>(30);
  const [logCat, setLogCat] = useState('');
  const [logHours, setLogHours] = useState('');
  const [logDate, setLogDate] = useState('');
  const [pickedDay, setPickedDay] = useState<string | null>(null); // a day clicked in the chart
  const [blockMenu, setBlockMenu] = useState<{ x: number; y: number; date: string; categoryId: string } | null>(null); // right-click on a bar piece

  // Overdue list: click an Overdue number to review, move or complete those items
  const [overdueFor, setOverdueFor] = useState<string | null>(null); // category id, 'all', or null
  const [overdueSel, setOverdueSel] = useState<Set<string>>(new Set());
  const [overdueDate, setOverdueDate] = useState('');

  const today = useMemo(() => new Date(), []);
  const todayStr = useMemo(() => formatLocalDate(today), [today]);

  // Exclude MEN tasks from all Report calculations
  const reportTasks = useMemo(() => {
    return tasks.filter((t) => !isMenCategory(t.categoryId));
  }, [tasks]);

  // ==========================================
  // SECTION: Progress by project (Time Series)
  // ==========================================
  const [periodMode, setPeriodMode] = useState<'weekly' | 'monthly'>('weekly');
  const [unit, setUnit] = useState<'hours' | 'tasks'>('hours');
  const [periodOffset, setPeriodOffset] = useState<number>(0);
  const [monthlyGranularity, setMonthlyGranularity] = useState<'day' | 'week'>('day');
  const [activeProjectFilter, setActiveProjectFilter] = useState<Set<string>>(
    () => new Set(['all'])
  );
  const [hoveredStack, setHoveredStack] = useState<{
    label: string;
    total: number;
    breakdown: { name: string; color: string; count: number }[];
  } | null>(null);

  // Toggle project filter chip
  const toggleProjectFilter = (catId: string) => {
    setActiveProjectFilter((prev) => {
      const next = new Set(prev);
      if (catId === 'all') {
        return new Set(['all']);
      }
      next.delete('all');
      if (next.has(catId)) {
        next.delete(catId);
        if (next.size === 0) return new Set(['all']);
      } else {
        next.add(catId);
      }
      return next;
    });
  };

  const isProjectActive = (catId: string) => {
    if (activeProjectFilter.has('all')) return true;
    return activeProjectFilter.has(catId);
  };

  // Weekly Date Range Calculation
  const weekInfo = useMemo(() => {
    const d = new Date(today);
    d.setDate(d.getDate() + periodOffset * 7);
    const day = d.getDay();
    const diff = d.getDate() - day + (day === 0 ? -6 : 1);
    const monday = new Date(d.setDate(diff));

    const dayLabels = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    const days: { dateStr: string; label: string; dayNum: number }[] = [];

    for (let i = 0; i < 7; i++) {
      const cur = new Date(monday);
      cur.setDate(monday.getDate() + i);
      days.push({
        dateStr: formatLocalDate(cur),
        label: dayLabels[i],
        dayNum: cur.getDate(),
      });
    }

    const sunday = new Date(monday);
    sunday.setDate(monday.getDate() + 6);

    const rangeLabel = `${monday.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} – ${sunday.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`;

    return { days, rangeLabel, monday, sunday };
  }, [today, periodOffset]);

  // Monthly Date Range Calculation
  const monthInfo = useMemo(() => {
    const d = new Date(today.getFullYear(), today.getMonth() + periodOffset, 1);
    const year = d.getFullYear();
    const month = d.getMonth();
    const monthName = d.toLocaleString('default', { month: 'long' });
    const numDays = new Date(year, month + 1, 0).getDate();

    const days: { dateStr: string; label: string; dayNum: number; weekIndex: number }[] = [];
    for (let i = 1; i <= numDays; i++) {
      const cur = new Date(year, month, i);
      const str = formatLocalDate(cur);
      const weekIndex = Math.floor((i - 1) / 7);
      days.push({
        dateStr: str,
        label: String(i),
        dayNum: i,
        weekIndex,
      });
    }

    const rangeLabel = `${monthName} ${year}`;
    return { days, rangeLabel, year, month, numDays };
  }, [today, periodOffset]);

  // Helper to extract completed date of a task
  const getTaskCompletionDate = (t: Task): string | undefined => {
    if (!t.completed) return undefined;
    return completionDate(t) || undefined;
  };

  // Bar value for one project: hours (logged time + durations of finished items) or number of finished items
  const valueFor = (group: Task[], dates: Set<string>, catId: string): number => {
    const cg = group.filter((t) => t.categoryId === catId);
    if (unit === 'tasks') return cg.length;
    const logs = effortLogs.filter((l) => dates.has(l.date) && l.categoryId === catId);
    const logged = new Set(logs.map((l) => l.taskId).filter(Boolean));
    const meet = meetings.filter((m) => dates.has(m.date) && m.categoryId === catId).reduce((n, m) => n + m.minutes, 0);
    return logs.reduce((n, l) => n + l.minutes, 0) + cg.filter((t) => !logged.has(t.id)).reduce((n, t) => n + (t.duration || 0), 0) + meet;
  };
  /** Move a finished task to another day: it becomes planned for that day and finished at noon on it. */
  const moveDone = (t: Task, day: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day > todayStr) return;
    const [y, m, d] = day.split('-').map(Number);
    updateTask(t.id, { dueDate: day, completedAt: new Date(y, m - 1, d, 12).toISOString() });
    setPickedDay(day);
  };
  const prevDay = (day: string) => {
    const [y, m, d] = day.split('-').map(Number);
    return formatLocalDate(new Date(y, m - 1, d - 1, 12));
  };
  const fmtVal = (v: number) => (unit === 'hours' ? fmtMin(v) : String(v));

  // Stacked Data for Weekly Period
  const weeklyStackedData = useMemo(() => {
    return weekInfo.days.map((day) => {
      const dayTasks = reportTasks.filter((t) => {
        if (!t.completed) return false;
        if (!isProjectActive(t.categoryId)) return false;
        return getTaskCompletionDate(t) === day.dateStr;
      });

      const breakdown = displayCategories
        .filter((cat) => isProjectActive(cat.id))
        .map((cat) => ({
          id: cat.id,
          name: cat.name,
          color: cat.color,
          count: valueFor(dayTasks, new Set([day.dateStr]), cat.id),
        }))
        .filter((b) => b.count > 0);

      const total = breakdown.reduce((n, b) => n + b.count, 0);
      return {
        key: day.dateStr,
        label: `${day.label} ${day.dayNum}`,
        dateStr: day.dateStr,
        total,
        breakdown,
      };
    });
  }, [weekInfo, reportTasks, displayCategories, activeProjectFilter, unit, effortLogs, meetings]);

  // Stacked Data for Monthly Period (By Day or By Week)
  const monthlyStackedData = useMemo(() => {
    if (monthlyGranularity === 'week') {
      const weeks: {
        key: string;
        label: string;
        total: number;
        breakdown: { id: string; name: string; color: string; count: number }[];
        cumulative: number;
      }[] = [];

      let runningCumulative = 0;
      for (let w = 0; w < Math.ceil(monthInfo.numDays / 7); w++) {
        const startDay = w * 7 + 1;
        const endDay = Math.min((w + 1) * 7, monthInfo.numDays);
        const wDays = monthInfo.days.filter((d) => d.dayNum >= startDay && d.dayNum <= endDay);
        const dateSet = new Set(wDays.map((d) => d.dateStr));

        const wTasks = reportTasks.filter((t) => {
          if (!t.completed) return false;
          if (!isProjectActive(t.categoryId)) return false;
          const cDate = getTaskCompletionDate(t);
          return cDate && dateSet.has(cDate);
        });

        const breakdown = displayCategories
          .filter((cat) => isProjectActive(cat.id))
          .map((cat) => ({
            id: cat.id,
            name: cat.name,
            color: cat.color,
            count: valueFor(wTasks, dateSet, cat.id),
          }))
          .filter((b) => b.count > 0);

        const total = breakdown.reduce((n, b) => n + b.count, 0);
        runningCumulative += wTasks.length;

        weeks.push({
          key: `w-${w}`,
          label: `W${w + 1} (${startDay}-${endDay})`,
          total,
          breakdown,
          cumulative: runningCumulative,
        });
      }
      return weeks;
    }

    // By day
    let runningCumulative = 0;
    return monthInfo.days.map((day) => {
      const dayTasks = reportTasks.filter((t) => {
        if (!t.completed) return false;
        if (!isProjectActive(t.categoryId)) return false;
        return getTaskCompletionDate(t) === day.dateStr;
      });

      const breakdown = displayCategories
        .filter((cat) => isProjectActive(cat.id))
        .map((cat) => ({
          id: cat.id,
          name: cat.name,
          color: cat.color,
          count: valueFor(dayTasks, new Set([day.dateStr]), cat.id),
        }))
        .filter((b) => b.count > 0);

      const total = breakdown.reduce((n, b) => n + b.count, 0);
      runningCumulative += dayTasks.length;

      return {
        key: day.dateStr,
        label: String(day.dayNum),
        total,
        breakdown,
        cumulative: runningCumulative,
      };
    });
  }, [monthlyGranularity, monthInfo, reportTasks, displayCategories, activeProjectFilter, unit, effortLogs, meetings]);

  // Max value in chart for scale
  const currentChartData = periodMode === 'weekly' ? weeklyStackedData : monthlyStackedData;
  const maxBarValue = Math.max(1, ...currentChartData.map((d) => d.total));
  const maxCumulative =
    periodMode === 'monthly'
      ? Math.max(
          1,
          ...((monthlyStackedData as any[]).map((d) => d.cumulative || 0)),
          displayCategories.reduce((sum, c) => sum + (c.monthlyTaskGoal ?? 20), 0)
        )
      : maxBarValue;

  // Monthly Goal (sum of active projects' monthly goals)
  const targetMonthlyGoal = useMemo(() => {
    const activeCats = displayCategories.filter((c) => isProjectActive(c.id));
    return activeCats.reduce((sum, c) => sum + (c.monthlyTaskGoal ?? 20), 0) || 20;
  }, [displayCategories, activeProjectFilter]);

  // "Where I stand" Project Summary Table
  const projectStandings = useMemo(() => {
    // Current period dates set
    const periodDateSet = new Set(
      periodMode === 'weekly'
        ? weekInfo.days.map((d) => d.dateStr)
        : monthInfo.days.map((d) => d.dateStr)
    );

    const standings = displayCategories.map((cat) => {
      const catTasks = reportTasks.filter((t) => t.categoryId === cat.id);
      const completedInPeriod = catTasks.filter((t) => {
        if (!t.completed) return false;
        const cDate = getTaskCompletionDate(t);
        return cDate && periodDateSet.has(cDate);
      }).length;

      const openTasks = catTasks.filter((t) => !t.completed);
      const overdueTasks = openTasks.filter((t) => isOverdue(t, todayStr));

      const openCount = openTasks.length;
      const overdueCount = overdueTasks.length;
      const totalInvolved = completedInPeriod + openCount;
      const completionRate = totalInvolved > 0 ? Math.round((completedInPeriod / totalInvolved) * 100) : 0;

      return {
        category: cat,
        completedInPeriod,
        openCount,
        overdueCount,
        completionRate,
      };
    });

    // Sort by Overdue descending, then Open descending
    return standings.sort((a, b) => {
      if (b.overdueCount !== a.overdueCount) return b.overdueCount - a.overdueCount;
      return b.openCount - a.openCount;
    });
  }, [periodMode, weekInfo, monthInfo, reportTasks, displayCategories, todayStr]);

  const timeByProject = useMemo(() => {
    const from = timeRange === 0 ? '0000-00-00' : (() => {
      const d = new Date();
      d.setDate(d.getDate() - (timeRange - 1));
      return formatLocalDate(d);
    })();
    const rows = displayCategories
      .map((cat) => {
        const logs = effortLogs.filter((l) => l.categoryId === cat.id && l.date >= from && l.date <= todayStr);
        const meet = meetings.filter((m) => m.categoryId === cat.id && m.date >= from && m.date <= todayStr);
        const minutes = logs.reduce((n, l) => n + l.minutes, 0) + meet.reduce((n, m) => n + m.minutes, 0);
        const byItem = new Map<string, number>(); // task title or meeting title → minutes
        logs.filter((l) => l.taskId).forEach((l) => {
          const k = tasks.find((t) => t.id === l.taskId)?.title || 'Deleted item';
          byItem.set(k, (byItem.get(k) || 0) + l.minutes);
        });
        meet.forEach((m) => byItem.set(m.title, (byItem.get(m.title) || 0) + m.minutes));
        const top = Array.from(byItem.entries())
          .sort((a, b) => b[1] - a[1])
          .slice(0, 3)
          .map(([title, m]) => ({ title, minutes: m }));
        return { cat, minutes, entries: logs.length + meet.length, top };
      })
      .filter((r) => r.minutes > 0)
      .sort((a, b) => b.minutes - a.minutes);
    return { rows, total: rows.reduce((n, r) => n + r.minutes, 0) };
  }, [effortLogs, displayCategories, tasks, timeRange, todayStr, meetings]);


  const saveManualLog = () => {
    const mins = Math.round(parseFloat(logHours.replace(',', '.')) * 60);
    if (!logCat || !mins || mins <= 0) return;
    addEffortLog({ categoryId: logCat, minutes: mins, date: logDate || todayStr, note: 'Logged manually' });
    setLogHours('');
  };

  const overdueList = useMemo(() => {
    if (!overdueFor) return [] as Task[];
    return reportTasks
      .filter((t) => isOverdue(t, todayStr) && (overdueFor === 'all' || t.categoryId === overdueFor))
      .sort(
        (a, b) =>
          (a.dueDate || '').localeCompare(b.dueDate || '') ||
          (a.title || '').localeCompare(b.title || '', undefined, { numeric: true, sensitivity: 'base' })
      );
  }, [overdueFor, reportTasks, todayStr]);

  const openOverdue = (key: string) => {
    const ids = reportTasks
      .filter((t) => isOverdue(t, todayStr) && (key === 'all' || t.categoryId === key))
      .map((t) => t.id);
    setOverdueSel(new Set(ids));
    setOverdueDate('');
    setOverdueFor(key);
  };

  const moveOverdue = async (date: string) => {
    const ids = overdueList.filter((t) => overdueSel.has(t.id)).map((t) => t.id);
    if (!ids.length || !date) return;
    await bulkSetDate(ids, date);
    setOverdueSel(new Set());
    if (overdueList.length === ids.length) setOverdueFor(null);
  };

  const completeOverdue = async () => {
    const ids = overdueList.filter((t) => overdueSel.has(t.id)).map((t) => t.id);
    if (!ids.length) return;
    await bulkUpdateTasks(ids, { completed: true, status: 'completed' }, `Completed ${ids.length} overdue tasks`);
    setOverdueSel(new Set());
    if (overdueList.length === ids.length) setOverdueFor(null);
  };

  // Total completed tasks over time (line chart)
  const [lineMode, setLineMode] = useState<'weekly' | 'monthly'>('weekly');
  const [lineHover, setLineHover] = useState<number | null>(null);
  const completedSeries = useMemo(() => {
    const done = reportTasks.filter((t) => t.completed || t.status === 'completed');
    const dates = done.map((t) => completionDate(t)).filter(Boolean);
    const pts: { label: string; range: string; count: number }[] = [];
    const now = new Date(today);
    if (lineMode === 'weekly') {
      const dow = (now.getDay() + 6) % 7;
      for (let i = 11; i >= 0; i--) {
        const start = new Date(now);
        start.setDate(now.getDate() - dow - i * 7);
        const end = new Date(start);
        end.setDate(start.getDate() + 6);
        const a = formatLocalDate(start);
        const b = formatLocalDate(end);
        pts.push({
          label: `${start.getDate()}/${start.getMonth() + 1}`,
          range: `${a} to ${b}`,
          count: dates.filter((d) => d >= a && d <= b).length,
        });
      }
    } else {
      for (let i = 11; i >= 0; i--) {
        const m = new Date(now.getFullYear(), now.getMonth() - i, 1);
        const key = formatLocalDate(m).slice(0, 7);
        pts.push({
          label: m.toLocaleString('en-GB', { month: 'short' }),
          range: m.toLocaleString('en-GB', { month: 'long', year: 'numeric' }),
          count: dates.filter((d) => d.startsWith(key)).length,
        });
      }
    }
    return pts;
  }, [reportTasks, lineMode, today]);

  const totals = useMemo(() => {
    return projectStandings.reduce(
      (acc, s) => ({
        completedInPeriod: acc.completedInPeriod + s.completedInPeriod,
        openCount: acc.openCount + s.openCount,
        overdueCount: acc.overdueCount + s.overdueCount,
      }),
      { completedInPeriod: 0, openCount: 0, overdueCount: 0 }
    );
  }, [projectStandings]);

  // Overall streak stats
  const overallStreak = useMemo(() => {
    return calculateCategoryStreak('ALL', reportTasks, habitLogs, today);
  }, [reportTasks, habitLogs, today]);

  return (
    <div className="h-full flex flex-col min-h-0 space-y-4 overflow-hidden select-none animate-fadeIn">
      
      {/* Main Scrolling Content */}
      <div className="flex-1 min-h-0 overflow-y-auto space-y-4 pr-1">
        
        {/* ========================================================= */}
        {/* CARD 0: Completed tasks (line chart)                      */}
        {/* ========================================================= */}
        {(() => {
          const W = 720, H = 180, PL = 32, PR = 12, PT = 14, PB = 26;
          const pts = completedSeries;
          const max = Math.max(4, ...pts.map((p) => p.count));
          const x = (i: number) => PL + (i * (W - PL - PR)) / Math.max(1, pts.length - 1);
          const y = (v: number) => PT + (1 - v / max) * (H - PT - PB);
          const line = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(p.count).toFixed(1)}`).join(' ');
          const area = `${line} L${x(pts.length - 1).toFixed(1)},${H - PB} L${x(0).toFixed(1)},${H - PB} Z`;
          const total = pts.reduce((n, p) => n + p.count, 0);
          const hp = lineHover !== null ? pts[lineHover] : null;
          return (
            <div className="apple-panel rounded-[14px] p-5 space-y-5">
              <div className="grid grid-cols-3 gap-4 text-center">
                {[
                  { v: reportTasks.filter((t) => t.completed || t.status === 'completed').length, l: 'Completed in total', c: '#5E5CE6', i: <span className="text-[28px] leading-none">✅</span> },
                  { v: overallStreak.bestStreak, l: 'Longest streak ever', c: '#FF9F0A', i: <span className="text-[28px] leading-none">🔥</span> },
                  { v: overallStreak.currentStreak, l: 'Current streak', c: '#34C759', i: <span className="text-[28px] leading-none">📈</span> },
                ].map((x) => (
                  <div key={x.l} className="flex flex-col items-center gap-1">
                    <span style={{ color: x.c }}>{x.i}</span>
                    <span className="text-3xl font-bold tracking-tight text-[var(--text-primary)] leading-none">{x.v}</span>
                    <span className="text-xs text-[var(--text-secondary)]">{x.l}</span>
                  </div>
                ))}
              </div>
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div className="flex items-end gap-3">
                  <div className="text-3xl font-bold tracking-tight text-[var(--text-primary)] leading-none">{total}</div>
                  <div className="text-xs text-[var(--text-secondary)] pb-0.5">
                    done
                  </div>
                </div>
                <div className="flex items-center apple-segmented-pill p-0.5 rounded-lg text-xs font-medium">
                  {(['weekly', 'monthly'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setLineMode(m)}
                      className={`px-3 py-1 rounded-md cursor-pointer transition ${
                        lineMode === m ? 'bg-white dark:bg-[#3A3A3C] text-[#0A84FF] shadow-sm' : 'text-[var(--text-secondary)]'
                      }`}
                    >
                      {m === 'weekly' ? 'Weekly' : 'Monthly'}
                    </button>
                  ))}
                </div>
              </div>
              <div className="relative">
                <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto max-h-[230px]" onMouseLeave={() => setLineHover(null)}>
                  {[0, 0.5, 1].map((f) => (
                    <g key={f}>
                      <line x1={PL} x2={W - PR} y1={y(max * f)} y2={y(max * f)} stroke="currentColor" className="text-black/[0.07] dark:text-white/10" />
                      <text x={PL - 6} y={y(max * f) + 3} textAnchor="end" fontSize="10" className="fill-[#8E8E93]">
                        {Math.round(max * f)}
                      </text>
                    </g>
                  ))}
                  <defs>
                    <linearGradient id="lineFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#5E5CE6" stopOpacity="0.28" />
                      <stop offset="100%" stopColor="#5E5CE6" stopOpacity="0" />
                    </linearGradient>
                  </defs>
                  <path d={area} fill="url(#lineFill)" />
                  <path d={line} fill="none" stroke="#5E5CE6" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
                  {pts.map((p, i) => (
                    <g key={i} onMouseEnter={() => setLineHover(i)}>
                      <rect x={x(i) - 18} y={PT} width={36} height={H - PT - PB} fill="transparent" />
                      <circle cx={x(i)} cy={y(p.count)} r={lineHover === i ? 5 : 3} fill="#5E5CE6" />
                      <text x={x(i)} y={H - 8} textAnchor="middle" fontSize="10" className="fill-[#8E8E93]">
                        {p.label}
                      </text>
                    </g>
                  ))}
                </svg>
                {hp && (
                  <div className="absolute top-0 right-2 px-3 py-1.5 rounded-xl apple-panel shadow-lg border border-black/10 dark:border-white/10 text-xs pointer-events-none">
                    <div className="font-semibold text-[var(--text-primary)]">{hp.count} completed</div>
                    <div className="text-[var(--text-secondary)]">{hp.range}</div>
                  </div>
                )}
              </div>
            </div>
          );
        })()}

        {/* ========================================================= */}
        {/* CARD 1: Progress by project (Time series stacked chart)   */}
        {/* ========================================================= */}
        <div className="apple-panel rounded-[14px] p-4 space-y-3">
          
          {/* Top Controls: Title, Weekly/Monthly Toggle, Prev/Next, Granularity */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm sm:text-base font-semibold text-[var(--text-primary)] flex items-center gap-2">
                <span>{periodMode === 'weekly' ? weekInfo.rangeLabel : monthInfo.rangeLabel}</span>
              </h2>
            </div>

            <div className="flex items-center gap-2">
              {/* Prev / Next Period Navigation */}
              <div className="flex items-center gap-1">
                <button
                  onClick={() => setPeriodOffset((o) => o - 1)}
                  title="Previous period"
                  className="p-1 rounded text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => setPeriodOffset((o) => o + 1)}
                  title="Next period"
                  className="p-1 rounded text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition cursor-pointer"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Monthly By Day / By Week Toggle (if Monthly) */}
              {periodMode === 'monthly' && (
                <div className="flex items-center apple-segmented-pill p-0.5 rounded-lg text-xs font-medium">
                  <button
                    onClick={() => setMonthlyGranularity('day')}
                    className={`px-2 py-1 rounded-[6px] transition cursor-pointer ${
                      monthlyGranularity === 'day'
                        ? 'bg-white dark:bg-[#3A3A3C] text-[#0A84FF] shadow-xs'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    By day
                  </button>
                  <button
                    onClick={() => setMonthlyGranularity('week')}
                    className={`px-2 py-1 rounded-[6px] transition cursor-pointer ${
                      monthlyGranularity === 'week'
                        ? 'bg-white dark:bg-[#3A3A3C] text-[#0A84FF] shadow-xs'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    By week
                  </button>
                </div>
              )}

              {/* Hours / Tasks */}
              <div className="flex items-center apple-segmented-pill p-0.5 rounded-lg text-xs font-medium">
                {(['hours', 'tasks'] as const).map((u) => (
                  <button
                    key={u}
                    onClick={() => setUnit(u)}
                    className={`px-2.5 py-1 rounded-[6px] transition cursor-pointer ${
                      unit === u ? 'bg-white dark:bg-[#3A3A3C] text-[#0A84FF] shadow-xs' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {u === 'hours' ? 'Hours' : 'Tasks'}
                  </button>
                ))}
              </div>

              {/* Weekly / Monthly Toggle */}
              <div className="flex items-center apple-segmented-pill p-0.5 rounded-lg text-xs font-medium">
                <button
                  onClick={() => {
                    setPeriodMode('weekly');
                    setPeriodOffset(0);
                  }}
                  className={`px-2.5 py-1 rounded-[6px] transition cursor-pointer ${
                    periodMode === 'weekly'
                      ? 'bg-white dark:bg-[#3A3A3C] text-[#0A84FF] shadow-xs'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  Weekly
                </button>
                <button
                  onClick={() => {
                    setPeriodMode('monthly');
                    setPeriodOffset(0);
                  }}
                  className={`px-2.5 py-1 rounded-[6px] transition cursor-pointer ${
                    periodMode === 'monthly'
                      ? 'bg-white dark:bg-[#3A3A3C] text-[#0A84FF] shadow-xs'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  Monthly
                </button>
              </div>
            </div>
          </div>

          {/* Multi-Select Project Filter Chips */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-1">
            <button
              onClick={() => toggleProjectFilter('all')}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium transition cursor-pointer ${
                activeProjectFilter.has('all')
                  ? 'bg-[#0A84FF] text-white shadow-xs'
                  : 'apple-subpanel text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <span>All Projects</span>
            </button>

            {displayCategories.map((c) => {
              const active = isProjectActive(c.id);
              return (
                <button
                  key={c.id}
                  onClick={() => toggleProjectFilter(c.id)}
                  className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium transition cursor-pointer border ${
                    active
                      ? 'bg-white/80 dark:bg-white/15 text-[var(--text-primary)] border-black/10 dark:border-white/20 shadow-xs'
                      : 'apple-subpanel text-[var(--text-tertiary)] border-transparent opacity-60'
                  }`}
                >
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: c.color }}
                  />
                  <span>{c.name}</span>
                </button>
              );
            })}
          </div>

          {/* Interactive Stacked Bar Chart */}
          <div className="relative pt-4 pb-2">
            
            {/* Tooltip on hover */}
            {hoveredStack && (
              <div className="absolute top-0 right-2 z-20 px-3 py-1.5 rounded-xl apple-panel shadow-lg border border-black/10 dark:border-white/10 text-xs pointer-events-none animate-fadeIn">
                <div className="font-semibold text-[var(--text-primary)]">{hoveredStack.label}</div>
                <div className="text-[11px] text-[var(--text-secondary)]">
                  {unit === 'hours' ? 'Time' : 'Completed'}: {fmtVal(hoveredStack.total)}
                  {(() => {
                    const periodTotal = currentChartData.reduce((n: number, d: any) => n + d.total, 0);
                    return periodTotal > 0 ? ` · ${Math.round((hoveredStack.total / periodTotal) * 100)}% of the period` : '';
                  })()}
                </div>
                {hoveredStack.breakdown.length > 0 && (
                  <div className="mt-1 space-y-0.5 pt-1 border-t border-black/5 dark:border-white/10">
                    {hoveredStack.breakdown.map((b) => (
                      <div key={b.name} className="flex items-center gap-1.5 text-[11px]">
                        <span className="w-2 h-2 rounded-full" style={{ backgroundColor: b.color }} />
                        <span className="text-[var(--text-primary)]">{b.name}:</span>
                        <span className="font-semibold">{fmtVal(b.count)}</span>
                        <span className="text-[var(--text-tertiary)]">
                          ({hoveredStack.total > 0 ? Math.round((b.count / hoveredStack.total) * 100) : 0}%)
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Bars Container */}
            <div className="h-44 flex items-end gap-1.5 sm:gap-2 px-2 border-b border-[rgba(60,60,67,0.12)] dark:border-[rgba(255,255,255,0.08)]">
              {currentChartData.map((d: any) => {
                const heightPercent = maxBarValue > 0 ? (d.total / maxBarValue) * 100 : 0;

                return (
                  <div
                    key={d.key}
                    onMouseEnter={() =>
                      setHoveredStack({
                        label: d.label,
                        total: d.total,
                        breakdown: d.breakdown,
                      })
                    }
                    onMouseLeave={() => setHoveredStack(null)}
                    onClick={() => {
                      if (!/^\d{4}-\d{2}-\d{2}$/.test(d.key)) return;
                      const same = pickedDay === d.key;
                      setPickedDay(same ? null : d.key);
                      if (d.key <= todayStr) setLogDate(same ? '' : d.key);
                    }}
                    className={`flex-1 h-full flex flex-col justify-end items-center group relative cursor-pointer ${pickedDay === d.key ? 'opacity-100' : pickedDay ? 'opacity-50' : ''}`}
                  >
                    {/* Bar Stack */}
                    <div
                      style={{ height: `${Math.max(d.total > 0 ? 8 : 2, heightPercent)}%` }}
                      className={`w-full max-w-[32px] rounded-t-md flex flex-col-reverse overflow-hidden transition-all ${
                        d.total === 0 ? 'bg-black/5 dark:bg-white/5' : 'shadow-xs group-hover:brightness-110'
                      }`}
                    >
                      {d.breakdown.map((seg: any) => {
                        const segPercent = (seg.count / d.total) * 100;
                        return (
                          <div
                            key={seg.id}
                            style={{
                              height: `${segPercent}%`,
                              backgroundColor: seg.color,
                            }}
                            className="w-full transition-all"
                            title={`${seg.name}: ${fmtVal(seg.count)} · right-click to edit`}
                            onContextMenu={(e) => {
                              if (!/^\d{4}-\d{2}-\d{2}$/.test(d.key)) return;
                              e.preventDefault();
                              e.stopPropagation();
                              setBlockMenu({ x: e.clientX, y: e.clientY, date: d.key, categoryId: seg.id });
                            }}
                          />
                        );
                      })}
                    </div>

                    {/* Bar Label below */}
                    <span className="text-[10px] text-[var(--text-tertiary)] mt-1.5 truncate max-w-full">
                      {d.label}
                    </span>
                  </div>
                );
              })}
            </div>

            {blockMenu && <DayBlockMenu {...blockMenu} meetings={meetings} maxDate={todayStr} onClose={() => setBlockMenu(null)} />}

            {/* Monthly Goal Reference Line Info (if in monthly view) */}
            {periodMode === 'monthly' && (
              <div className="mt-2 flex items-center justify-between text-[11px] text-[var(--text-secondary)] px-2">
                <span>
                  Monthly Cumulative:{' '}
                  <strong className="text-[var(--text-primary)]">
                    {(monthlyStackedData[monthlyStackedData.length - 1] as any)?.cumulative || 0}
                  </strong>{' '}
                  / {targetMonthlyGoal} tasks
                </span>
                <span className="text-[10px] text-[var(--text-tertiary)]">
                  Goal: {targetMonthlyGoal} tasks per month
                </span>
              </div>
            )}
          </div>
        </div>

        {/* ========================================================= */}
        {/* CARD 2: "Where I stand" Project Overview Table            */}
        {/* ========================================================= */}
        <div className="apple-panel rounded-[14px] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm sm:text-base font-semibold text-[var(--text-primary)]">
                Where I stand
              </h3>
            </div>
            <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
              {totals.completedInPeriod} completed in period
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[rgba(60,60,67,0.12)] dark:border-[rgba(255,255,255,0.08)] text-[var(--text-tertiary)] text-[10px]">
                  <th className="py-2 px-2 font-medium">Project</th>
                  <th className="py-2 px-2 font-medium text-center">Completed in Period</th>
                  <th className="py-2 px-2 font-medium text-center">Open</th>
                  <th className="py-2 px-2 font-medium text-center">Overdue</th>
                  <th className="py-2 px-2 font-medium text-right pr-4">Completion %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[rgba(60,60,67,0.06)] dark:divide-[rgba(255,255,255,0.06)]">
                {projectStandings.map((s) => (
                  <tr
                    key={s.category.id}
                    className="hover:bg-black/[0.02] dark:hover:bg-white/[0.02] transition-colors"
                  >
                    <td className="py-2.5 px-2 font-medium text-[var(--text-primary)] flex items-center gap-2">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: s.category.color }}
                      />
                      <span>{s.category.name}</span>
                    </td>
                    <td className="py-2.5 px-2 text-center text-emerald-600 dark:text-emerald-400 font-semibold font-mono">
                      {s.completedInPeriod}
                    </td>
                    <td className="py-2.5 px-2 text-center text-[var(--text-secondary)] font-mono">
                      {s.openCount}
                    </td>
                    <td className="py-2.5 px-2 text-center font-mono">
                      {s.overdueCount > 0 ? (
                        <button
                          type="button"
                          onClick={() => openOverdue(s.category.id)}
                          title="Show overdue items"
                          className="px-1.5 py-0.5 rounded-full bg-red-500/10 text-red-600 dark:text-red-400 font-bold hover:bg-red-500/20 cursor-pointer"
                        >
                          {s.overdueCount}
                        </button>
                      ) : (
                        <span className="text-[var(--text-tertiary)]">0</span>
                      )}
                    </td>
                    <td className="py-2.5 px-2 text-right pr-4">
                      <div className="flex items-center justify-end gap-2">
                        <span className="font-mono font-medium text-[var(--text-primary)] w-8 text-right">
                          {s.completionRate}%
                        </span>
                        <div className="w-16 h-1.5 bg-black/10 dark:bg-white/10 rounded-full overflow-hidden">
                          <div
                            style={{
                              width: `${s.completionRate}%`,
                              backgroundColor: s.category.color,
                            }}
                            className="h-full rounded-full transition-all"
                          />
                        </div>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-[rgba(60,60,67,0.12)] dark:border-[rgba(255,255,255,0.08)] font-semibold text-[var(--text-primary)] bg-black/[0.01] dark:bg-white/[0.01]">
                  <td className="py-2 px-2">Total</td>
                  <td className="py-2 px-2 text-center text-emerald-600 dark:text-emerald-400 font-mono">
                    {totals.completedInPeriod}
                  </td>
                  <td className="py-2 px-2 text-center font-mono text-[var(--text-secondary)]">
                    {totals.openCount}
                  </td>
                  <td className="py-2 px-2 text-center font-mono">
                    {totals.overdueCount > 0 ? (
                      <button
                        type="button"
                        onClick={() => openOverdue('all')}
                        title="Show all overdue items"
                        className="px-1.5 py-0.5 rounded-full bg-red-500/10 text-red-600 dark:text-red-400 font-bold hover:bg-red-500/20 cursor-pointer"
                      >
                        {totals.overdueCount}
                      </button>
                    ) : (
                      '0'
                    )}
                  </td>
                  <td className="py-2 px-2 text-right pr-4 font-mono">
                    {totals.completedInPeriod + totals.openCount > 0
                      ? `${Math.round(
                          (totals.completedInPeriod /
                            (totals.completedInPeriod + totals.openCount)) *
                            100
                        )}%`
                      : '0%'}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>

        {/* ========================================================= */}
        {/* CARD 3: Time invested (logged hours)                      */}
        {/* ========================================================= */}
        <div className="apple-panel rounded-[14px] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div>
              <h3 className="text-sm sm:text-base font-semibold text-[var(--text-primary)]">Time invested</h3>
            </div>
            <div className="flex items-center apple-segmented-pill p-0.5 rounded-lg text-xs font-medium">
              {([7, 30, 0] as const).map((r) => (
                <button
                  key={r}
                  onClick={() => setTimeRange(r)}
                  className={`px-2.5 py-1 rounded-[6px] transition cursor-pointer ${
                    timeRange === r
                      ? 'bg-white dark:bg-[#3A3A3C] text-[#0A84FF] shadow-xs'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {r === 0 ? 'All' : `${r}d`}
                </button>
              ))}
            </div>
          </div>

          {timeByProject.rows.length === 0 ? (
            <div className="py-6 text-center text-xs text-[var(--text-tertiary)]">No time logged in this period.</div>
          ) : (
            <div className="space-y-2.5">
              <div className="text-xs text-[var(--text-secondary)]">
                Total <span className="font-semibold text-[var(--text-primary)]">{fmtMin(timeByProject.total)}</span>
              </div>
              {timeByProject.rows.map((r) => (
                <div key={r.cat.id} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="flex items-center gap-2 font-medium text-[var(--text-primary)]">
                      <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: r.cat.color }} />
                      {r.cat.name}
                    </span>
                    <span className="font-mono text-[var(--text-secondary)]">
                      {fmtMin(r.minutes)} · {Math.round((r.minutes / timeByProject.total) * 100)}%
                    </span>
                  </div>
                  <div className="h-2 bg-black/10 dark:bg-white/10 rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full"
                      style={{ width: `${(r.minutes / timeByProject.rows[0].minutes) * 100}%`, backgroundColor: r.cat.color }}
                    />
                  </div>
                  {r.top.length > 0 && (
                    <div className="text-[11px] text-[var(--text-tertiary)] truncate">
                      Most time: {r.top.map((t) => `${t.title} (${fmtMin(t.minutes)})`).join(' · ')}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {pickedDay && (() => {
            const dayLogs = effortLogs.filter((l) => l.date === pickedDay);
            const dayMeet = meetings.filter((m) => m.date === pickedDay);
            const dayDone = reportTasks.filter((t) => t.completed && t.itemType !== 'habit' && completionDate(t) === pickedDay);
            return (
              <div className="pt-3 border-t border-[rgba(60,60,67,0.12)] dark:border-white/10 text-[13px]">
                <div className="flex items-center gap-2 mb-1.5">
                  <span className="font-semibold text-[var(--text-primary)]">
                    {new Date(pickedDay + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' })}
                  </span>
                  <button type="button" onClick={() => (setPickedDay(null), setLogDate(''))} className="ml-auto text-[12px] text-[#8E8E93] hover:text-[var(--text-primary)] cursor-pointer">
                    Close
                  </button>
                </div>
                {dayLogs.length === 0 && dayDone.length === 0 && dayMeet.length === 0 && <div className="text-[#8E8E93] py-1">Nothing on this day.</div>}
                {dayMeet.map((m) => {
                  const c = categories.find((x) => x.id === m.categoryId);
                  return (
                    <div key={m.id + m.date} className="flex items-center gap-2.5 py-1.5" title="Meeting from your calendar">
                      <span className="w-2 h-2 rounded-[2px] shrink-0" style={{ backgroundColor: c?.color || '#8E8E93' }} />
                      <span className="text-[var(--text-primary)]">{c?.name || 'Project'}</span>
                      <span className="font-semibold tabular-nums">{fmtMin(m.minutes)}</span>
                      <span className="flex-1 min-w-0 truncate text-[#8E8E93]">{m.title}</span>
                    </div>
                  );
                })}
                {dayDone.map((t) => {
                  const c = categories.find((x) => x.id === t.categoryId);
                  return (
                    <div key={t.id} className="flex items-center gap-2.5 py-1.5">
                      <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: c?.color || '#8E8E93' }} />
                      <span className="text-[var(--text-primary)]">{c?.name || 'Project'}</span>
                      {t.duration ? <span className="font-semibold tabular-nums">{fmtMin(t.duration)}</span> : null}
                      <span className="flex-1 min-w-0 truncate text-[#8E8E93]">{t.title}</span>
                      <button type="button" title="Move to the day before" onClick={() => moveDone(t, prevDay(pickedDay))} className="text-[#8E8E93] hover:text-[var(--text-primary)] cursor-pointer px-1">
                        <ChevronLeft className="w-3.5 h-3.5" />
                      </button>
                      <input
                        type="date"
                        value={pickedDay}
                        max={todayStr}
                        title="Move to another day"
                        onChange={(e) => e.target.value && moveDone(t, e.target.value)}
                        className="bg-transparent text-[12px] text-[var(--text-secondary)] focus:outline-hidden"
                      />
                    </div>
                  );
                })}
                {dayLogs.map((l) => {
                  const c = categories.find((x) => x.id === l.categoryId);
                  const t = l.taskId ? tasks.find((x) => x.id === l.taskId) : undefined;
                  return (
                    <div key={l.id} className="flex items-center gap-2.5 py-1.5 border-b border-[rgba(55,53,47,0.06)] dark:border-white/[0.06]">
                      <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: c?.color || '#8E8E93' }} />
                      <span className="text-[var(--text-primary)]">{c?.name || 'Project'}</span>
                      <span className="font-semibold tabular-nums">{fmtMin(l.minutes)}</span>
                      <span className="flex-1 min-w-0 truncate text-[#8E8E93]">{t?.title || ''}</span>
                      <input
                        type="date"
                        value={l.date}
                        max={todayStr}
                        title="Move to another day"
                        onChange={(e) => e.target.value && updateEffortLog(l.id, { date: e.target.value })}
                        className="px-1.5 py-0.5 rounded-[6px] bg-transparent text-[12px] text-[var(--text-secondary)] border border-black/10 dark:border-white/10"
                      />
                      <button type="button" title="Delete" onClick={() => removeEffortLog(l.id)} className="text-[#AEAEB2] hover:text-red-500 cursor-pointer px-1">
                        ✕
                      </button>
                    </div>
                  );
                })}
              </div>
            );
          })()}

          <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-[rgba(60,60,67,0.12)] dark:border-white/10 text-xs">
            <select
              value={logCat}
              onChange={(e) => setLogCat(e.target.value)}
              className="px-2 py-1.5 rounded-[8px] border border-black/10 dark:border-white/10 bg-transparent text-[var(--text-primary)]"
            >
              <option value="">Project…</option>
              {displayCategories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <input
              type="number"
              min="0.25"
              step="0.25"
              placeholder=""
              value={logHours}
              onChange={(e) => setLogHours(e.target.value)}
              className="w-20 px-2 py-1.5 rounded-[8px] border border-black/10 dark:border-white/10 bg-transparent text-[var(--text-primary)]"
            />
            <input
              type="date"
              value={logDate || todayStr}
              max={todayStr}
              onChange={(e) => setLogDate(e.target.value)}
              className="px-2 py-1.5 rounded-[8px] border border-black/10 dark:border-white/10 bg-transparent text-[var(--text-primary)]"
            />
            <button
              onClick={saveManualLog}
              disabled={!logCat || !logHours}
              className="px-3 py-1.5 rounded-[8px] bg-[#0A84FF] text-white font-medium disabled:opacity-40 cursor-pointer"
            >
              Log time
            </button>
          </div>

        </div>

      </div>

      {overdueFor && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" onClick={() => setOverdueFor(null)}>
          <div
            className="apple-panel rounded-[14px] w-full max-w-2xl max-h-[85vh] flex flex-col p-4 gap-3 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm sm:text-base font-semibold text-[var(--text-primary)]">
                Overdue ({overdueList.length})
                {overdueFor !== 'all' && <span className="font-normal text-[var(--text-secondary)]"> · {categories.find((c) => c.id === overdueFor)?.name}</span>}
              </h3>
              <button onClick={() => setOverdueFor(null)} className="text-[var(--text-secondary)] cursor-pointer text-lg leading-none">×</button>
            </div>

            <div className="flex items-center gap-3 text-xs">
              <button
                onClick={() => setOverdueSel(new Set(overdueList.map((t) => t.id)))}
                className="text-[#0A84FF] cursor-pointer"
              >
                Select all
              </button>
              <button onClick={() => setOverdueSel(new Set())} className="text-[var(--text-secondary)] cursor-pointer">
                Select none
              </button>
              <span className="ml-auto text-[var(--text-secondary)]">{overdueSel.size} selected</span>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-[rgba(60,60,67,0.08)] dark:divide-white/10">
              {overdueList.length === 0 ? (
                <div className="py-8 text-center text-xs text-[var(--text-tertiary)]">Nothing overdue.</div>
              ) : (
                overdueList.map((t) => {
                  const cat = categories.find((c) => c.id === t.categoryId);
                  return (
                    <label key={t.id} className="flex items-center gap-2.5 py-2 text-sm cursor-pointer hover:bg-black/[0.02] dark:hover:bg-white/[0.03]">
                      <input
                        type="checkbox"
                        checked={overdueSel.has(t.id)}
                        onChange={() =>
                          setOverdueSel((prev) => {
                            const next = new Set(prev);
                            next.has(t.id) ? next.delete(t.id) : next.add(t.id);
                            return next;
                          })
                        }
                      />
                      {cat && <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: cat.color }} />}
                      <span
                        onClick={(e) => {
                          e.preventDefault();
                          openTaskModal(t);
                        }}
                        className="flex-1 min-w-0 truncate text-[var(--text-primary)] hover:underline"
                      >
                        {t.title}
                      </span>
                      <span className="text-xs text-red-600 dark:text-red-400 font-mono shrink-0">{t.dueDate}</span>
                    </label>
                  );
                })
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[rgba(60,60,67,0.12)] dark:border-white/10 text-xs">
              <button
                disabled={overdueSel.size === 0}
                onClick={() => moveOverdue(todayStr)}
                className="px-3 py-1.5 rounded-[8px] bg-[#0A84FF] text-white font-medium disabled:opacity-40 cursor-pointer"
              >
                Move to today
              </button>
              <input
                type="date"
                value={overdueDate}
                min={todayStr}
                onChange={(e) => setOverdueDate(e.target.value)}
                className="px-2 py-1.5 rounded-[8px] border border-black/10 dark:border-white/10 bg-transparent text-[var(--text-primary)]"
              />
              <button
                disabled={overdueSel.size === 0 || !overdueDate}
                onClick={() => moveOverdue(overdueDate)}
                className="px-3 py-1.5 rounded-[8px] bg-black/5 dark:bg-white/10 text-[var(--text-primary)] font-medium disabled:opacity-40 cursor-pointer"
              >
                Move to date
              </button>
              <button
                disabled={overdueSel.size === 0}
                onClick={completeOverdue}
                className="ml-auto px-3 py-1.5 rounded-[8px] bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-medium disabled:opacity-40 cursor-pointer"
              >
                Mark done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};