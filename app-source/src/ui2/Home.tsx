import React from 'react';
import { useLive } from './live';
import { entriesOn } from './entries';
import { useApp } from '../context/AppContext';
import { AgentView } from '../components/AgentView';
import { MoodScale } from '../components/MoodScale';
import { useToday } from '../lib/useToday';
import { fmtMin } from '../lib/timeUse';
import { addCount, deleteTracker, countOn, scheduledOn, shownTrackers, useTrackers, weekDates, weekTotal, weeklyGoal, type Tracker } from '../lib/trackers';
import { addDays } from './util';
import { isOverdue } from '../lib/vacation';
import type { Task } from '../types';
import { clearSel, isMulti, selClick, useSel } from './sel';
import { hm, loggedMin } from './plan';
import { useUnitToggle } from './units';

const nameOf = () => { try { return localStorage.getItem('tempo_user_name') || 'Dario'; } catch { return 'Dario'; } };
const dayLabel = (d: string | undefined, today: string) => {
  if (!d) return '';
  if (d === today) return 'Today';
  if (d === addDays(today, 1)) return 'Tomorrow';
  if (d === addDays(today, -1)) return 'Yesterday';
  return new Date(d + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', ...(d.slice(0, 4) !== today.slice(0, 4) ? { year: '2-digit' } : {}) });
};
const mins = (m?: number) => (m ? (m < 60 ? `${m}min` : fmtMin(m).replace('.0h', 'h')) : '');

export const TaskRow: React.FC<{ t: Task; right?: React.ReactNode; hideProject?: boolean }> = ({ t, right, hideProject }) => {
  const { categories, toggleTaskCompletion, openTaskModal, effortLogs, addEffortLog } = useApp();
  const sel = useSel();
  const today = useToday();
  const tick = useUnitToggle();
  const cat = categories.find((c) => c.id === t.categoryId);
  const logged = t.totalMinutes ? loggedMin(t.id, effortLogs) : 0;
  const open = (e: React.MouseEvent) => { selClick(e, t.id); };
  return (
    <div data-task-id={t.id} onClick={(e) => { if (isMulti(e)) selClick(e, t.id); }} onContextMenu={(e) => { e.preventDefault(); openTaskModal(t); }} className={`group flex items-center gap-4 h-[46px] px-2 -mx-2 rounded-lg hover:bg-[var(--u2-hover)] text-[15px] ${sel.has(t.id) ? 'is-sel' : ''}`}>
      <button type="button" onClick={(e) => { if (isMulti(e)) return; e.stopPropagation(); toggleTaskCompletion(t.id); }} aria-label="Done" className={`w-[18px] h-[18px] rounded-full border-[1.5px] shrink-0 cursor-pointer ${t.completed ? 'bg-[#8E8E93] border-[#8E8E93]' : 'border-[#6E6E73]'}`} />
      <span onClick={open} onContextMenu={(e) => { e.preventDefault(); openTaskModal(t); }} onDoubleClick={() => openTaskModal(t)} className={`flex-1 truncate cursor-pointer ${t.completed ? 'line-through mute' : ''}`}>{t.title}</span>
      {t.units && t.units.length > 1 && (
        <span className="flex items-center gap-[5px] shrink-0" title="Sessions: click one to tick it off (logs its time)">
          {t.units.map((u) => (
            <span key={u.id} onClick={(e) => { e.stopPropagation(); tick(t, u.id); }} title={`${hm(u.minutes)}${u.date ? ' · ' + u.date : ''}${u.done ? ' · done' : ''}`} className="w-[11px] h-[11px] rounded-full cursor-pointer border-[1.5px] border-[#8E8E93]" style={u.done ? { background: '#8E8E93' } : undefined} />
          ))}
        </span>
      )}
      {right ?? (t.totalMinutes && !t.units?.length && !t.completed ? <button type="button" title="Log 30 minutes of work" onClick={(e) => { e.stopPropagation(); addEffortLog({ date: today, minutes: 30, categoryId: t.categoryId, taskId: t.id, note: '' }); }} className="ghost !text-[12px] mute opacity-0 group-hover:opacity-100">+30m</button> : null)}
      <span className={`text-[13px] w-[88px] text-right ${isOverdue(t, today) ? 'text-[#C0563F]' : 'mute'}`}>{dayLabel(t.dueDate, today)}</span>
      <span className="mute text-[13px] w-14 text-right">{t.dueTime || ''}</span>
      {t.totalMinutes ? (
        <span className="mute text-[13px] w-24 text-right tabular-nums" title={`${hm(logged)} logged of ${hm(t.totalMinutes)}`}>
          {hm(logged)} / {hm(t.totalMinutes)}
          <span className="block h-[2px] mt-0.5 bg-[var(--u2-line)]"><span className="block h-full bg-[#8E8E93]" style={{ width: `${Math.min(100, (logged / t.totalMinutes) * 100)}%` }} /></span>
        </span>
      ) : (
        <span className="mute text-[13px] w-24 text-right">{mins(t.duration)}</span>
      )}
      {!hideProject && <span className="mute text-[13px] w-44 flex items-center gap-2 justify-end truncate"><span className="u2-dot" style={{ background: cat?.color || '#8E8E93' }} />{cat?.name}</span>}
    </div>
  );
};

const TrackerChart: React.FC<{ today: string }> = ({ today }) => {
  const s = useTrackers();
  const { openTaskModal } = useApp();
  // a row opens the full task window (same as any task), shown as a counter row
  const editRow = (t: Tracker) => openTaskModal({ id: 'counter:' + t.id, title: t.name, description: t.notes || '', categoryId: t.categoryId || categories.find((c) => c.color === t.color)?.id || displayCategories[0]?.id, wellbeing: !!t.wellbeing, duration: t.minutes || undefined, status: 'todo', itemType: 'reminder', priority: 'medium', userId: 'local', createdAt: '', updatedAt: '' } as any);
  const newRow = () => { (window as any).__tempoCounterNew = true; openTaskModal(null); };
  const wk = weekDates(today);
  const { effortLogs, addEffortLog, removeEffortLog, categories, displayCategories } = useApp();
  const live = useLive();
  // one tick = one effort log (same store as the Report's time charts); un-ticking removes it
  const tap = (id: string, d: string) => {
    const c = countOn(s, id, d);
    addCount(id, d, c > 0 ? -c : 1);
    const t = s.trackers.find((x) => x.id === id);
    if (!t?.minutes) return;
    const tag = 'habit:' + id;
    if (c > 0) effortLogs.filter((l) => l.date === d && l.note === tag).forEach((l) => removeEffortLog(l.id));
    else {
      const cat = categories.find((x) => x.id === t.categoryId) || categories.find((x) => x.color === t.color) || displayCategories[0];
      if (cat) addEffortLog({ date: d, minutes: t.minutes, categoryId: cat.id, note: tag });
    }
  };
  return (
    <div>
      <div className="grid items-end pb-2 border-b-[1.5px] border-[var(--u2-sec)]" style={{ gridTemplateColumns: '1fr repeat(7, 28px) 64px' }}>
        <span />
        {wk.map((d, i) => <span key={d} className={`text-center text-[12px] ${d === today ? 'font-bold' : 'mute'}`}>{'MTWTFSS'[i]}</span>)}
        <span />
      </div>
      {shownTrackers(s).filter((t) => !(t.categoryId && live.hidden.has(t.categoryId))).map((t) => (
        <div key={t.id} className="grid items-center h-[40px]" style={{ gridTemplateColumns: '1fr repeat(7, 28px) 64px' }}>
          <span className="text-[15px] truncate group/n"><span className="cursor-pointer hover:underline" title="Edit" onClick={() => editRow(t)}>{t.name}</span><span title="Stop tracking" onClick={() => { if (window.confirm(`Stop tracking "${t.name}"? Its counts are removed; the project stays.`)) { effortLogs.filter((l) => l.note === 'habit:' + t.id).forEach((l) => removeEffortLog(l.id)); deleteTracker(t.id); } }} className="mute ml-2 cursor-pointer opacity-0 group-hover/n:opacity-100">×</span></span>
          {wk.map((d) => {
            const on = countOn(s, t.id, d) > 0;
            const planned = scheduledOn(t, d);
            return (
              <span key={d} className="flex justify-center">
                <span onClick={() => tap(t.id, d)} title={planned ? undefined : 'Not due today (tap to tick anyway)'} className="trk-dot" style={on ? { background: t.color, opacity: 0.85 } : planned ? { border: `1.5px solid ${t.color}`, opacity: 0.55 } : { background: '#C7C7CC', opacity: 0.7, transform: 'scale(.55)' }} />
              </span>
            );
          })}
          <span className="text-right text-[26px] font-extralight" style={{ color: t.color }}>{weekTotal(s, t.id, today)}{t.habit && weeklyGoal(t, today) ? <span className="mute text-[13px] font-normal"> / {weeklyGoal(t, today)}</span> : null}</span>
        </div>
      ))}
      <div className="pt-1">
        <span className="mute text-[22px] leading-none cursor-pointer" title="New repeating item" onClick={newRow}>+</span>
      </div>
    </div>
  );
};

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section className="mt-9"><h2 className="text-[17px] font-bold pb-2 border-b-[1.5px] border-[var(--u2-sec)] mb-1">{title}</h2>{children}</section>
);

