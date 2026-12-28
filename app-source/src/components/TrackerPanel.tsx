import { completionDate } from '../lib/timeUse';
import React, { useState } from 'react';
import { ChevronLeft, ChevronRight, Flame, Minus, Plus, Settings2, Trash2 } from '../lib/icons';
import { useToday } from '../lib/useToday';
import { useApp } from '../context/AppContext';
import { formatLocalDate } from '../lib/streak';
import { TAG_COLORS } from '../lib/mindTags';
import { addCount, addEntry, removeEntry, addTracker, countOn, deleteTracker, setSkip, streak, onVacation, isOnVacationNow, setVacation, weeklyGoal, updateTracker, useTrackers, weekDates, weekTotal, Tracker } from '../lib/trackers';

const DAY = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

const Card: React.FC<{ t: Tracker; date: string; today: string; onPick: (d: string) => void }> = ({ t, date, today, onPick }) => {
  const s = useTrackers();
  const [note, setNote] = useState('');
  const [all, setAll] = useState(false);
  const weekSet = new Set(weekDates(date));
  const entries = (s.entries[t.id] || []).filter((e) => (all ? weekSet.has(e.date) : e.date === date));
  const [edit, setEdit] = useState(false);
  // done tasks in the project with the same name count too (a "Swimming" task in Sport adds 1 to Sport)
  const { tasks, categories } = useApp();
  const catIds = new Set(categories.filter((c) => c.name.trim().toLowerCase() === t.name.trim().toLowerCase()).map((c) => c.id));
  const doneDay = (x: (typeof tasks)[number]) => completionDate(x);
  const fromTasks = (d: string) => (catIds.size ? tasks.filter((x) => x.completed && x.itemType !== 'habit' && catIds.has(x.categoryId) && doneDay(x) === d).length : 0);
  const manual = countOn(s, t.id, date);
  const n = manual + fromTasks(date);
  const skipped = (s.skips[t.id] || []).includes(date);
  const wk = weekTotal(s, t.id, date) + weekDates(date).reduce((m, d) => m + fromTasks(d), 0);
  const k = streak(s, t.id, today);
  const week = weekDates(date);
  const maxDay = Math.max(1, ...week.map((d) => countOn(s, t.id, d) + fromTasks(d)));
  const goal = weeklyGoal(t, date);
  const vac = isOnVacationNow(t);
  const goalMet = goal > 0 && wk >= goal;
  const behind = t.weekly === 0 || wk < goal;

  return (
    <div className="group relative">
      <div className="flex items-end gap-3">
        <h3 className="text-[26px] font-bold tracking-tight leading-none text-[var(--text-primary)]">{t.name}</h3>
        <span className="text-[26px] font-bold leading-none tabular-nums" style={{ color: vac ? '#8E8E93' : t.color }} title="This week">
          {wk}
          {goal > 0 && <span className="opacity-60">/{goal}</span>}
        </span>
        {k > 0 && (
          <span className="inline-flex items-center gap-0.5 text-[12px] text-[#8E8E93] tabular-nums mb-0.5" title={`${k}-day streak${vac ? ' (paused)' : ''}`}>
            <Flame className="w-3.5 h-3.5" style={{ color: vac ? '#8E8E93' : t.color }} />
            {k}
          </span>
        )}
        <div className="ml-auto flex items-center gap-2 mb-0.5">
          <button type="button" onClick={() => setEdit((e) => !e)} aria-label={`Edit ${t.name}`} className="p-1 rounded text-[#8E8E93] opacity-0 group-hover:opacity-100 hover:text-[var(--text-primary)] cursor-pointer">
            <Settings2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className={`mt-4 flex items-center gap-3 ${vac ? 'opacity-60' : ''}`}>
        <button type="button" onClick={() => addCount(t.id, date, -1)} disabled={manual === 0} aria-label="Minus one" className="w-7 h-7 rounded-full bg-black/[0.06] dark:bg-white/10 flex items-center justify-center text-[var(--text-primary)] disabled:opacity-30 cursor-pointer">
          <Minus className="w-3.5 h-3.5" />
        </button>
        <span className="text-[13px] text-[var(--text-secondary)] tabular-nums min-w-[64px] text-center">
          {date === today ? 'today' : new Date(date + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short' })} <b className="text-[var(--text-primary)]">{n}</b>
        </span>
        <button type="button" onClick={() => addCount(t.id, date, 1)} aria-label="Plus one" className="w-7 h-7 rounded-full flex items-center justify-center text-white cursor-pointer" style={{ backgroundColor: t.color }}>
          <Plus className="w-3.5 h-3.5" />
        </button>
      </div>

      {goal > 0 && (
        <div className="mt-3 h-1.5 rounded-full bg-black/[0.06] dark:bg-white/10 overflow-hidden">
          <div className="h-full rounded-full transition-all" style={{ width: `${Math.min(100, (wk / goal) * 100)}%`, backgroundColor: vac ? '#8E8E93' : t.color }} />
        </div>
      )}

      <div className="mt-3 flex items-end gap-1.5">
        {week.map((d, i) => {
          const c = countOn(s, t.id, d) + fromTasks(d);
          return (
            <button
              key={d}
              type="button"
              disabled={d > today}
              onClick={() => onPick(d)}
              className="flex flex-col items-center gap-1 cursor-pointer disabled:cursor-default"
              title={d > today ? undefined : `${new Date(d + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' })}: ${c}. Click to count on this day`}
            >
              <div className="w-3.5 h-8 rounded-full bg-black/[0.05] dark:bg-white/10 flex items-end overflow-hidden" style={onVacation(t, d) ? { backgroundColor: t.color + '26' } : undefined} title={onVacation(t, d) ? 'Vacation' : undefined}>
                <div className="w-full rounded-full" style={{ height: c ? Math.max(5, (c / maxDay) * 32) : 0, backgroundColor: t.color }} />
              </div>
              <span className={`text-[10px] ${d === date ? 'font-bold text-[var(--text-primary)]' : 'text-[#8E8E93]'}`}>{DAY[i]}</span>
              <span className="w-1 h-1 rounded-full" style={{ backgroundColor: d === date ? t.color : 'transparent' }} />
            </button>
          );
        })}
      </div>

      {!vac && n === 0 && !skipped && behind && date === today && (
        <div className="mt-3 flex items-center gap-2">
          <span className="text-[12px] text-[var(--text-secondary)] flex-1 min-w-0">{t.question}</span>
          <button type="button" onClick={() => addCount(t.id, date, 1)} className="px-2.5 py-1 rounded-full text-[11px] font-medium text-white cursor-pointer" style={{ backgroundColor: t.color }}>
            Yes
          </button>
          <button type="button" onClick={() => setSkip(t.id, date, true)} className="px-2.5 py-1 rounded-full text-[11px] font-medium bg-black/[0.06] dark:bg-white/10 text-[var(--text-primary)] cursor-pointer">
            Not today
          </button>
        </div>
      )}

      {edit && (
        <div className="mt-3 pt-3 border-t border-[rgba(60,60,67,0.10)] dark:border-white/10 space-y-2 text-[12px]">
          <div className="flex items-center gap-2">
            <input type="color" value={/^#[0-9a-fA-F]{6}$/.test(t.color) ? t.color : '#0A84FF'} onChange={(e) => updateTracker(t.id, { color: e.target.value })} aria-label="Color" className="w-6 h-6 rounded-full p-0 border-0 bg-transparent cursor-pointer" />
            <div className="flex gap-1">
              {TAG_COLORS.slice(0, 8).map((c) => (
                <button key={c} type="button" onClick={() => updateTracker(t.id, { color: c })} aria-label={c} className="w-4 h-4 rounded-full cursor-pointer" style={{ backgroundColor: c }} />
              ))}
            </div>
          </div>
          <input defaultValue={t.name} maxLength={20} onBlur={(e) => e.target.value.trim() && updateTracker(t.id, { name: e.target.value.trim() })} className="w-full px-2.5 py-1.5 rounded-xl bg-white/70 dark:bg-black/20 border border-[rgba(60,60,67,0.12)] dark:border-white/10 focus:outline-none" />
          <div className="grid grid-cols-2 gap-2">
            <label className="text-[#8E8E93]">
              Goal per week
              <input type="number" min={0} max={300} defaultValue={t.weekly} onBlur={(e) => updateTracker(t.id, { weekly: Math.max(0, Math.min(300, parseInt(e.target.value, 10) || 0)) })} className="mt-0.5 w-full px-2 py-1 rounded-lg bg-white/70 dark:bg-black/20 border border-[rgba(60,60,67,0.12)] dark:border-white/10 text-[var(--text-primary)] focus:outline-none" />
            </label>
            <label className="text-[#8E8E93]">
              Remind at
              <input type="time" defaultValue={t.remindAt} onBlur={(e) => updateTracker(t.id, { remindAt: e.target.value })} className="mt-0.5 w-full px-2 py-1 rounded-lg bg-white/70 dark:bg-black/20 border border-[rgba(60,60,67,0.12)] dark:border-white/10 text-[var(--text-primary)] focus:outline-none" />
            </label>
          </div>
          <button
            type="button"
            onClick={() => window.confirm(`Delete the tracker "${t.name}" and its counts?`) && deleteTracker(t.id)}
            className="inline-flex items-center gap-1 text-[11px] text-[#8E8E93] hover:text-red-500 cursor-pointer"
          >
            <Trash2 className="w-3 h-3" /> Delete tracker
          </button>
        </div>
      )}
    </div>
  );
};

/** Daily counters (jobs, sport, anything). Counts show as colored numbered markers on the Calendar. */
export const TrackerPanel: React.FC = () => {
  const s = useTrackers();
  const today = useToday();
  const [picked, setPicked] = useState<string | null>(null); // null = follow today, also after midnight
  const date = picked ?? today;
  const [name, setName] = useState('');
  const [adding, setAdding] = useState(false);
  const shiftDay = (n: number) => {
    const d = new Date(date + 'T12:00:00');
    d.setDate(d.getDate() + n);
    const next = formatLocalDate(d);
    if (next <= today) setPicked(next === today ? null : next);
  };

  return (
    <div className="px-1 pt-2">
      <div className="flex items-center gap-2 mb-2">
        <h3 className="text-sm font-semibold text-[var(--text-primary)]">Habits</h3>
        <div className="flex items-center gap-1 text-[11px] text-[#8E8E93]">
          <button type="button" onClick={() => shiftDay(-1)} aria-label="Previous day" className="p-0.5 rounded hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer">
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <button type="button" onClick={() => setPicked(null)} className="tabular-nums cursor-pointer min-w-[56px] text-center">
            {date === today ? 'Today' : new Date(date + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}
          </button>
          <button type="button" onClick={() => shiftDay(1)} disabled={date >= today} aria-label="Next day" className="p-0.5 rounded hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-30 cursor-pointer">
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
        <div className="ml-auto">
          {adding ? (
            <span className="inline-flex items-center gap-1.5">
              <input
                autoFocus
                value={name}
                maxLength={20}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && name.trim()) {
                    addTracker(name, TAG_COLORS[s.trackers.length % TAG_COLORS.length]);
                    setName('');
                    setAdding(false);
                  } else if (e.key === 'Escape') {
                    setAdding(false);
                    setName('');
                  }
                }}
                placeholder=""
                className="w-28 px-2.5 py-1 rounded-full text-[12px] bg-white/70 dark:bg-black/20 border border-[rgba(60,60,67,0.12)] dark:border-white/10 focus:outline-none"
              />
            </span>
          ) : (
            <button type="button" onClick={() => setAdding(true)} aria-label="Add tracker" className="p-1 rounded-full bg-black/[0.06] dark:bg-white/10 text-[var(--text-primary)] cursor-pointer">
              <Plus className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
      <div className="grid sm:grid-cols-2 gap-x-12 gap-y-10 mt-4">
        {s.trackers.map((t) => (
          <Card key={t.id} t={t} date={date} today={today} onPick={(d) => setPicked(d === today ? null : d)} />
        ))}
      </div>
    </div>
  );
};
