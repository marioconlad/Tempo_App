import { entriesOn } from './entries';
import React from 'react';
import { countOn, shownTrackers, useTrackers } from '../lib/trackers';
import { useLive } from './live';
import { useApp } from '../context/AppContext';
import { useToday } from '../lib/useToday';
import { fmtMin } from '../lib/timeUse';
import { TaskRow } from './Home';
import { addDays, iso, pad } from './util';
import type { Task } from '../types';
import { clearSel, dragIds, selClick, useSel } from './sel';
import { movePatches } from './plan';

const HOUR = 52;
const H0 = 6;
const H1 = 23;
const hhmm = (min: number) => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;
const toMin = (t?: string) => (t ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)) : 0);

type Layout = 'rows' | 'cols';
type Kind = 'all' | 'tasks' | 'habits';
type Scope = 'today' | 'backlog';

const Seg: React.FC<{ on: boolean; onClick: () => void; children: React.ReactNode; title?: string }> = ({ on, onClick, children, title }) => (
  <button type="button" title={title} onClick={onClick} className={`ghost ${on ? 'on' : ''}`}>{children}</button>
);

export const TasksView: React.FC<{ scope: string }> = ({ scope }) => {
  const { isMenCategory, addEffortLog, updateTask, toggleTaskCompletion, openTaskModal, patchTasks } = useApp();
  const { tasks, categories, effortLogs, hidden } = useLive();
  const sel = useSel();
  const openT = (e: React.MouseEvent, t: Task) => { selClick(e, t.id); };
  const editP = (t: Task) => ({ onContextMenu: (e: React.MouseEvent) => { e.preventDefault(); openTaskModal(t); }, onDoubleClick: () => openTaskModal(t) });
  const selCls = (t: Task) => (sel.has(t.id) ? ' is-sel' : '');
  const today = useToday();
  const [layout, setLayout] = React.useState<Layout>('rows');
  const [kind, setKind] = React.useState<Kind>('all');
  const [when, setWhen] = React.useState<Scope>('today');
  const [mode, setMode] = React.useState<'day' | 'month'>('day');
  const [day, setDay] = React.useState(today);
  const [hover, setHover] = React.useState<number | null>(null);
  const [allProjects, setAllProjects] = React.useState(false);
  // sort inside each project: earliest first (up) or latest first (down); click again to go back to the normal order
  const [sortDir, setSortDir] = React.useState<'' | 'asc' | 'desc'>('');
  const key = (t: Task) => (t.dueDate ? t.dueDate + (t.dueTime || '00:00') : sortDir === 'asc' ? '9999' : '');
  const sorted = (a: Task[]) => (sortDir ? [...a].sort((x, y) => (sortDir === 'asc' ? 1 : -1) * (key(x).localeCompare(key(y)) || x.title.localeCompare(y.title))) : a);
  const gridRef = React.useRef<HTMLDivElement>(null);

  const base = tasks.filter((t) => !isMenCategory(t.categoryId) && (!scope || t.categoryId === scope) && (kind === 'all' || (kind === 'habits' ? t.itemType === 'habit' : t.itemType !== 'habit')));
  const list = base.filter((t) => (when === 'today' ? (t.dueDate ? (t.dueDate <= today && !t.completed) || t.dueDate === today : false) : !t.completed && (!t.dueDate || t.dueDate > today)));
  const cats = categories.filter((c) => list.some((t) => t.categoryId === c.id));

  const logQuick = (t: Task) => addEffortLog({ date: today, minutes: 30, categoryId: t.categoryId, taskId: t.id, note: '' });

  const place = async (id: string, date: string, time?: string) => {
    const ids = id.split(',');
    if (ids.length > 1) { await patchTasks(movePatches(tasks, ids, date, time, effortLogs)); return; }
    await updateTask(id, time ? { dueDate: date, dueTime: time } : { dueDate: date });
  };
  const drop = (e: React.DragEvent) => {
    e.preventDefault();
    const id = e.dataTransfer.getData('text/task');
    setHover(null);
    if (!id || !gridRef.current) return;
    const r = gridRef.current.getBoundingClientRect();
    const m = Math.max(0, Math.min((H1 - H0) * 60 - 15, Math.round(((e.clientY - r.top) / HOUR) * 4) * 15));
    place(id, day, hhmm(H0 * 60 + m));
  };
  const dragProps = (t: Task) => ({ draggable: true, onDragStart: (e: React.DragEvent) => { const ids = dragIds(t.id); e.dataTransfer.setData('text/task', ids.join(',')); e.dataTransfer.setData('text/plain', ids.join(',')); } });

  const dayTasks = tasks.filter((t) => t.dueDate === day && !isMenCategory(t.categoryId) && (allProjects || !scope || t.categoryId === scope));
  const timed = dayTasks.filter((t) => t.dueTime);
  const trk = useTrackers();
  const doneTicks = shownTrackers(trk).filter((t) => countOn(trk, t.id, day) > 0 && (allProjects || !scope || t.categoryId === scope) && !(t.categoryId && hidden.has(t.categoryId)));
  const inSc = (cid: string) => (allProjects || !scope || cid === scope) && !hidden.has(cid);
  const entriesFor = (d: string) => entriesOn(d, trk, shownTrackers(trk), effortLogs, tasks, (id) => categories.find((c) => c.id === id)?.name || 'General').filter((e) => !e.categoryId || inSc(e.categoryId));
  const dayEntries = entriesFor(day);
  const catColor = (id: string) => categories.find((c) => c.id === id)?.color || '#8E8E93';

  const monthCells = () => {
    const d = new Date(day + 'T12:00:00');
    const first = new Date(d.getFullYear(), d.getMonth(), 1, 12);
    const lead = (first.getDay() + 6) % 7;
    const n = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    const cells: (string | null)[] = Array(lead).fill(null);
    for (let i = 1; i <= n; i++) cells.push(iso(new Date(d.getFullYear(), d.getMonth(), i, 12)));
    return cells;
  };

  const col = (title: string, status: Task['status']) => {
    const items = sorted(list).filter((t) => (status === 'completed' ? t.completed : !t.completed && (t.status || 'todo') === status));
    return (
      <div
        key={status}
        className="flex-1 min-w-0"
        onDragOver={(e) => e.preventDefault()}
        onDrop={async (e) => {
          for (const id of e.dataTransfer.getData('text/task').split(',')) {
            const t = tasks.find((x) => x.id === id);
            if (!t) continue;
            if (status === 'completed') { if (!t.completed) await toggleTaskCompletion(id); }
            else { if (t.completed) await toggleTaskCompletion(id); await updateTask(id, { status }); }
          }
        }}
      >
        <h2 className="h2 !mt-2">{title} <span className="mute font-normal text-[12px]">{items.length}</span></h2>
        {items.map((t) => (
          <div key={t.id} data-task-id={t.id} {...dragProps(t)} {...editP(t)} onClick={(e) => openT(e, t)} className={'rowl py-2 text-[14px] cursor-pointer' + selCls(t)}>
            <div className="flex items-center gap-2"><span className="u2-dot" style={{ background: catColor(t.categoryId) }} /><span className={t.completed ? 'line-through mute' : ''}>{t.title}</span></div>
            <div className="mute text-[12px] pl-[15px]">{[t.dueDate && t.dueDate !== today ? t.dueDate : '', t.dueTime, t.duration ? fmtMin(t.duration) : ''].filter(Boolean).join(' · ')}</div>
          </div>
        ))}
      </div>
    );
  };

  return (
    <div className="h-full flex min-h-0">
      <div className="flex-1 min-w-0 flex flex-col px-10">
        <div className="shrink-0 flex items-center gap-1 pt-2 pb-1">
          <Seg on={layout === 'rows'} onClick={() => setLayout('rows')} title="Rows">☰ Rows</Seg>
          <Seg on={layout === 'cols'} onClick={() => setLayout('cols')} title="Columns">▥ Columns</Seg>
          <span className="w-4" />
          <Seg on={kind === 'all'} onClick={() => setKind('all')}>All items</Seg>
          <Seg on={kind === 'tasks'} onClick={() => setKind('tasks')}>Tasks</Seg>
          <Seg on={kind === 'habits'} onClick={() => setKind('habits')}>Habits</Seg>
          <span className="flex-1" />
          <Seg on={sortDir === 'asc'} onClick={() => setSortDir(sortDir === 'asc' ? '' : 'asc')} title="Earliest first, in each project">↑</Seg>
          <Seg on={sortDir === 'desc'} onClick={() => setSortDir(sortDir === 'desc' ? '' : 'desc')} title="Latest first, in each project">↓</Seg>
          <span className="w-3" />
          <Seg on={when === 'today'} onClick={() => setWhen('today')}>Today</Seg>
          <Seg on={when === 'backlog'} onClick={() => setWhen('backlog')}>Backlog</Seg>
          <button type="button" onClick={() => openTaskModal(null, scope || undefined)} className="ml-3 text-[13px] font-semibold text-[#0A84FF] cursor-pointer hover:underline">+ New task</button>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden pb-16 px-2 -mx-2">
          {layout === 'rows' ? (
            cats.length ? cats.map((c) => (
              <section key={c.id}>
                <h2 className="h2 flex items-center gap-2"><span className="u2-dot" style={{ background: c.color }} />{c.name}</h2>
                {sorted(list.filter((t) => t.categoryId === c.id)).map((t) => (
                  <div key={t.id} {...dragProps(t)}>
                    <TaskRow t={t} hideProject right={t.units?.length ? undefined : <button type="button" title="Log 30 minutes" onClick={() => logQuick(t)} className="ghost !text-[12px] mute">+30m</button>} />
                  </div>
                ))}
              </section>
            )) : <div className="mute text-[13px] py-6">{when === 'today' ? 'Nothing planned for today.' : 'The backlog is empty.'}</div>
          ) : (
            <div className="flex gap-8 pt-2">{col('To do', 'todo')}{col('Doing', 'in_progress')}{col('Done', 'completed')}</div>
          )}
        </div>
      </div>

      <aside className="w-[340px] shrink-0 border-l border-[var(--u2-line)] flex flex-col min-h-0">
        <div className="shrink-0 flex items-center gap-1 px-4 pt-2 pb-2">
          <button type="button" className="ghost" onClick={() => setDay(addDays(day, mode === 'day' ? -1 : -28))}>‹</button>
          <button type="button" className="ghost" onClick={() => setDay(today)}>{mode === 'day' ? new Date(day + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) : new Date(day + 'T12:00:00').toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}</button>
          <button type="button" className="ghost" onClick={() => setDay(addDays(day, mode === 'day' ? 1 : 28))}>›</button>
          <span className="flex-1" />
          <Seg on={mode === 'day'} onClick={() => setMode('day')}>Day</Seg>
          <Seg on={mode === 'month'} onClick={() => setMode('month')}>Month</Seg>
        </div>
        {scope && <label className="px-4 pb-2 text-[12px] mute flex items-center gap-2 cursor-pointer"><input type="checkbox" checked={allProjects} onChange={(e) => setAllProjects(e.target.checked)} />Show all projects</label>}
        {mode === 'day' ? (
          <div className="flex-1 min-h-0 overflow-y-auto px-4 pb-16">
            <div
              ref={gridRef}
              className="relative"
              style={{ height: (H1 - H0) * HOUR }}
              onDragOver={(e) => {
                e.preventDefault();
                const r = gridRef.current!.getBoundingClientRect();
                setHover(Math.max(0, Math.round(((e.clientY - r.top) / HOUR) * 4) * 15));
              }}
              onDragLeave={() => setHover(null)}
              onDrop={drop}
            >
              {Array.from({ length: H1 - H0 }, (_, i) => (
                <div key={i} className="absolute left-0 right-0 border-t border-[var(--u2-line)] text-[11px] mute" style={{ top: i * HOUR }}><span className="absolute -top-2 left-0 bg-[var(--u2-bg)] pr-1">{pad(H0 + i)}:00</span></div>
              ))}
              {timed.map((t) => {
                const top = ((toMin(t.dueTime) - H0 * 60) / 60) * HOUR;
                if (top < 0 || top > (H1 - H0) * HOUR) return null;
                return (
                  <div key={t.id} data-task-id={t.id} {...dragProps(t)} {...editP(t)} onClick={(e) => openT(e, t)} className={'absolute left-10 right-0 rounded-[4px] px-2 py-0.5 text-[12px] overflow-hidden cursor-pointer' + selCls(t)} style={{ top, height: Math.max(20, ((t.duration || 30) / 60) * HOUR - 2), background: catColor(t.categoryId) + '33', borderLeft: `3px solid ${catColor(t.categoryId)}`, opacity: t.completed ? 0.5 : 1 }}>
                    {t.dueTime} {t.title}
                  </div>
                );
              })}
              {hover !== null && <div className="absolute left-10 right-0 h-[2px] bg-[#0A84FF] pointer-events-none" style={{ top: (hover / 60) * HOUR }}><span className="absolute -left-10 -top-2 text-[11px] text-[#0A84FF] bg-[var(--u2-bg)]">{hhmm(H0 * 60 + hover)}</span></div>}
            </div>
            {dayEntries.length > 0 && (
              <div className="mt-4"><div className="text-[12px] mute pb-1">Done from the weekly counter</div>
                {dayEntries.map((e) => <div key={e.key} className="rowl py-1.5 text-[13px] flex items-center gap-2"><span className="u2-dot" style={{ background: e.color || catColor(e.categoryId) }} /><span className="flex-1">{e.title}</span><span className="mute text-[12px]">{e.minutes ? fmtMin(e.minutes) : 'done'}</span></div>)}
              </div>
            )}
            {dayTasks.filter((t) => !t.dueTime).length > 0 && (
              <div className="mt-4"><div className="text-[12px] mute pb-1">No time set</div>
                {dayTasks.filter((t) => !t.dueTime).map((t) => <div key={t.id} data-task-id={t.id} {...dragProps(t)} {...editP(t)} onClick={(e) => openT(e, t)} className={'rowl py-1.5 text-[13px] cursor-pointer' + selCls(t)}>{t.title}</div>)}
              </div>
            )}
          </div>
        ) : (
          <div className="px-4 grid grid-cols-7 gap-y-1 text-center text-[12px]">
            {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => <div key={i} className="mute pb-1">{d}</div>)}
            {monthCells().map((d, i) => {
              if (!d) return <div key={i} />;
              const ts = tasks.filter((t) => t.dueDate === d && !isMenCategory(t.categoryId) && (allProjects || !scope || t.categoryId === scope));
              return (
                <div key={d} onClick={() => { setDay(d); setMode('day'); }} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { const id = e.dataTransfer.getData('text/task'); if (id) place(id, d); }} className={`h-[54px] rounded-md cursor-pointer hover:bg-[var(--u2-hover)] pt-1 ${d === today ? 'font-bold' : ''}`}>
                  <div>{Number(d.slice(8))}</div>
                  <div className="flex flex-wrap justify-center gap-[3px] mt-1 px-1">
                    {ts.slice(0, 6).map((t) => <span key={t.id} className="w-[6px] h-[6px] rounded-full" style={t.completed ? { background: catColor(t.categoryId) } : { border: `1.5px solid ${catColor(t.categoryId)}` }} />)}
                    {entriesFor(d).slice(0, Math.max(0, 6 - ts.length)).map((e) => <span key={e.key} className="w-[6px] h-[6px] rounded-full" style={{ background: e.color || catColor(e.categoryId) }} />)}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </aside>
    </div>
  );
};
