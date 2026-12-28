import { completionDate } from '../lib/timeUse';
import { loadTrackers, wellbeingTickDates, mindLogDates } from '../lib/trackers';
import { isOverdue } from '../lib/vacation';
import React, { useMemo } from 'react';
import { Flame, Sun } from '../lib/icons';
import { useApp, isMenCategory } from '../context/AppContext';
import { formatLocalDate } from '../lib/streak';
import { fmtMin } from '../lib/timeUse';
import { useDayStatsFn } from '../lib/dayStats';
import { weekTotal, useTrackers, weeklyGoal, onVacation } from '../lib/trackers';
import { useToday } from '../lib/useToday';
import { dueLabel } from '../lib/display';
import { computeMindGame } from '../lib/mindGame';

/** Short brief for the main page, computed in code from local data. No AI call. */
export const MorningBrief: React.FC = () => {
  const { tasks, categories, effortLogs } = useApp();
  const statsFor = useDayStatsFn();
  const trk = useTrackers();
  useToday(); // re-render when the day changes while the window stays open
  const now = new Date();
  const today = formatLocalDate(now);
  const hour = now.getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';

  const b = useMemo(() => {
    const open = tasks.filter((t) => !t.completed && !isMenCategory(t.categoryId) && t.itemType !== 'habit');
    const todayItems = open.filter((t) => t.dueDate === today).sort((a, c) => (a.dueTime || '99').localeCompare(c.dueTime || '99'));
    const overdue = open.filter((t) => isOverdue(t, today)).length;
    const upcoming = open
      .filter((t) => t.dueDate && t.dueDate > today && t.priority === 'high')
      .sort((a, c) => (a.dueDate || '').localeCompare(c.dueDate || ''))[0];
    const st = statsFor(today);
    const doneDates = [...tasks.filter((t) => t.wellbeing && t.completed).map((t) => completionDate(t)), ...wellbeingTickDates(loadTrackers()), ...mindLogDates((effortLogs as any) || [], tasks)];
    return { todayItems, overdue, upcoming, st, streak: computeMindGame(today, doneDates).streak };
  }, [tasks, statsFor, today, effortLogs]);

  const colorOf = (id: string) => categories.find((c) => c.id === id)?.color || '#0A84FF';

  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-2 px-2 pt-1 text-[13px]">
      <div className="flex items-center gap-2 text-[var(--text-primary)] font-semibold text-[15px]">
        <Sun className="w-4 h-4 text-[#F5A03B]" />
        {greeting}
      </div>
      {b.overdue > 0 && <span className="text-[#FF453A]">{b.overdue} overdue</span>}
      {b.upcoming && (
        <span className="text-[var(--text-secondary)] truncate max-w-[320px]">
          Next: <span style={{ color: colorOf(b.upcoming.categoryId) }}>{b.upcoming.title}</span> · <span className="text-[#0A84FF]">{dueLabel(b.upcoming.dueDate, today)}</span>
        </span>
      )}
      {b.streak > 0 && (
        <span className="flex items-center gap-1 text-[var(--text-secondary)]" title="Mind streak">
          <Flame className="w-3.5 h-3.5 text-pink-500 fill-pink-400" />
          {b.streak}
        </span>
      )}
      {trk.trackers.map((t) => {
        const c = weekTotal(trk, t.id, today);
        const g = weeklyGoal(t, today);
        const vacNow = onVacation(t, today);
        const behind = !vacNow && g > 0 && c < g;
        return (
          <span key={t.id} className="flex items-center gap-1.5 tabular-nums" title={behind ? t.question : `${t.name}: week goal met`}>
            <span className="w-2 h-2 rounded-full" style={{ backgroundColor: t.color }} />
            <span style={{ color: behind ? t.color : undefined }} className={behind ? 'font-semibold' : 'text-[var(--text-secondary)]'}>
              {t.name} {c}
              {vacNow ? ' 🌴' : g > 0 ? `/${g}` : ''}
            </span>
          </span>
        );
      })}
      {b.todayItems.length > 0 && (
        <div className="basis-full flex flex-wrap gap-x-4 gap-y-0.5 text-[13px]">
          {b.todayItems.slice(0, 4).map((t) => (
            <span key={t.id} className="truncate max-w-[280px]" style={{ color: colorOf(t.categoryId) }}>
              {t.dueTime ? `${t.dueTime} ` : ''}
              {t.title}
            </span>
          ))}
          {b.todayItems.length > 4 && <span className="text-[var(--text-tertiary)]">+{b.todayItems.length - 4}</span>}
        </div>
      )}
    </div>
  );
};
