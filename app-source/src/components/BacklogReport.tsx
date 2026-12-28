import { isOverdue } from '../lib/vacation';
import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from '../lib/icons';
import { useApp } from '../context/AppContext';
import { getEuropeBerlinDateTime } from '../agent/snapshot';
import { addDaysIso } from '../agent/backlog';
import { fmtMin } from '../lib/timeUse';
import { useToday } from '../lib/useToday';
import { isCountable, useDayStatsFn } from '../lib/dayStats';

/**
 * Daily summary computed in code from local data. No AI call, nothing leaves the device.
 * Numbers come from useDayStatsFn(), the same source as the header line and the Calendar.
 */
const DAY_LABELS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const MIND = 'var(--accent-mind)';

/** Tooltip that shifts itself to stay inside the window. */
const Tip: React.FC<{ text: string; sub?: string }> = ({ text, sub }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [dx, setDx] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.transform = 'translateX(-50%)';
    const r = el.getBoundingClientRect();
    const pad = 8;
    let shift = 0;
    if (r.left < pad) shift = pad - r.left;
    else if (r.right > window.innerWidth - pad) shift = window.innerWidth - pad - r.right;
    setDx(shift);
  }, [text, sub]);
  return (
    <div
      ref={ref}
      role="tooltip"
      style={{ transform: `translateX(calc(-50% + ${dx}px))` }}
      className="absolute bottom-full mb-2 left-1/2 z-30 pointer-events-none whitespace-nowrap rounded-lg px-2.5 py-1.5 text-[12px] bg-[#1C1C1E] text-white dark:bg-[#F5F5F7] dark:text-[#1C1C1E] shadow-lg"
    >
      <div>{text}</div>
      {sub && <div className="opacity-70 text-[11px]">{sub}</div>}
    </div>
  );
};

export const BacklogReport: React.FC = () => {
  const { tasks } = useApp();
  const statsFor = useDayStatsFn();
  useToday(); // re-render when the day changes while the window stays open
  const today = getEuropeBerlinDateTime().date;
  const [weekOffset, setWeekOffset] = useState(0);
  const [hover, setHover] = useState<number | null>(null);

  const r = useMemo(() => {
    const open = tasks.filter((t) => isCountable(t) && !t.completed && t.status !== 'completed' && t.itemType !== 'goal');
    const wdToday = (new Date(today + 'T12:00:00').getDay() + 6) % 7; // Monday = 0
    const monday = addDaysIso(addDaysIso(today, -wdToday), weekOffset * 7);
    const week = Array.from({ length: 7 }, (_, i) => {
      const d = addDaysIso(monday, i);
      return { date: d, ...statsFor(d) };
    });
    const t0 = statsFor(today);
    return {
      week,
      monday,
      t0,
      overdue: open.filter((t) => isOverdue(t, today)).length,
      unscheduled: open.filter((t) => !t.dueDate).length,
    };
  }, [tasks, statsFor, today, weekOffset]);

  const max = Math.max(1, ...r.week.map((d) => d.minutes));
  const R = 46;
  const C = 2 * Math.PI * R;
  const rangeLabel = `${new Date(r.monday + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} – ${new Date(addDaysIso(r.monday, 6) + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`;

  return (
    <div className="flex flex-col sm:flex-row items-center sm:items-end gap-8 sm:gap-14 px-2 pt-2 text-[#1C1C1E] dark:text-[#F5F5F7]">
      <div className="flex items-center gap-5">
        <div className="relative w-[112px] h-[112px] shrink-0">
          <svg viewBox="0 0 112 112" className="w-full h-full -rotate-90">
            <circle cx="56" cy="56" r={R} fill="none" strokeWidth="10" className="stroke-black/[0.06] dark:stroke-white/10" />
            <circle
              cx="56"
              cy="56"
              r={R}
              fill="none"
              strokeWidth="10"
              strokeLinecap="round"
              stroke="#0A84FF"
              strokeDasharray={C}
              strokeDashoffset={C * (1 - r.t0.pct / 100)}
              style={{ transition: 'stroke-dashoffset 400ms ease' }}
            />
          </svg>
          <div className="absolute inset-0 flex items-center justify-center text-3xl font-bold tracking-tight tabular-nums">
            {r.t0.pct}
            <span className="text-base font-semibold ml-0.5 mt-1">%</span>
          </div>
        </div>
        <div>
          <div className="text-4xl font-bold tracking-tight leading-none tabular-nums">{r.t0.done}</div>
          <div className="text-[13px] text-[#6E6E73] dark:text-[#A1A1A6] mt-1">done today · {fmtMin(r.t0.minutes)}</div>
          {r.overdue > 0 && (
            <div className="text-[11px] text-[#8E8E93] mt-2">
              {r.overdue > 0 && <span className="text-red-500">{r.overdue} overdue</span>}
            </div>
          )}
        </div>
      </div>

      <div className="flex flex-col items-center gap-1">
        <div className="flex items-center gap-1 text-[11px] text-[#8E8E93]">
          <button type="button" onClick={() => setWeekOffset((o) => o - 1)} aria-label="Previous week" className="p-0.5 rounded hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer">
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <button type="button" onClick={() => setWeekOffset(0)} title="This week" className="px-1 tabular-nums cursor-pointer">
            {rangeLabel}
          </button>
          <button type="button" onClick={() => setWeekOffset((o) => o + 1)} aria-label="Next week" className="p-0.5 rounded hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer">
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
        <div className="flex items-end gap-3.5">
          {r.week.map((d, i) => {
            const isToday = d.date === today;
            const h = d.minutes > 0 ? Math.max(8, Math.round((d.minutes / max) * 72)) : 0;
            const label = new Date(d.date + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
            return (
              <div
                key={d.date}
                className="relative flex flex-col items-center gap-1.5"
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(null)}
              >
                {hover === i && (
                  <Tip
                    text={`${label} - ${d.done} done - ${fmtMin(d.minutes)}`}
                    sub={d.noDuration > 0 ? `(${d.noDuration} without duration)` : undefined}
                  />
                )}
                <div className="w-[14px] h-[76px] rounded-full bg-black/[0.05] dark:bg-white/10 flex items-end overflow-hidden">
                  <div className="w-full rounded-full" style={{ height: h, background: isToday ? MIND : '#0A84FF' }} />
                </div>
                <span className={`text-[12px] ${isToday ? 'font-bold' : 'text-[#6E6E73] dark:text-[#A1A1A6]'}`} style={isToday ? { color: MIND } : undefined}>
                  {DAY_LABELS[i]}
                </span>
                <span className="w-1 h-1 rounded-full" style={{ background: isToday ? MIND : 'transparent' }} />
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
