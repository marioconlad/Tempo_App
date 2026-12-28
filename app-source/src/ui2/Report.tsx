import React from 'react';
import { useLive } from './live';
import { useApp } from '../context/AppContext';
import { useToday } from '../lib/useToday';
import { dayMinutes, fmtMin } from '../lib/timeUse';
import { addDays, mondayOf } from './util';
import { shownTrackers, useTrackers, weekTotal, weeklyGoal, streak } from '../lib/trackers';

const Line: React.FC<{ vals: number[]; labels: string[]; fmt: (n: number) => string; showVals?: boolean }> = ({ vals, labels, fmt, showVals }) => {
  const W = 760, H = 150, L = 36;
  const max = Math.max(60, ...vals);
  const x = (i: number) => L + (vals.length > 1 ? (i * (W - L - 10)) / (vals.length - 1) : 0);
  const y = (v: number) => H - (v / max) * (H - 10) - 4;
  const pts = vals.map((v, i) => `${x(i)},${y(v)}`).join(' ');
  return (
    <svg viewBox={`0 0 ${W} ${H + (showVals ? 40 : 22)}`} className="w-full" style={{ maxHeight: 210 }}>
      {[0, 0.5, 1].map((f) => (
        <g key={f}>
          <line x1={L} x2={W} y1={y(max * f)} y2={y(max * f)} stroke="currentColor" strokeOpacity=".12" />
          <text x={0} y={y(max * f) + 4} fontSize="10" fill="#8E8E93">{fmt(max * f)}</text>
        </g>
      ))}
      <polyline points={pts} fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
      {labels.map((l, i) => <text key={i} x={x(i)} y={H + 16} fontSize="10" textAnchor="middle" fill="#8E8E93">{l}</text>)}
      {showVals && vals.map((v, i) => <text key={'v' + i} x={x(i)} y={H + 34} fontSize="11" textAnchor="middle" fill="currentColor">{fmt(v)}</text>)}
    </svg>
  );
};

