import { looseLogs, logTitle } from './entries';
import React from 'react';
import { countOn, shownTrackers, useTrackers } from '../lib/trackers';
import { useLive } from './live';
import { useApp } from '../context/AppContext';
import { useToday } from '../lib/useToday';
import { addDays } from './util';
import { clearSel, dragIds, getSel, isMulti, selClick, setSel, useSel } from './sel';
import { computePlan, datedUnits, dayIdx, dateAt, getHpd, hm, makesLoop, movePatches, pushedDates, remainingMin, setHpd, totalMin } from './plan';
import type { Task } from '../types';

const ROW = 32;
const HEAD = 36;
const TOP = 30;
const CRIT = '#C0563F';

/** Polyline with rounded corners (quadratic curves), radius r. */
function roundPath(pts: [number, number][], r: number) {
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const [px, py] = pts[i - 1], [cx, cy] = pts[i], [nx, ny] = pts[i + 1];
    const l1 = Math.hypot(cx - px, cy - py), l2 = Math.hypot(nx - cx, ny - cy);
    const rr = Math.min(r, l1 / 2, l2 / 2);
    if (rr < 0.5) { d += ` L${cx},${cy}`; continue; }
    const ax = cx - ((cx - px) / l1) * rr, ay = cy - ((cy - py) / l1) * rr;
    const bx = cx + ((nx - cx) / l2) * rr, by = cy + ((ny - cy) / l2) * rr;
    d += ` L${ax},${ay} Q${cx},${cy} ${bx},${by}`;
  }
  const last = pts[pts.length - 1];
  return d + ` L${last[0]},${last[1]}`;
}
const NORM = '#8E8E93';

type Item = { kind: 'head'; id: string; name: string; color: string; y: number } | { kind: 'row'; t: Task; y: number } | { kind: 'counter'; id: string; name: string; color: string; ticks: { i: number; date: string; minutes: number }[]; y: number };

