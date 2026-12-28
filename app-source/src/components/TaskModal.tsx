import { makeUnits, useUnitToggle } from '../ui2/units';
import { saveHabit, loadTrackers, updateTracker } from '../lib/trackers';
import type { TaskUnit } from '../types';
import React, { useState, useEffect, useRef } from 'react';
import { X, Calendar, Clock, Bell, Target, HelpCircle, AlertCircle, Link as LinkIcon, Brain } from '../lib/icons';
import { useApp, isMenCategory } from '../context/AppContext';
import { ItemType, Priority, TaskStatus } from '../types';

export const TaskModal: React.FC = () => {
  const {
    modalState,
    closeTaskModal,
    categories,
    displayCategories,
    addTask,
    updateTask,
    openGuideModal,
    effortLogs,
    addEffortLog,
    tasks,
  } = useApp();

  const {
    isTaskOpen,
    editingTask,
    defaultCategory,
    defaultType,
    defaultStatus,
    defaultDueDate,
    defaultDueTime,
  } = modalState;

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const agentMark = useRef('');
  const [link, setLink] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [itemType, setItemType] = useState<ItemType>('reminder');
  const [status, setStatus] = useState<TaskStatus>('todo');
  const [priority, setPriority] = useState<Priority>('medium');
  const [dueDate, setDueDate] = useState('');
  const [dueTime, setDueTime] = useState('');
  const [duration, setDuration] = useState<string>('');
  const [totalH, setTotalH] = useState<string>('');
  const [draft, setDraft] = useState<TaskUnit[]>([]);
  const [weekdays, setWeekdays] = useState(true);
  const tick = useUnitToggle();
  const [targetValue, setTargetValue] = useState<string>('');
  const [currentValue, setCurrentValue] = useState<string>('0');
  const [unit, setUnit] = useState('');
  const [reminderEnabled, setReminderEnabled] = useState(false);
  const [wellbeing, setWellbeing] = useState(false);
  const [onCounter, setOnCounter] = useState(false);
  // a weekly-counter row opened for editing: the same window, with the fields that make no sense for a row left out
  const counterId = editingTask && String(editingTask.id).startsWith('counter:') ? String(editingTask.id).slice(8) : '';
  const counter = !!counterId;

  // Form reset: completely empty defaults for date, time, duration
  const resetFormToDefaults = () => {
    setTitle('');
    setDescription(''); agentMark.current = '';
    setLink('');
    setCategoryId(defaultCategory || displayCategories[0]?.id || '');
    // Only 'reminder' or 'goal'
    setItemType(defaultType === ('habit' as any) ? 'reminder' : (defaultType || 'reminder'));
    setStatus(defaultStatus || 'todo');
    setPriority('medium');
    setDueDate(defaultDueDate || '');
    setDueTime(defaultDueTime || '');
    setDuration('');
    setTotalH('');
    setDraft([]);
    setTargetValue('');
    setCurrentValue('0');
    setUnit('');
    setReminderEnabled(false);
    setWellbeing(false);
  };

  useEffect(() => {
    if (!isTaskOpen) return;

    if (editingTask) {
      setOnCounter(counter ? !loadTrackers().trackers.find((t) => t.id === counterId)?.hidden : false);
      setTitle(editingTask.title);
      { const raw = editingTask.description || ''; const m = raw.match(/^\s*Created by agent\s*(\(run:[^)]*\))?/i); agentMark.current = m ? m[0].trim() : ''; setDescription(m ? raw.slice(m[0].length).replace(/^[\s:,.;-]+/, '') : raw); }
      setLink(editingTask.link || '');
      setCategoryId(editingTask.categoryId);
      setItemType((editingTask.itemType as any) === 'habit' ? 'reminder' : editingTask.itemType);
      setStatus(editingTask.status);
      setPriority(editingTask.priority || 'medium');
      setDueDate(editingTask.dueDate || '');
      setDueTime(editingTask.dueTime || '');
      setDuration(editingTask.duration ? String(editingTask.duration) : '');
      setTotalH(editingTask.totalMinutes ? String(+(editingTask.totalMinutes / 60).toFixed(2)) : '');
      setDraft(editingTask.units ? editingTask.units.map((u) => ({ ...u })) : []);
      setTargetValue(editingTask.targetValue ? String(editingTask.targetValue) : '');
      setCurrentValue(editingTask.currentValue ? String(editingTask.currentValue) : '0');
      setUnit(editingTask.unit || '');
      // Only keep reminder enabled if both dueDate and dueTime exist
      const hasBoth = Boolean(editingTask.dueDate && editingTask.dueTime);
      setReminderEnabled(hasBoth ? Boolean(editingTask.reminderEnabled) : false);
      setWellbeing(Boolean(editingTask.wellbeing));
    } else {
      resetFormToDefaults();
      setOnCounter(Boolean((window as any).__tempoCounterNew));
      (window as any).__tempoCounterNew = false;
    }
  }, [
    isTaskOpen,
    editingTask,
    defaultCategory,
    defaultType,
    defaultStatus,
    defaultDueDate,
    defaultDueTime,
    displayCategories,
  ]);

  // When date is cleared, clear time and disable push notification
  const handleDateChange = (val: string) => {
    setDueDate(val);
    if (!val) {
      setDueTime('');
      setReminderEnabled(false);
    }
  };

  const todayLocal = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const nowLocal = () => {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  };

  const handleTimeChange = (val: string) => {
    setDueTime(val);
    if (!val) {
      setReminderEnabled(false);
    }
  };

  const hasDateTime = Boolean(dueDate && dueTime);

  if (!isTaskOpen) return null;

  // archived projects are not offered, except the one this item already belongs to
  const categoryOptions = categories.filter((c) => (displayCategories.some((d) => d.id === c.id)) || c.id === categoryId);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;

    const payload = {
      title: title.trim(),
      description: agentMark.current ? (agentMark.current + (description.trim() ? ' ' + description.trim() : '')) : description.trim(),
      link: link.trim() || undefined,
      categoryId: categoryId || displayCategories[0]?.id || categories[0]?.id,
      itemType: (itemType as any) === 'habit' ? 'reminder' : itemType,
      status: (editingTask && tasks.find((x) => x.id === editingTask.id)?.completed !== !!editingTask.completed ? (tasks.find((x) => x.id === editingTask.id)?.completed ? 'completed' : 'todo') : status) as any,
      priority,
      dueDate: (draft.length >= 2 && draft.filter((u) => !u.done && u.date).map((u) => u.date!).sort()[0]) || dueDate || undefined, // undefined sends to Calendar Backlog (unscheduled)
      dueTime: dueDate && dueTime ? dueTime : undefined,
      duration: duration ? Number(duration) : undefined,
      totalMinutes: totalH && Number(totalH) > 0 ? Math.round(Number(totalH) * 60) : draft.length >= 2 ? draft.reduce((m, u) => m + u.minutes, 0) : undefined,
      // parts ticked inside this window are already saved on the task: keep their state
      units: draft.length >= 2 ? draft.map((u) => { const lv = editingTask ? tasks.find((x) => x.id === editingTask.id)?.units?.find((x) => x.id === u.id) : undefined; return lv ? { ...u, done: lv.done, ...(lv.logId ? { logId: lv.logId } : {}) } : u; }) : undefined,
      targetValue: targetValue ? Number(targetValue) : undefined,
      currentValue: currentValue ? Number(currentValue) : 0,
      unit: unit.trim() || undefined,
      reminderEnabled: hasDateTime ? reminderEnabled : false,
      wellbeing: Boolean(wellbeing),
    };

    if (counter) {
      const t = loadTrackers().trackers.find((x) => x.id === counterId);
      if (t) {
        const cat = categories.find((c) => c.id === payload.categoryId);
        saveHabit({ id: t.id, name: payload.title, color: cat?.color || t.color, remindAt: t.remindAt, days: t.days || [], every: t.every || 0, from: t.from, perWeek: !t.days?.length && !t.every && t.weekly > 0 && t.weekly < 7 ? t.weekly : 0, noGoal: !t.weekly, minutes: Number(duration) || 0, categoryId: payload.categoryId });
        updateTracker(t.id, { wellbeing: Boolean(wellbeing), notes: description.trim(), hidden: !onCounter });
      }
      resetFormToDefaults();
      closeTaskModal();
      return;
    }
    if (!editingTask && onCounter) {
      // a repeating item: lives in the weekly counter on Home and feeds Report, no single dated task
      const cat = categories.find((c) => c.id === payload.categoryId);
      saveHabit({ name: payload.title, color: cat?.color || '#8E8E93', remindAt: '', days: [], noGoal: true, minutes: Number(duration) || 0, categoryId: payload.categoryId });
      resetFormToDefaults();
      setOnCounter(false);
      closeTaskModal();
      return;
    }
    if (editingTask) {
      await updateTask(editingTask.id, payload);
    } else {
      await addTask(payload);
    }

    resetFormToDefaults();
    closeTaskModal();
  };

  return (
    <div className="tm fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm animate-fadeIn">
      <div className="w-full max-w-lg apple-panel rounded-2xl shadow-2xl border border-black/10 dark:border-white/10 overflow-hidden flex flex-col max-h-[90vh]">
        
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[rgba(60,60,67,0.12)] dark:border-[rgba(255,255,255,0.1)]">
          <h3 className="text-sm font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
            {editingTask ? 'Edit Item' : 'New Item'}
          </h3>
          <button
            onClick={closeTaskModal}
            className="p-1 rounded-md text-[#6E6E73] hover:text-[#1C1C1E] dark:hover:text-[#F5F5F7] hover:bg-black/5 dark:hover:bg-white/10 transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-5 space-y-4 overflow-y-auto flex-1">
          
          {!counter && (<>
          {/* Segmented Type Picker: Reminder & Goal only (Habits removed) */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="block text-[11px] font-medium text-[#6E6E73] dark:text-[#A1A1A6]">
                Item Type
              </label>
              <button
                type="button"
                onClick={openGuideModal}
                className="text-[11px] font-medium text-[#0A84FF] hover:underline flex items-center gap-1 cursor-pointer transition"
              >
                <HelpCircle className="w-3 h-3" />
                <span>How to use Reminder & Goal?</span>
              </button>
            </div>
            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-black/5 dark:bg-white/10">
              {(['reminder', 'goal'] as ItemType[]).map((t) => (
                <button
                  type="button"
                  key={t}
                  onClick={() => setItemType(t)}
                  className={`py-1.5 rounded-lg text-xs font-medium capitalize transition cursor-pointer flex items-center justify-center gap-1.5 ${
                    itemType === t
                      ? 'bg-white dark:bg-white/20 text-[#1C1C1E] dark:text-[#F5F5F7] shadow-xs'
                      : 'text-[#6E6E73] dark:text-[#A1A1A6] hover:text-[#1C1C1E] dark:hover:text-[#F5F5F7]'
                  }`}
                >
                  {t === 'reminder' && <Bell className="w-3.5 h-3.5 text-[#0A84FF]" />}
                  {t === 'goal' && <Target className="w-3.5 h-3.5 text-emerald-500" />}
                  <span>{t}</span>
                </button>
              ))}
            </div>
          </div>

          </>)}

          {/* Title */}
          <div>
            <label className="block text-xs font-medium text-[#1C1C1E] dark:text-[#F5F5F7] mb-1">
              Title *
            </label>
            <input
              type="text"
              required
              placeholder=""
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-white/70 dark:bg-black/20 border border-[rgba(60,60,67,0.15)] dark:border-white/10 focus:border-[#0A84FF] focus:outline-none text-sm text-[#1C1C1E] dark:text-[#F5F5F7] transition"
            />
          </div>

          {/* Category & Status */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#1C1C1E] dark:text-[#F5F5F7] mb-1">
                Category
              </label>
              <select
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-white/70 dark:bg-black/20 border border-[rgba(60,60,67,0.15)] dark:border-white/10 focus:border-[#0A84FF] focus:outline-none text-sm text-[#1C1C1E] dark:text-[#F5F5F7] transition"
              >
                {categoryOptions.map((cat) => (
                  <option key={cat.id} value={cat.id} className="bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100">
                    {cat.name}
                  </option>
                ))}
              </select>
            </div>

            {!counter && (
            <div>
              <label className="block text-xs font-medium text-[#1C1C1E] dark:text-[#F5F5F7] mb-1">
                Kanban Status
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as TaskStatus)}
                className="w-full px-3 py-2 rounded-xl bg-white/70 dark:bg-black/20 border border-[rgba(60,60,67,0.15)] dark:border-white/10 focus:border-[#0A84FF] focus:outline-none text-sm text-[#1C1C1E] dark:text-[#F5F5F7] transition"
              >
                <option value="todo" className="bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100">To Do</option>
                <option value="in_progress" className="bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100">In Progress</option>
                <option value="completed" className="bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100">Completed</option>
              </select>
            </div>
            )}
          </div>

          {/* Goal-Specific Target Fields */}
          {itemType === 'goal' && (
            <div className="p-3.5 rounded-xl apple-subpanel space-y-3">
              <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 block">
                Goal Target Metrics
              </span>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[11px] font-medium text-[#6E6E73] dark:text-[#A1A1A6] mb-1">
                    Target Value
                  </label>
                  <input
                    type="number"
                    placeholder=""
                    value={targetValue}
                    onChange={(e) => setTargetValue(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-white/70 dark:bg-black/20 text-xs text-[#1C1C1E] dark:text-[#F5F5F7] border border-[rgba(60,60,67,0.15)] dark:border-white/10 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[#6E6E73] dark:text-[#A1A1A6] mb-1">
                    Current Progress
                  </label>
                  <input
                    type="number"
                    placeholder=""
                    value={currentValue}
                    onChange={(e) => setCurrentValue(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-white/70 dark:bg-black/20 text-xs text-[#1C1C1E] dark:text-[#F5F5F7] border border-[rgba(60,60,67,0.15)] dark:border-white/10 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[#6E6E73] dark:text-[#A1A1A6] mb-1">
                    Unit
                  </label>
                  <input
                    type="text"
                    placeholder=""
                    value={unit}
                    onChange={(e) => setUnit(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-white/70 dark:bg-black/20 text-xs text-[#1C1C1E] dark:text-[#F5F5F7] border border-[rgba(60,60,67,0.15)] dark:border-white/10 focus:outline-none"
                  />
                </div>
              </div>
            </div>
          )}

          {!counter && (<>
          {/* Dates & Times (Optional, empty by default) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-medium text-[#1C1C1E] dark:text-[#F5F5F7] flex items-center gap-1">
                  <Calendar className="w-3.5 h-3.5 text-[#0A84FF]" />
                  <span>Date (Optional)</span>
                </label>
                <span className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleDateChange(todayLocal())}
                    className="text-[11px] font-medium text-[#0A84FF] hover:underline cursor-pointer"
                  >
                    Today
                  </button>
                  {dueDate && (
                    <button
                      type="button"
                      onClick={() => handleDateChange('')}
                      className="text-[10px] text-red-500 hover:underline cursor-pointer"
                    >
                      Clear (to Backlog)
                    </button>
                  )}
                </span>
              </div>
              <input
                type="date"
                value={dueDate}
                onChange={(e) => handleDateChange(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-white/70 dark:bg-black/20 border border-[rgba(60,60,67,0.15)] dark:border-white/10 focus:border-[#0A84FF] focus:outline-none text-sm text-[#1C1C1E] dark:text-[#F5F5F7] transition"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-medium text-[#1C1C1E] dark:text-[#F5F5F7] flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5 text-[#0A84FF]" />
                  <span>Time (Optional)</span>
                </label>
                <span className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (!dueDate) setDueDate(todayLocal());
                      handleTimeChange(nowLocal());
                    }}
                    className="text-[11px] font-medium text-[#0A84FF] hover:underline cursor-pointer"
                  >
                    Now
                  </button>
                  {dueTime && (
                    <button
                      type="button"
                      onClick={() => handleTimeChange('')}
                      className="text-[10px] text-red-500 hover:underline cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </span>
              </div>
              <input
                type="time"
                disabled={!dueDate}
                value={dueTime}
                onChange={(e) => handleTimeChange(e.target.value)}
                className={`w-full px-3 py-2 rounded-xl bg-white/70 dark:bg-black/20 border border-[rgba(60,60,67,0.15)] dark:border-white/10 focus:border-[#0A84FF] focus:outline-none text-sm text-[#1C1C1E] dark:text-[#F5F5F7] transition ${
                  !dueDate ? 'opacity-40 cursor-not-allowed' : ''
                }`}
              />
            </div>
          </div>

          </>)}

          {/* Duration (Optional minutes) */}
          <div>
            <label className="block text-xs font-medium text-[#1C1C1E] dark:text-[#F5F5F7] mb-1">
              Duration (optional)
            </label>
            <div className="flex flex-wrap gap-1.5 mb-1.5">
              {[['15m', 15], ['30m', 30], ['1h', 60], ['2h', 120]].map(([lab, m]) => (
                <button
                  key={lab as string}
                  type="button"
                  onClick={() => setDuration(duration === String(m) ? '' : String(m))}
                  className={`px-2.5 py-1 rounded-full text-xs font-medium transition cursor-pointer ${
                    duration === String(m) ? 'bg-[#0A84FF] text-white' : 'bg-black/[0.05] dark:bg-white/10 text-[#1C1C1E] dark:text-[#F5F5F7]'
                  }`}
                >
                  {lab}
                </button>
              ))}
            </div>
            <input
              type="number"
              min="0"
              placeholder=""
              value={duration}
              onChange={(e) => setDuration(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-white/70 dark:bg-black/20 border border-[rgba(60,60,67,0.15)] dark:border-white/10 focus:border-[#0A84FF] focus:outline-none text-sm text-[#1C1C1E] dark:text-[#F5F5F7] transition"
            />
          </div>

          {!counter && (<>
          {/* Total work: one task, many sessions. Logged time counts down the rest */}
          <div>
            <label className="block text-xs font-medium text-[#1C1C1E] dark:text-[#F5F5F7] mb-1">
              Total work in hours (optional, for big tasks done in several sessions)
            </label>
            <input
              type="number"
              min="0"
              step="0.25"
              placeholder=""
              value={totalH}
              onChange={(e) => setTotalH(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-white/70 dark:bg-black/20 border border-[rgba(60,60,67,0.15)] dark:border-white/10 focus:border-[#0A84FF] focus:outline-none text-sm text-[#1C1C1E] dark:text-[#F5F5F7] transition"
            />
            {(() => {
              const baseMin = Number(totalH) > 0 ? Math.round(Number(totalH) * 60) : Number(duration) > 0 ? Number(duration) : 0;
              const startDay = dueDate || new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
              const isOff = (d: string) => { const w = new Date(d + 'T12:00:00').getDay(); return w === 0 || w === 6; };
              const nextDay = (d: string, skip: boolean) => { const x = new Date(d + 'T12:00:00'); do { x.setDate(x.getDate() + 1); } while (skip && (x.getDay() === 0 || x.getDay() === 6)); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
              const spread = (us: TaskUnit[], from: string, skip: boolean) => {
                let d = skip && isOff(from) ? nextDay(from, true) : from;
                return us.map((u) => { if (u.done) return u; const r = { ...u, date: d }; d = nextDay(d, skip); return r; });
              };
              const split = (n: number) => {
                if (!baseMin) return;
                if (n < 2) { setDraft([]); return; }
                setDraft(spread(makeUnits({ id: editingTask?.id || 'new' + Date.now(), units: draft }, baseMin, n), startDay, weekdays));
              };
              const f = (m: number) => (m < 60 ? `${m}min` : `${+(m / 60).toFixed(2)}h`);
              const live = editingTask ? tasks.find((x) => x.id === editingTask.id) : undefined;
              return (
                <div className="mt-3">
                  <div className="text-xs font-medium text-[#1C1C1E] dark:text-[#F5F5F7] mb-1">Break into parts {baseMin ? `(${f(baseMin)} in total)` : '(set a duration or total work first)'}</div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {[2, 3, 4, 5, 6, 8].map((n) => (
                      <button key={n} type="button" disabled={!baseMin} onClick={() => split(n)} className={`px-2.5 py-1 rounded-full text-xs font-medium transition cursor-pointer disabled:opacity-40 ${draft.length === n ? 'bg-[#0A84FF] text-white' : 'bg-black/[0.05] dark:bg-white/10 text-[#1C1C1E] dark:text-[#F5F5F7]'}`}>{n}</button>
                    ))}
                    <input type="number" min="2" max="40" disabled={!baseMin} placeholder="" value={draft.length && ![2, 3, 4, 5, 6, 8].includes(draft.length) ? draft.length : ''} onChange={(e) => split(Math.floor(Number(e.target.value) || 0))} className="w-16 px-2 py-1 rounded-lg bg-white/70 dark:bg-black/20 border border-[rgba(60,60,67,0.15)] dark:border-white/10 text-xs" />
                    {draft.length > 0 && <button type="button" onClick={() => setDraft([])} className="text-xs text-[#8E8E93] hover:underline cursor-pointer ml-1">One part</button>}
                  </div>
                  {draft.length >= 2 && (
                    <div className="mt-2">
                      <div className="flex items-center gap-3 text-xs text-[#8E8E93] mb-1">
                        <span>Still ONE task. Pick a day for each part:</span>
                        <button type="button" onClick={() => setDraft(spread(draft, startDay, weekdays))} className="text-[#0A84FF] hover:underline cursor-pointer">Spread one per day</button>
                        <label className="flex items-center gap-1 cursor-pointer"><input type="checkbox" checked={weekdays} onChange={(e) => setWeekdays(e.target.checked)} />weekdays only</label>
                      </div>
                      {draft.map((u, i) => {
                        const lv = live?.units?.find((x) => x.id === u.id);
                        return (
                          <div key={u.id} className="flex items-center gap-2 text-sm text-[#1C1C1E] dark:text-[#F5F5F7] py-0.5">
                            {lv ? <input type="checkbox" checked={!!lv.done} onChange={() => tick(live!, u.id)} title="Done (logs the time)" /> : <span className="w-[13px]" />}
                            <span className={`w-20 ${lv?.done ? 'line-through text-[#8E8E93]' : ''}`}>Part {i + 1}</span>
                            <input type="number" min="15" step="15" value={u.minutes} disabled={!!u.done} onChange={(e) => setDraft(draft.map((x) => (x.id === u.id ? { ...x, minutes: Math.max(15, Number(e.target.value) || 15) } : x)))} className="w-16 px-2 py-0.5 rounded-lg bg-white/70 dark:bg-black/20 border border-[rgba(60,60,67,0.15)] dark:border-white/10 text-xs" />
                            <span className="text-xs text-[#8E8E93]">min</span>
                            <input type="date" value={u.date || ''} onChange={(e) => setDraft(draft.map((x) => (x.id === u.id ? { ...x, date: e.target.value || undefined } : x)))} className="px-2 py-0.5 rounded-lg bg-white/70 dark:bg-black/20 border border-[rgba(60,60,67,0.15)] dark:border-white/10 text-xs" />
                          </div>
                        );
                      })}
                      {Number(totalH) > 0 && draft.reduce((m, u) => m + u.minutes, 0) !== Math.round(Number(totalH) * 60) && <div className="text-xs text-[#C0563F] mt-1">Parts add up to {f(draft.reduce((m, u) => m + u.minutes, 0))}, total work says {f(Math.round(Number(totalH) * 60))}. Saving uses the parts.</div>}
                    </div>
                  )}
                </div>
              );
            })()}
            {editingTask && Number(totalH) > 0 && !editingTask.units?.length && (() => {
              const lg = effortLogs.filter((l) => l.taskId === editingTask.id).reduce((a, l) => a + (l.minutes || 0), 0);
              const tot = Number(totalH) * 60;
              const f = (m: number) => (m < 60 ? `${Math.round(m)}min` : `${+(m / 60).toFixed(1)}h`);
              return (
                <div className="flex items-center gap-3 mt-1.5 text-xs text-[#8E8E93]">
                  <span>{f(lg)} logged · {f(Math.max(0, tot - lg))} left</span>
                  {[30, 60, 90].map((m) => (
                    <button key={m} type="button" onClick={() => addEffortLog({ date: new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10), minutes: m, categoryId: editingTask.categoryId, taskId: editingTask.id, note: '' })} className="cursor-pointer hover:underline">+{f(m)}</button>
                  ))}
                </div>
              );
            })()}
          </div>

          </>)}

          {(!editingTask || counter) && (
            <div className="flex items-center justify-between py-3 border-b border-[rgba(120,120,128,.18)]">
              <div>
                <p className="text-xs font-medium text-[#1C1C1E] dark:text-[#F5F5F7]">Show on weekly counter</p>
              </div>
              <button type="button" role="switch" aria-checked={onCounter} onClick={() => setOnCounter((v) => !v)} className="relative w-[38px] h-[22px] rounded-full transition-colors cursor-pointer shrink-0 ml-3" style={{ background: onCounter ? '#34C759' : 'rgba(120,120,128,.32)' }}>
                <span className="absolute top-[2px] w-[18px] h-[18px] rounded-full bg-white shadow transition-all" style={{ left: onCounter ? 18 : 2 }} />
              </button>
            </div>
          )}

          {!counter && (<>
          {/* Push Notification Toggle (enabled ONLY when both date and time are set) */}
          <div className={`p-3 rounded-xl apple-subpanel transition-opacity ${hasDateTime ? 'opacity-100' : 'opacity-60'}`}>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Bell className={`w-4 h-4 ${hasDateTime ? 'text-[#0A84FF]' : 'text-[#8E8E93]'}`} />
                <div>
                  <p className="text-xs font-medium text-[#1C1C1E] dark:text-[#F5F5F7]">
                    Push Notification Alert
                  </p>
                  {!hasDateTime && <p className="text-[11px] text-[#8E8E93]">Needs a date and time</p>}
                </div>
              </div>

              <label className={`relative inline-flex items-center ${hasDateTime ? 'cursor-pointer' : 'cursor-not-allowed'}`}>
                <input
                  type="checkbox"
                  disabled={!hasDateTime}
                  checked={reminderEnabled}
                  onChange={(e) => setReminderEnabled(e.target.checked)}
                  className="sr-only peer"
                />
                <div className="w-10 h-5.5 bg-black/15 dark:bg-white/20 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4.5 after:w-4.5 after:transition-all peer-checked:bg-[#0A84FF] peer-disabled:opacity-40" />
              </label>
            </div>
          </div>

          </>)}

          {/* Counts for Wellbeing Toggle */}
          <div className="p-3 rounded-xl apple-subpanel transition-colors">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Brain className="w-4 h-4 text-pink-600 dark:text-pink-400" />
                <div>
                  <p className="text-xs font-medium text-[#1C1C1E] dark:text-[#F5F5F7]">
                    Counts for Mind
                  </p>
                </div>
              </div>

              <label className="relative inline-flex items-center cursor-pointer">
                <input
                  type="checkbox"
                  checked={wellbeing}
                  onChange={(e) => setWellbeing(e.target.checked)}
                  className="sr-only peer"
                />
                <div className="w-10 h-5.5 bg-black/15 dark:bg-white/20 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4.5 after:w-4.5 after:transition-all peer-checked:bg-pink-600" />
              </label>
            </div>
          </div>

          {/* Notes / Description */}
          <div>
            <label className="block text-xs font-medium text-[#1C1C1E] dark:text-[#F5F5F7] mb-1">
              Notes & Description
            </label>
            <textarea
              rows={2}
              placeholder=""
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-white/70 dark:bg-black/20 border border-[rgba(60,60,67,0.15)] dark:border-white/10 focus:border-[#0A84FF] focus:outline-none text-sm text-[#1C1C1E] dark:text-[#F5F5F7] transition"
            />
          </div>

          {!counter && (<>
          {/* Link (URL) */}
          <div>
            <label className="block text-xs font-medium text-[#1C1C1E] dark:text-[#F5F5F7] mb-1">
              Link (URL, optional)
            </label>
            <div className="relative flex items-center">
              <input
                type="url"
                placeholder=""
                value={link}
                onChange={(e) => setLink(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-white/70 dark:bg-black/20 border border-[rgba(60,60,67,0.15)] dark:border-white/10 focus:border-[#0A84FF] focus:outline-none text-sm text-[#1C1C1E] dark:text-[#F5F5F7] transition"
              />
            </div>
          </div>

          </>)}

          {/* Submit */}
          <div className="pt-2">
            <button
              type="submit"
              className="w-full py-2.5 rounded-xl bg-[#0A84FF] hover:bg-[#0071E3] active:scale-98 text-white font-medium text-sm shadow-xs transition cursor-pointer"
            >
              {editingTask ? 'Save Changes' : onCounter ? 'Add to weekly counter' : 'Create Task'}
            </button>
          </div>

        </form>

      </div>
    </div>
  );
};
