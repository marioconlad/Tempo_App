import React, { useMemo, useState } from 'react';
import { isArchived } from '../lib/archive';
import { CalendarRange } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { getEuropeBerlinDateTime } from '../agent/snapshot';
import { PlanOptions } from '../agent/validator';

interface Props {
  disabled?: boolean;
  onSubmit: (request: string, options: PlanOptions) => void;
}

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function addDays(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

function nextMonday(todayIso: string): string {
  const [y, m, d] = todayIso.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 Sun
  const delta = dow === 1 ? 0 : (8 - dow) % 7 || 7;
  return addDays(todayIso, delta);
}

function labelOf(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return `${DAY_NAMES[dt.getUTCDay()]} ${d}/${m}`;
}

export const WeekPlanPanel: React.FC<Props> = ({ disabled, onSubmit }) => {
  const { categories } = useApp();
  const today = getEuropeBerlinDateTime().date;

  const [weekStart, setWeekStart] = useState(nextMonday(today));
  const [topics, setTopics] = useState('');
  const [totalHours, setTotalHours] = useState('');
  const [maxPerDay, setMaxPerDay] = useState('');
  const [daysOff, setDaysOff] = useState<Set<string>>(new Set());
  const [prefs, setPrefs] = useState('');
  const [categoryId, setCategoryId] = useState('');

  const weekDates = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)), [weekStart]);
  const cat = categoryId || categories[0]?.id || '';

  const topicLines = topics.split('\n').map((l) => l.trim()).filter(Boolean);
  const canSubmit = !disabled && topicLines.length > 0 && Boolean(weekStart) && (totalHours || maxPerDay || /\d\s*h/i.test(topics));

  const submit = () => {
    const off = weekDates.filter((d) => daysOff.has(d));
    const workingDays = Math.max(1, 7 - off.length);
    let dailyLimitMinutes: number | undefined;
    if (maxPerDay && Number(maxPerDay) > 0) dailyLimitMinutes = Math.round(Number(maxPerDay) * 60);
    else if (totalHours && Number(totalHours) > 0) dailyLimitMinutes = Math.ceil((Number(totalHours) * 60) / workingDays);

    const request = [
      'week_plan',
      `week_start: ${weekStart} (7 days, ${weekDates[0]} to ${weekDates[6]})`,
      'topics (one per line, optional hours):',
      ...topicLines.map((t) => `- ${t}`),
      `total_study_hours_for_week: ${totalHours || 'not given'}`,
      `max_hours_per_day: ${maxPerDay || 'not given'}`,
      `days_off: ${off.length ? off.join(', ') : 'none'}`,
      `daily_limit_minutes_enforced_by_app: ${dailyLimitMinutes ?? 'none'}`,
      `preferences: ${prefs.trim() || 'none'}`,
      `category_id: ${cat}`,
    ].join('\n');

    onSubmit(request, { dailyLimitMinutes, daysOff: off });
  };

  const inputCls =
    'px-2 py-1.5 text-xs rounded-lg bg-white/70 dark:bg-black/20 border border-[rgba(60,60,67,0.15)] dark:border-white/10 text-[#1C1C1E] dark:text-[#F5F5F7] focus:outline-none focus:border-[#0A84FF]';
  const labelCls = 'text-[11px] text-[#6E6E73] dark:text-[#A1A1A6]';

  return (
    <div className="p-4 rounded-2xl apple-subpanel space-y-3">
      <div className="flex items-center gap-2">
        <CalendarRange className="w-4 h-4 text-[#0A84FF]" />
        <h2 className="text-xs font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">Plan my week</h2>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1">
          <label className={labelCls}>Week start</label>
          <input type="date" value={weekStart} onChange={(e) => { setWeekStart(e.target.value); setDaysOff(new Set()); }} className={`${inputCls} w-full`} />
        </div>
        <div className="space-y-1">
          <label className={labelCls}>Category for study blocks</label>
          <select value={cat} onChange={(e) => setCategoryId(e.target.value)} className={`${inputCls} w-full`}>
            {categories.filter((c) => !isArchived('cat:' + c.id)).map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <label className={labelCls}>Total study hours (week)</label>
          <input type="number" min="0" step="0.5" value={totalHours} onChange={(e) => setTotalHours(e.target.value)} className={`${inputCls} w-full`} />
        </div>
        <div className="space-y-1">
          <label className={labelCls}>or max hours per day</label>
          <input type="number" min="0" step="0.5" value={maxPerDay} onChange={(e) => setMaxPerDay(e.target.value)} className={`${inputCls} w-full`} />
        </div>
      </div>

      <div className="space-y-1">
        <label className={labelCls}>Topics, one per line, hours optional (e.g. "Operations strategy, 4h")</label>
        <textarea rows={4} value={topics} onChange={(e) => setTopics(e.target.value)} className={`${inputCls} w-full resize-none`} />
      </div>

      <div className="space-y-1">
        <label className={labelCls}>Days off (no study)</label>
        <div className="flex flex-wrap gap-2">
          {weekDates.map((d) => (
            <label key={d} className="flex items-center gap-1 text-[11px] text-[#1C1C1E] dark:text-[#F5F5F7]">
              <input
                type="checkbox"
                checked={daysOff.has(d)}
                onChange={(e) => {
                  const next = new Set(daysOff);
                  e.target.checked ? next.add(d) : next.delete(d);
                  setDaysOff(next);
                }}
              />
              {labelOf(d)}
            </label>
          ))}
        </div>
      </div>

      <div className="space-y-1">
        <label className={labelCls}>Preferences (free text)</label>
        <input value={prefs} onChange={(e) => setPrefs(e.target.value)} className={`${inputCls} w-full`} />
      </div>

      <button
        type="button"
        onClick={submit}
        disabled={!canSubmit}
        className="px-4 py-2 rounded-xl bg-[#0A84FF] text-white text-xs font-semibold hover:bg-[#0071E3] transition cursor-pointer disabled:opacity-50"
      >
        Plan my week
      </button>
    </div>
  );
};