export const Report: React.FC<{ scope: string }> = ({ scope }) => {
  const { isMenCategory, tasks: allTasks, categories: allCats, effortLogs: allLogs } = useApp();
  const [withArch, setWithArch] = React.useState(false);
  const { tasks, categories, effortLogs, hidden } = useLive();
  const today = useToday();
  const trk = useTrackers();
  const skip = (t: { categoryId: string }) => isMenCategory(t.categoryId) || (!!scope && t.categoryId !== scope);
  const logs = effortLogs.filter((l) => !isMenCategory(l.categoryId) && (!scope || l.categoryId === scope));
  const mon = mondayOf(today);
  const week = Array.from({ length: 7 }, (_, i) => addDays(mon, i));
  const perDay = week.map((d) => dayMinutes(d, tasks as any, logs as any, skip as any).minutes);
  const weeks = Array.from({ length: 8 }, (_, i) => addDays(mon, (i - 7) * 7));
  const perWeek = weeks.map((w) => Array.from({ length: 7 }, (_, i) => dayMinutes(addDays(w, i), tasks as any, logs as any, skip as any).minutes).reduce((a, b) => a + b, 0));
  const done = tasks.filter((t) => t.completed && !skip(t)).length;
  const open = tasks.filter((t) => !t.completed && !skip(t)).length;
  const weekDone = tasks.filter((t) => t.completed && !skip(t) && t.completedAt && String(t.completedAt).slice(0, 10) >= mon).length;
  const pCats = withArch ? allCats : categories;
  const pTasks = withArch ? allTasks : tasks;
  const pLogs = withArch ? allLogs.filter((l) => !isMenCategory(l.categoryId) && (!scope || l.categoryId === scope)) : logs;
  const archivedIds = new Set(allCats.filter((c) => !categories.some((x) => x.id === c.id)).map((c) => c.id));
  const perProj = pCats
    .filter((c) => !isMenCategory(c.id) && (!scope || c.id === scope))
    .map((c) => {
      const m = Array.from({ length: 56 }, (_, i) => addDays(today, -i)).reduce((n, d) => n + dayMinutes(d, pTasks.filter((t) => t.categoryId === c.id) as any, pLogs.filter((l) => l.categoryId === c.id) as any).minutes, 0);
      return { c, m };
    })
    .filter((p) => p.m > 0)
    .sort((a, b) => b.m - a.m);
  const maxP = Math.max(1, ...perProj.map((p) => p.m));
  const wd = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short' });

  return (
    <div className="h-full overflow-y-auto px-10 pb-20">
      <div className="flex gap-16 pt-6">
        {[[fmtMin(perDay.reduce((a, b) => a + b, 0)), 'this week'], [String(weekDone), 'done this week'], [String(done), 'done in total'], [String(open), 'open']].map(([n, l]) => (
          <div key={l}><div className="num">{n}</div><div className="mute text-[13px] mt-1">{l}</div></div>
        ))}
      </div>
      <h2 className="h2">Time per day</h2>
      <div className="pt-3"><Line vals={perDay} labels={week.map(wd)} fmt={fmtMin} /></div>
      <h2 className="h2">Time per week</h2>
      <div className="pt-3"><Line vals={perWeek} labels={weeks.map((w) => new Date(w + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }))} fmt={fmtMin} showVals />
      </div>
      <h2 className="h2 flex items-center">Time per project <span className="mute font-normal text-[12px] ml-2">last 8 weeks</span>
        <span className="ml-auto flex items-center gap-2 text-[12px] font-normal mute cursor-pointer" onClick={() => setWithArch((v) => !v)}>Archived
          <span role="switch" aria-checked={withArch} className="relative inline-block w-[38px] h-[22px] rounded-full transition-colors" style={{ background: withArch ? '#34C759' : 'rgba(120,120,128,.32)' }}><span className="absolute top-[2px] w-[18px] h-[18px] rounded-full bg-white shadow transition-all" style={{ left: withArch ? 18 : 2 }} /></span>
        </span></h2>
      {perProj.length === 0 && <div className="mute text-[13px] py-4">No time logged yet.</div>}
      {perProj.map(({ c, m }) => (
        <div key={c.id} className="rowl flex items-center gap-3 h-9 text-[14px]">
          <span className="u2-dot" style={{ background: c.color }} />
          <span className="w-40 truncate">{c.name}{archivedIds.has(c.id) && <span className="mute text-[11px] ml-1.5">archived</span>}</span>
          <div className="flex-1 h-[6px] rounded-[2px] bg-[var(--u2-hover)]"><div className="h-full rounded-[2px] bg-[#8E8E93]" style={{ width: `${(m / maxP) * 100}%` }} /></div>
          <span className="w-14 text-right mute text-[13px]">{fmtMin(m)}</span>
        </div>
      ))}
      <h2 className="h2">Repeating items <span className="mute font-normal text-[12px]">ticks per week, last 8 weeks</span></h2>
      {shownTrackers(trk).length === 0 && <div className="mute text-[13px] py-4">No repeating items yet. Add one on Home with +.</div>}
      {shownTrackers(trk).filter((t) => !(t.categoryId && hidden.has(t.categoryId))).map((t) => {
        const ws = Array.from({ length: 8 }, (_, i) => addDays(mon, (i - 7) * 7));
        const vals = ws.map((w) => weekTotal(trk, t.id, w));
        const mx = Math.max(1, weeklyGoal(t, today), ...vals);
        return (
          <div key={t.id} className="rowl flex items-center gap-3 h-10 text-[14px]">
            <span className="u2-dot" style={{ background: t.color }} />
            <span className="w-40 truncate">{t.name}</span>
            <div className="flex items-end gap-[3px] h-6 flex-1">{vals.map((v, i) => <div key={i} title={`${v}`} className="w-3 rounded-[1px] bg-[#8E8E93]" style={{ height: `${Math.max(2, (v / mx) * 100)}%`, opacity: i === 7 ? 1 : 0.5 }} />)}</div>
            <span className="w-24 text-right text-[13px]">{weekTotal(trk, t.id, today)}{weeklyGoal(t, today) ? ` / ${weeklyGoal(t, today)}` : ''} this week</span>
            <span className="w-20 text-right mute text-[13px]">{streak(trk, t.id, today)} day streak</span>
          </div>
        );
      })}
    </div>
  );
};