export const Gantt: React.FC<{ scope: string }> = ({ scope }) => {
  const { isMenCategory, openTaskModal, patchTasks, pasteTasks, updateTask } = useApp();
  const { tasks, categories, effortLogs, hidden } = useLive();
  const trk = useTrackers();
  const today = useToday();
  const sel = useSel();
  const [range, setRange] = React.useState<'week' | 'month'>('week');
  const [from, setFrom] = React.useState(() => addDays(today, -1));
  const [hpd, setHpdState] = React.useState(getHpd);
  const [panel, setPanel] = React.useState(true);
  const [showDone, setShowDone] = React.useState(false);
  const [drag, setDrag] = React.useState<{ ids: string[]; dx: number; copy?: boolean } | null>(null);
  // Option/Alt held at any time: remembered so a drag started with the key already down, or pressed mid-drag, still copies
  const altRef = React.useRef(false);
  React.useEffect(() => {
    const k = (e: KeyboardEvent) => { altRef.current = e.altKey; };
    const b = () => { altRef.current = false; };
    window.addEventListener('keydown', k); window.addEventListener('keyup', k); window.addEventListener('blur', b);
    return () => { window.removeEventListener('keydown', k); window.removeEventListener('keyup', k); window.removeEventListener('blur', b); };
  }, []);
  const [link, setLink] = React.useState<{ from: string; x1: number; y1: number; x2: number; y2: number } | null>(null);
  const [dropDay, setDropDay] = React.useState<number | null>(null);
  const chartRef = React.useRef<HTMLDivElement>(null);

  const n = range === 'week' ? 14 : 35;
  const step = range === 'week' ? 7 : 28;
  const cw = range === 'week' ? 64 : 28;
  const label = 210;
  const days = Array.from({ length: n }, (_, i) => addDays(from, i));

  const pool = tasks.filter((t) => !isMenCategory(t.categoryId) && t.itemType !== 'habit');
  const plan = React.useMemo(() => computePlan(pool, effortLogs, hpd, from), [tasks, effortLogs, hpd, from]);
  const inScope = (t: Task) => !scope || t.categoryId === scope;

  // rows: dated tasks whose bar touches the visible range, grouped by project
  const shown = pool.filter((t) => {
    if (!t.dueDate || !inScope(t) || (t.completed && !showDone)) return false;
    const nd = plan.nodes.get(t.id);
    if (!nd) return false;
    const end = Math.max(nd.ef, nd.es + 0.3, nd.linked ? nd.lf : 0);
    return end > 0 && nd.es < n;
  });
  const items: Item[] = [];
  let y = TOP;
  categories.forEach((c) => {
    const rows = shown.filter((t) => t.categoryId === c.id).sort((a, b) => plan.nodes.get(a.id)!.es - plan.nodes.get(b.id)!.es);
    if (!rows.length) return;
    items.push({ kind: 'head', id: c.id, name: c.name, color: c.color, y });
    y += HEAD;
    rows.forEach((t) => { items.push({ kind: 'row', t, y }); y += ROW; });
  });
  // weekly-counter items: every tick is a done marker on its day (same data as Home and Report)
  const counters = shownTrackers(trk).filter((t) => !(t.categoryId && hidden.has(t.categoryId)) && (!scope || t.categoryId === scope)).map((t) => ({
    t,
    ticks: days.map((d, i) => ({ i, date: d, minutes: t.minutes || 0 })).filter((x) => countOn(trk, t.id, x.date) > 0),
  })).filter((c) => c.ticks.length);
  // loose time logs (agent "I spent 2h on X", log time) show the same way, grouped by title
  const grp = new Map<string, { name: string; color: string; ticks: { i: number; date: string; minutes: number }[] }>();
  looseLogs(effortLogs, pool).forEach((l) => {
    const i = days.indexOf(l.date);
    if (i < 0 || (l.categoryId && hidden.has(l.categoryId)) || (scope && l.categoryId !== scope)) return;
    const cat = categories.find((c) => c.id === l.categoryId);
    const name = logTitle(l, cat?.name || 'General');
    const k = name + '|' + l.categoryId;
    const g = grp.get(k) || { name, color: cat?.color || '#8E8E93', ticks: [] };
    const ex = g.ticks.find((x) => x.i === i);
    if (ex) ex.minutes += l.minutes; else g.ticks.push({ i, date: l.date, minutes: l.minutes });
    grp.set(k, g);
  });
  const logRows = [...grp.entries()].map(([k, g]) => ({ k, ...g }));
  if (counters.length || logRows.length) {
    items.push({ kind: 'head', id: 'counter-head', name: 'Done time', color: '#8E8E93', y });
    y += HEAD;
    counters.forEach((c) => { items.push({ kind: 'counter', id: c.t.id, name: c.t.name, color: c.t.color, ticks: c.ticks, y }); y += ROW; });
    logRows.forEach((g) => { items.push({ kind: 'counter', id: 'log:' + g.k, name: g.name, color: g.color, ticks: g.ticks, y }); y += ROW; });
  }
  const height = y + 20;
  const rowY = new Map(items.filter((i) => i.kind === 'row').map((i) => [(i as any).t.id as string, i.y]));
  const unplanned = pool.filter((t) => !t.dueDate && !t.completed && inScope(t));

  const barGeom = (t: Task) => {
    const nd = plan.nodes.get(t.id)!;
    const dur = t.completed ? Math.max(15, totalMin(t) || 60) / (hpd * 60) : nd.dur;
    const shift = drag && !drag.copy && drag.ids.includes(t.id) ? drag.dx : 0;
    return { x: label + nd.es * cw + shift, w: Math.max(6, dur * cw), nd };
  };

  // the chain that ends last among what is in scope
  const chains = plan.ends.filter((c) => c.ids.some((id) => { const t = pool.find((x) => x.id === id); return t && inScope(t); }));
  const last = chains.sort((a, b) => b.end - a.end)[0];
  const endDate = (end: number) => addDays(from, Math.ceil(end - 1e-6) - 1);
  const fmt = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });

  // ---- moving bars (selection moves together) ----
  const startBarDrag = (e: React.PointerEvent, t: Task) => {
    if (e.button !== 0) return;
    if (isMulti(e)) { selClick(e as any, t.id); return; }
    const x0 = e.clientX;
    const alt0 = e.altKey;
    const ids = dragIds(t.id);
    let dx = 0;
    const move = (ev: PointerEvent) => { dx = ev.clientX - x0; setDrag({ ids, dx, copy: !!(ev.altKey || alt0 || altRef.current) }); };
    const up = async (ev?: PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up as any);
      setDrag(null);
      if (Math.abs(dx) < 4) { setSel([t.id]); return; }
      const delta = Math.round(dx / cw);
      if (!delta) return;
      if (alt0 || ev?.altKey || altRef.current) {
        // Alt-drag = copy: the originals stay, copies land on the new dates
        const copies = ids.map((id) => {
          const nd = plan.nodes.get(id); const tk = tasks.find((x) => x.id === id);
          if (!nd || !tk) return null;
          const units = tk.units?.some((u) => u.date) ? tk.units.map((u) => (u.date ? { ...u, date: addDays(u.date, delta) } : u)) : tk.units;
          return { ...tk, dueDate: dateAt(from, Math.floor(nd.es + 1e-6) + delta), ...(units ? { units } : {}) } as Task;
        }).filter(Boolean) as Task[];
        await pasteTasks(copies);
        return;
      }
      const patches = new Map<string, Partial<Task>>();
      ids.forEach((id) => {
        const nd = plan.nodes.get(id);
        if (nd) {
          const tk = tasks.find((x) => x.id === id);
          const units = tk?.units?.some((u) => u.date) ? tk.units.map((u) => (u.date && !u.done ? { ...u, date: addDays(u.date, delta) } : u)) : undefined;
          patches.set(id, { dueDate: dateAt(from, Math.floor(nd.es + 1e-6) + delta), ...(units ? { units } : {}) });
        }
      });
      const next = tasks.map((x) => (patches.has(x.id) ? { ...x, ...patches.get(x.id) } : x));
      pushedDates(next, effortLogs, hpd, from).forEach((p) => patches.set(p.id, { ...(patches.get(p.id) || {}), ...p.updates }));
      await patchTasks([...patches].map(([id, updates]) => ({ id, updates })), ids.length > 1 ? `Moved ${ids.length} tasks on the Gantt` : `Moved "${t.title}" on the Gantt`);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up as any);
  };

  // ---- drawing an arrow: from the round handle at the end of a bar onto another bar ----
  const startLink = (e: React.PointerEvent, t: Task) => {
    e.stopPropagation();
    e.preventDefault();
    const r = chartRef.current!.getBoundingClientRect();
    const g = barGeom(t);
    const x1 = g.x + g.w, y1 = (rowY.get(t.id) || 0) + ROW / 2;
    setLink({ from: t.id, x1, y1, x2: x1, y2: y1 });
    const move = (ev: PointerEvent) => setLink((l) => (l ? { ...l, x2: ev.clientX - r.left, y2: ev.clientY - r.top } : l));
    const up = async (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setLink(null);
      const el = document.elementsFromPoint(ev.clientX, ev.clientY).find((x) => (x as HTMLElement).dataset?.bar) as HTMLElement | undefined;
      const to = el?.dataset.bar;
      if (!to || to === t.id) return;
      const target = tasks.find((x) => x.id === to);
      if (!target || (target.dependencies || []).includes(t.id)) return;
      if (makesLoop(tasks, t.id, to)) { window.alert('That arrow would make a loop.'); return; }
      const deps = [...(target.dependencies || []), t.id];
      const next = tasks.map((x) => (x.id === to ? { ...x, dependencies: deps } : x));
      const patches = new Map<string, Partial<Task>>([[to, { dependencies: deps }]]);
      pushedDates(next, effortLogs, hpd, from).forEach((p) => patches.set(p.id, { ...(patches.get(p.id) || {}), ...p.updates }));
      await patchTasks([...patches].map(([id, updates]) => ({ id, updates })), `"${target.title}" now comes after "${t.title}"`);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const unlink = (pred: string, succ: string) => {
    const s = tasks.find((x) => x.id === succ);
    if (!s) return;
    updateTask(succ, { dependencies: (s.dependencies || []).filter((d) => d !== pred) }, `Removed arrow into "${s.title}"`);
  };

  // ---- dropping tasks from the "To plan" list (or the Tasks view) onto a day ----
  const dayAt = (clientX: number) => {
    const r = chartRef.current!.getBoundingClientRect();
    return Math.floor((clientX - r.left - label) / cw);
  };
  const onDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setDropDay(null);
    const raw = e.dataTransfer.getData('text/task');
    const d = dayAt(e.clientX);
    if (!raw || d < 0 || d >= n) return;
    await patchTasks(movePatches(tasks, raw.split(','), addDays(from, d), undefined, effortLogs), 'Planned on the Gantt');
  };

  const arrows: { pred: string; succ: string; d: string; crit: boolean }[] = [];
  items.forEach((it) => {
    if (it.kind !== 'row') return;
    (it.t.dependencies || []).forEach((p) => {
      if (!rowY.has(p)) return;
      const pt = pool.find((x) => x.id === p);
      if (!pt) return;
      const a = barGeom(pt), b = barGeom(it.t);
      const x1 = a.x + a.w, y1 = rowY.get(p)! + ROW / 2, x2 = b.x, y2 = it.y + ROW / 2;
      // rounded elbow: out of the end of one bar, round the corner, into the start of the next
      const R = 7;
      const midGap = y2 > y1 ? y2 - ROW / 2 : y2 + ROW / 2; // the gap between rows, next to the successor
      const pts: [number, number][] = x2 - x1 >= 22
        ? [[x1, y1], [x1 + Math.min(16, Math.max(10, (x2 - x1) / 2)), y1], [x1 + Math.min(16, Math.max(10, (x2 - x1) / 2)), y2], [x2, y2]]
        : [[x1, y1], [x1 + 10, y1], [x1 + 10, midGap], [x2 - 12, midGap], [x2 - 12, y2], [x2, y2]];
      const dd = roundPath(pts, R);
      arrows.push({ pred: p, succ: it.t.id, d: dd, crit: a.nd.critical && b.nd.critical && a.nd.linked });
    });
  });
  const todayIdx = days.indexOf(today);

  return (
    <div className="h-full flex flex-col min-h-0">
      <div className="flex-1 min-h-0 min-w-0 overflow-auto px-8 pb-6">
        <div className="flex items-center gap-1 pt-2 text-[13px] sticky left-0">
          <button type="button" className="ghost" onClick={() => setPanel((p) => !p)} title="Show or hide the list of tasks without a date">{panel ? 'Hide list' : 'To plan'}</button>
          <span className="w-2" />
          <button type="button" className="ghost" onClick={() => setFrom(addDays(from, -step))}>‹</button>
          <button type="button" className="ghost" onClick={() => setFrom(addDays(today, -1))}>Today</button>
          <button type="button" className="ghost" onClick={() => setFrom(addDays(from, step))}>›</button>
          <span className="w-4" />
          {last ? (
            <span title="The longest chain of arrows. Red tasks have no slack: if one moves, the end date moves.">
              <span style={{ color: CRIT }} className="font-semibold">Critical path</span>
              <span className="mute"> · {last.ids.length} task{last.ids.length > 1 ? 's' : ''} · ends </span>
              <span className="font-semibold">{fmt(endDate(last.end))}</span>
            </span>
          ) : <span className="mute">Drag from the dot at the end of a bar to another bar to link them.</span>}
          <span className="flex-1" />
          <label className="mute flex items-center gap-1 mr-3" title="How many hours a day you work on one task. Sets how long the bars are.">
            <input type="number" min={0.5} max={12} step={0.5} value={hpd} onChange={(e) => { const v = Math.max(0.5, Number(e.target.value) || 2); setHpd(v); setHpdState(v); }} className="w-10 bg-transparent border-b border-[var(--u2-line)] text-right focus:outline-none" />h a day
          </label>
          <button type="button" className={`ghost ${showDone ? 'on' : ''}`} onClick={() => setShowDone((v) => !v)} title="Finished tasks are hidden to keep the chart clear">{showDone ? 'Hide done' : 'Show done'}</button>
          <button type="button" className={`ghost ${range === 'week' ? 'on' : ''}`} onClick={() => setRange('week')}>2 weeks</button>
          <button type="button" className={`ghost ${range === 'month' ? 'on' : ''}`} onClick={() => setRange('month')}>Month</button>
        </div>

        <div
          ref={chartRef}
          className="relative mt-2"
          style={{ width: label + n * cw, height: Math.max(height, 200) }}
          onDragOver={(e) => { e.preventDefault(); setDropDay(dayAt(e.clientX)); }}
          onDragLeave={() => setDropDay(null)}
          onDrop={onDrop}
          onPointerDown={(e) => { if (e.target === e.currentTarget && getSel().size) clearSel(); }}
        >
          {/* day columns */}
          {days.map((d, i) => {
            const wd = new Date(d + 'T12:00:00').getDay();
            return (
              <div key={d} className="absolute top-0 bottom-0 pointer-events-none" style={{ left: label + i * cw, width: cw, background: dropDay === i ? 'rgba(10,132,255,.08)' : wd === 0 || wd === 6 ? 'var(--u2-hover)' : undefined, borderLeft: '1px solid var(--u2-line)' }}>
                <div className={`text-center text-[11px] pt-1 ${d === today ? 'font-bold' : 'mute'}`}>
                  {range === 'week' ? new Date(d + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric' }) : Number(d.slice(8))}
                </div>
              </div>
            );
          })}
          <div className="absolute left-0 right-0 border-b-[1.5px] border-[var(--u2-sec)] pointer-events-none" style={{ top: TOP - 6 }} />
          {todayIdx >= 0 && <div className="absolute top-0 bottom-0 w-[1.5px] bg-[#0A84FF] opacity-60 pointer-events-none" style={{ left: label + todayIdx * cw + cw / 2 }} />}

          {items.length === 0 && <div className="absolute mute text-[13px]" style={{ top: TOP + 14 }}>Nothing dated in this range.</div>}

          {items.map((it) => it.kind === 'counter' ? (
            <div key={'c' + it.id} className="absolute left-0" style={{ top: it.y, height: ROW, width: label + n * cw }}>
              <div className="absolute left-0 top-0 h-full flex items-center gap-2 pr-3 text-[12px] z-[5] bg-[var(--u2-bg)]" style={{ width: label }}><span className="truncate">{it.name}</span></div>
              {it.ticks.map((k) => (
                <div key={k.date} title={`${it.name} · ${k.minutes ? hm(k.minutes) + ' · ' : ''}done ${k.date}`} className="absolute rounded-[3px]" style={{ left: label + k.i * cw + 2, width: Math.max(8, Math.min(cw - 4, k.minutes ? (k.minutes / (hpd * 60)) * cw : 8)), top: (ROW - 10) / 2, height: 10, background: it.color, opacity: 0.5 }} />
              ))}
            </div>
          ) : it.kind === 'head' ? (
            <div key={'h' + it.id} className="absolute left-0 text-[13px] font-bold flex items-center gap-2 z-[5] bg-[var(--u2-bg)]" style={{ top: it.y + 12, width: label }}><span className="u2-dot" style={{ background: it.color }} />{it.name}</div>
          ) : (() => {
            const t = it.t;
            const g = barGeom(t);
            const nd = g.nd;
            const crit = nd.linked && nd.critical && !t.completed;
            const s = sel.has(t.id);
            const segs = datedUnits(t);
            const pc = categories.find((c) => c.id === t.categoryId)?.color || NORM;
            return (
              <div key={t.id} className="grow absolute left-0" style={{ top: it.y, height: ROW, width: label + n * cw }}>
                <div data-task-id={t.id} onClick={(e) => { selClick(e, t.id); }} onContextMenu={(e) => { e.preventDefault(); openTaskModal(t); }} onDoubleClick={() => openTaskModal(t)} className={`absolute left-0 top-0 h-full flex items-center gap-2 pr-3 text-[12px] cursor-pointer z-[5] bg-[var(--u2-bg)] ${s ? 'is-sel' : ''}`} style={{ width: label }}>
                  <span className={`truncate ${t.completed ? 'line-through mute' : ''}`}>{t.title}</span>
                  {t.totalMinutes && !t.completed ? <span className="mute text-[11px] shrink-0">{hm(remainingMin(t, effortLogs))} left</span> : null}
                </div>
                  {drag?.copy && drag.ids.includes(t.id) && <div className="absolute pointer-events-none rounded-[3px] border border-dashed flex items-center justify-center text-[10px] font-semibold" style={{ left: g.x + drag.dx, width: g.w, top: (ROW - 10) / 2, height: 10 + 4, marginTop: -2, borderColor: pc, color: pc, background: pc + '22' }}>+ copy</div>}
                {!(nd.linked && nd.slack > 0.05) && !t.completed && (
                  <span className="absolute mute text-[10px] pointer-events-none whitespace-nowrap" style={{ left: g.x + g.w + 14, top: ROW / 2 - 7 }}>{hm(t.totalMinutes ? remainingMin(t, effortLogs) : t.duration || 60)}{t.units?.length ? ` · ${t.units.filter((u) => u.done).length}/${t.units.length}` : ''}</span>
                )}
                {nd.linked && nd.slack > 0.05 && !t.completed && (
                  <>
                    <div className="absolute pointer-events-none border-t border-dashed" style={{ left: g.x + g.w, width: nd.slack * cw, top: ROW / 2, borderColor: NORM, opacity: 0.6 }} />
                    <span className="absolute mute text-[10px] pointer-events-none whitespace-nowrap" style={{ left: g.x + g.w + nd.slack * cw + 6, top: ROW / 2 - 7 }}>{hm(t.totalMinutes ? remainingMin(t, effortLogs) : t.duration || 60)} · +{nd.slack < 1 ? Math.round(nd.slack * hpd * 10) / 10 + 'h' : Math.round(nd.slack * 10) / 10 + 'd'} slack</span>
                  </>
                )}
                <div
                  data-bar={t.id}
                  title={`${t.title}${t.totalMinutes ? ` · ${hm(remainingMin(t, effortLogs))} left of ${hm(t.totalMinutes)}` : ''}${nd.linked ? (crit ? ' · on the critical path' : ` · ${Math.round(nd.slack * 10) / 10} days slack`) : ''}${nd.pushed ? ' · starts after the task before it' : ''}`}
                  onPointerDown={(e) => startBarDrag(e, t)} onContextMenu={(e) => { e.preventDefault(); openTaskModal(t); }} onDoubleClick={() => openTaskModal(t)}
                  className={`gbar ${s ? 'is-sel' : ''}`}
                  style={{ left: g.x, width: g.w, top: (ROW - 10) / 2, background: segs.length ? 'transparent' : t.completed ? pc + '55' : pc, boxShadow: crit && !segs.length ? `0 0 0 1.5px var(--u2-bg), 0 0 0 3px ${CRIT}` : undefined, outline: s ? '2px solid #0A84FF' : undefined, outlineOffset: 1 }}
                >
                  {segs.map((u) => {
                    const off = (dayIdx(from, u.date!) - dayIdx(from, segs[0].date!)) * cw;
                    return <span key={u.id} title={`${hm(u.minutes)} · ${u.date}`} className="absolute top-0 h-full rounded-[2px]" style={{ left: off + 1, width: Math.max(6, Math.min(cw - 3, (u.minutes / (hpd * 60)) * cw)), background: pc, boxShadow: crit ? `0 0 0 1.5px var(--u2-bg), 0 0 0 3px ${CRIT}` : undefined }} />;
                  })}
                  {!t.completed && <span className="hd" onPointerDown={(e) => startLink(e, t)} title="Drag to another bar: that task starts after this one" />}
                </div>
              </div>
            );
          })())}

          <svg className="absolute inset-0 pointer-events-none" width={label + n * cw} height={Math.max(height, 200)} style={{ overflow: 'visible' }}>
            <defs>
              <clipPath id="gclip"><rect x={label} y={0} width={n * cw + 40} height={Math.max(height, 200)} /></clipPath>
              <marker id="ga" viewBox="0 0 8 8" refX="8" refY="4" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill={NORM} /></marker>
              <marker id="gc" viewBox="0 0 8 8" refX="8" refY="4" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill={CRIT} /></marker>
            </defs>
            <g clipPath="url(#gclip)">
            {arrows.map((a) => (
              <g key={a.pred + '>' + a.succ} className="glink" style={{ pointerEvents: 'auto' }} onClick={() => unlink(a.pred, a.succ)}>
                <title>Click to remove this arrow</title>
                <path d={a.d} fill="none" stroke="transparent" strokeWidth={10} />
                <path className="vis" d={a.d} fill="none" stroke={a.crit ? CRIT : NORM} strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round" markerEnd={`url(#${a.crit ? 'gc' : 'ga'})`} />
              </g>
            ))}
            </g>
            {link && <path d={`M${link.x1},${link.y1} L${link.x2},${link.y2}`} stroke="#0A84FF" strokeWidth={1.5} strokeDasharray="4 3" fill="none" />}
          </svg>
        </div>
      </div>
      {panel && (
        <aside className="shrink-0 border-t border-[var(--u2-line)] px-8 pb-3 max-h-[150px] overflow-y-auto bg-[var(--u2-bg)]">
          <div className="text-[13px] font-bold pt-3 pb-1 border-b-[1.5px] border-[var(--u2-sec)]">To plan <span className="mute font-normal">{unplanned.length}</span></div>
          <div className="flex flex-wrap gap-x-5">
          {unplanned.map((t) => (
            <div key={t.id} data-task-id={t.id} draggable onDragStart={(e) => { const ids = dragIds(t.id); e.dataTransfer.setData('text/task', ids.join(',')); e.dataTransfer.setData('text/plain', ids.join(',')); }} onClick={(e) => { selClick(e, t.id); }} onContextMenu={(e) => { e.preventDefault(); openTaskModal(t); }} onDoubleClick={() => openTaskModal(t)} className={`py-1 text-[13px] cursor-grab flex items-center gap-2 w-[250px] ${sel.has(t.id) ? 'is-sel' : ''}`}>
              <span className="u2-dot" style={{ background: categories.find((c) => c.id === t.categoryId)?.color || NORM }} />
              <span className="flex-1 truncate">{t.title}</span>
              {totalMin(t) ? <span className="mute text-[11px]">{hm(remainingMin(t, effortLogs))}</span> : null}
            </div>
          ))}
          </div>
          {!unplanned.length && <div className="mute text-[12px] py-3">Everything has a date.</div>}
        </aside>
      )}
    </div>
  );
};
