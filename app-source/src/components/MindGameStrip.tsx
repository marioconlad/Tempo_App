import { completionDate } from '../lib/timeUse';
import { useTrackers, wellbeingTickDates, mindLogDates } from '../lib/trackers';
import React, { useEffect, useState, useMemo } from 'react';
import { Flame, Award, Zap } from '../lib/icons';
import { useApp } from '../context/AppContext';
import { computeMindGame, MIND_GRADIENT, MIND_PINK } from '../lib/mindGame';
import { formatLocalDate } from '../lib/streak';

/** Level, points, streak and badges for the Mind tab. */
export const MindGameStrip: React.FC = () => {
  const { tasks, mentalCheckIns, burnsEntries, effortLogs } = useApp() as any;
  const [tick, setTick] = useState(0);
  const today = formatLocalDate(new Date());

  useEffect(() => {
    const f = () => setTick((n) => n + 1);
    window.addEventListener('tempo-notes-changed', f);
    window.addEventListener('focus', f);
    const id = window.setInterval(f, 4000);
    return () => {
      window.removeEventListener('tempo-notes-changed', f);
      window.removeEventListener('focus', f);
      window.clearInterval(id);
    };
  }, []);

  const trkState = useTrackers();
  const doneDates = useMemo(
    () => [...tasks.filter((t: any) => t.wellbeing && t.completed).map((t: any) => completionDate(t)), ...wellbeingTickDates(trkState), ...mindLogDates(effortLogs || [], tasks)],
    [tasks, trkState, effortLogs]
  );
  const g = useMemo(() => computeMindGame(today, doneDates), [today, doneDates, tick, mentalCheckIns, burnsEntries]);
  const earned = g.badges.filter((b) => b.earned);

  return (
    <div className="pb-6 space-y-3">
      <div className="flex flex-wrap items-end gap-x-8 gap-y-2">
        <span className="text-[24px] font-bold tracking-tight leading-none" style={{ color: MIND_PINK }}>
          Level {g.level}
        </span>
        <div className="flex-1 min-w-[180px] max-w-[360px] pb-1">
          <div className="h-1.5 rounded-full bg-black/[0.07] dark:bg-white/10 overflow-hidden">
            <div className="h-full rounded-full transition-all duration-700" style={{ width: `${Math.max(3, g.levelPct)}%`, background: MIND_PINK }} />
          </div>
        </div>
        <div className="flex items-center gap-6 text-[15px] pb-0.5">
          <span className="flex items-center gap-1.5" title="Days in a row">
            <span className="text-[17px] leading-none">🔥</span>
            <b className="text-[var(--text-primary)]">{g.streak}</b>
            <span className="text-[#8E8E93] text-[13px]">streak</span>
          </span>
          <span className="flex items-center gap-1.5" title="Points today">
            <span className="text-[17px] leading-none">⚡</span>
            <b className="text-[var(--text-primary)]">{g.todayXp}</b>
            <span className="text-[#8E8E93] text-[13px]">today</span>
          </span>
          <span className="flex items-center gap-1.5" title="Points in total">
            <span className="text-[17px] leading-none">🏅</span>
            <b className="text-[var(--text-primary)]">{g.xp}</b>
            <span className="text-[#8E8E93] text-[13px]">total</span>
          </span>
        </div>
      </div>
      {earned.length === 0 && <span className="sr-only">No badges yet</span>}
    </div>
  );
};