const Parts: React.FC = () => {
  const { isMenCategory, openTaskModal, selectedCategory } = useApp();
  const { tasks, categories, effortLogs: liveLogs, hidden } = useLive();
  const trkAll = useTrackers();
  const today = useToday();
  const scope = selectedCategory !== 'all' ? selectedCategory : '';
  const open = tasks.filter((t) => !isMenCategory(t.categoryId) && t.itemType !== 'habit' && (!scope || t.categoryId === scope));
  const byTime = (a: Task, b: Task) => (a.dueTime || '99').localeCompare(b.dueTime || '99');
  const todos = open.filter((t) => t.dueDate && t.dueDate <= today && !t.completed).sort(byTime);
  const done = open.filter((t) => t.completed && t.dueDate === today);
  const events = open.filter((t) => t.dueDate === today && t.dueTime).sort(byTime);
  const tmr = addDays(today, 1);
  const tomorrow = open.filter((t) => !t.completed && t.dueDate === tmr).sort(byTime);
  const upcoming = open.filter((t) => !t.completed && t.dueDate && t.dueDate > tmr && t.dueDate <= addDays(today, 14)).sort((a, b) => (a.dueDate! + (a.dueTime || '')).localeCompare(b.dueDate! + (b.dueTime || '')));
  const catName = (id: string) => categories.find((c) => c.id === id)?.name || '';
  const doneEntries = entriesOn(today, trkAll, shownTrackers(trkAll), liveLogs, tasks, (id) => catName(id) || 'General').filter((e) => !(e.categoryId && hidden.has(e.categoryId)) && (!scope || e.categoryId === scope));
  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const sel = useSel();
  const [, bump] = React.useState(0);
  React.useEffect(() => { const f = () => bump((n) => n + 1); window.addEventListener('tempo-profile', f); return () => window.removeEventListener('tempo-profile', f); }, []);
  const none = (t: string) => <div className="mute text-[14px] py-4">{t}</div>;
  return (
    <>
      <div style={{ order: -2 }} className="flex items-center pt-4">
        <h1 className="text-[40px] font-bold tracking-tight">{greet}, {nameOf()}</h1>
        <button type="button" onClick={() => openTaskModal(null)} className="ml-auto text-[17px] text-[#0A84FF] cursor-pointer hover:underline">+ New task</button>
      </div>
      <div className="grid gap-16" style={{ gridTemplateColumns: '1fr 1fr' }}>
        <MoodScale showTags={false} plain />
        <TrackerChart today={today} />
      </div>
      <div>
        <Section title="To-dos for today">{todos.length + done.length ? [...todos, ...done].map((t) => <TaskRow key={t.id} t={t} />) : none('Nothing planned for today.')}</Section>
        {doneEntries.length > 0 && <Section title="Time logged today">{doneEntries.map((e) => <div key={e.key} className="rowl py-2 text-[16px] flex items-center gap-3"><span className="flex-1">{e.title}</span><span className="mute text-[14px]">{catName(e.categoryId)}</span><span className="mute text-[14px] w-14 text-right">{e.minutes ? mins(e.minutes) : 'done'}</span></div>)}</Section>}
        <Section title="Events today">
          {events.length ? <div className="border-l border-[var(--u2-line)] ml-2 pl-5 py-2 space-y-3">{events.map((t) => (
            <div key={t.id} className="flex items-baseline gap-4 text-[16px] cursor-pointer" onClick={(e) => selClick(e, t.id)} onContextMenu={(e) => { e.preventDefault(); openTaskModal(t); }} onDoubleClick={() => openTaskModal(t)}><span className="mute w-14">{t.dueTime}</span><span>{t.title}</span><span className="mute text-[14px]">{catName(t.categoryId)}</span></div>
          ))}</div> : none('No timed events today.')}
        </Section>
        <Section title="Tomorrow">
          {tomorrow.length ? tomorrow.map((t) => (
            <div key={t.id} data-task-id={t.id} className={`flex items-center gap-4 h-[46px] px-2 -mx-2 rounded-lg hover:bg-[var(--u2-hover)] text-[15px] cursor-pointer ${sel.has(t.id) ? 'is-sel' : ''}`} onClick={(e) => { selClick(e, t.id); }} onContextMenu={(e) => { e.preventDefault(); openTaskModal(t); }} onDoubleClick={() => openTaskModal(t)}>
              <span className="mute text-[14px] w-28">{t.dueTime || 'Any time'}</span>
              <span className="flex-1 truncate text-[17px]">{t.title}</span>
              <span className="mute text-[13px] w-14 text-right">{mins(t.duration)}</span>
              <span className="mute text-[13px] w-44 flex items-center gap-2 justify-end"><span className="u2-dot" style={{ background: categories.find((c) => c.id === t.categoryId)?.color }} />{catName(t.categoryId)}</span>
            </div>
          )) : none('Nothing planned for tomorrow.')}
        </Section>
        <Section title="Upcoming events">
          {upcoming.length ? upcoming.map((t) => (
            <div key={t.id} data-task-id={t.id} className={`flex items-center gap-4 h-[46px] px-2 -mx-2 rounded-lg hover:bg-[var(--u2-hover)] text-[15px] cursor-pointer ${sel.has(t.id) ? 'is-sel' : ''}`} onClick={(e) => { selClick(e, t.id); }} onContextMenu={(e) => { e.preventDefault(); openTaskModal(t); }} onDoubleClick={() => openTaskModal(t)}>
              <span className="mute text-[14px] w-28">{new Date(t.dueDate! + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: '2-digit' })}</span>
              <span className="flex-1 truncate text-[17px]">{t.title}</span>
              <span className="mute text-[13px] w-14 text-right">{mins(t.duration)}</span>
              <span className="mute text-[13px] w-44 flex items-center gap-2 justify-end"><span className="u2-dot" style={{ background: categories.find((c) => c.id === t.categoryId)?.color }} />{catName(t.categoryId)}</span>
            </div>
          )) : none('Nothing after tomorrow in the next two weeks.')}
        </Section>
      </div>
      <div className="h-10" />
    </>
  );
};

export const Home: React.FC = () => (
  <div className="h-full px-12">
    <AgentView plain footer={<Parts />} />
  </div>
);
