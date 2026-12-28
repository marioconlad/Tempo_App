import { clearSel } from './sel';
import React from 'react';
import { useLive } from './live';
import { convertToCounter, repeatedGroups } from './counterConvert';
import { createPortal } from 'react-dom';
import { useApp } from '../context/AppContext';
import { Header } from '../components/Header';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { PomodoroTimer } from '../components/PomodoroTimer';
import { CalendarSync } from '../components/CalendarSync';
import { toggleVacation, useVacation } from '../lib/vacation';
import { useTrackerReminders } from '../lib/trackers';
import { createPage } from '../lib/projectStore';
import { setFreePage } from '../lib/projectNav';
import { Home } from './Home';
import { TasksView } from './TasksView';
import { Gantt } from './Gantt';
import { Report } from './Report';
import { PageView } from './PageView';
import { ArchiveView } from './Archive';
import { useArchive } from '../lib/archive';
import { SelBar, useTaskShortcuts } from './SelBar';
import { Bell } from './Bell';
import './ui2.css';

export type V = 'archive' | 'home' | 'page' | 'tasks' | 'gantt' | 'report' | 'mind';
const SWITCH: [V, string][] = [['home', 'Home'], ['page', 'Page'], ['tasks', 'Tasks'], ['gantt', 'Gantt'], ['report', 'Report']];

export const setClassicLayout = (on: boolean) => {
  try { localStorage.setItem('tempo_layout', on ? 'classic' : 'new'); } catch { /* ignore */ }
  window.location.reload();
};

export const Shell: React.FC = () => {
  const { user, mergeSplitTasks, restoreBeforeMerge, triggerToast, displayCategories, categories, tasks, isMenCategory, selectedCategory, setSelectedCategory, viewMode, setViewMode, openTaskModal, openCategoryModal, theme, setTheme, undo, redo, openGuideModal } = useApp();
  const app = useApp();
  const live = useLive();
  const vac = useVacation();
  const archive = useArchive();
  useTrackerReminders();
  useTaskShortcuts();
  // once: old "Title · pt.1/3" copies become ONE task with sessions inside
  React.useEffect(() => {
    // wait a moment: the app's own start-up clean-ups (missed items, course lengths) run first
    const id = setTimeout(() => {
      try {
        if (localStorage.getItem('tempo_join_parts_v1') || user) return; // signed-in (cloud) data is left alone
        localStorage.setItem('tempo_join_parts_v1', new Date().toISOString());
        const n = mergeSplitTasks();
        if (n) triggerToast(`Joined ${n} split task${n > 1 ? 's' : ''} back into one task each, with sessions inside`, 'Undo', () => restoreBeforeMerge());
      } catch { /* ignore */ }
    }, 1200);
    return () => clearTimeout(id);
  }, []); // eslint-disable-line
  React.useEffect(() => { document.body.classList.add('u2-on'); return () => document.body.classList.remove('u2-on'); }, []);
  const [v, setV] = React.useState<V>('home');
  const [menu, setMenu] = React.useState(false);
  React.useEffect(() => { clearSel(); }, [v, selectedCategory]);
  const mind = categories.find((c) => isMenCategory(c.id));
  const inScope = selectedCategory !== 'all' ? selectedCategory : '';

  // keep the old "viewMode" in step so every old screen and shortcut still works
  const go = (nv: V) => {
    if (nv !== 'mind' && isMenCategory(selectedCategory)) setSelectedCategory('all');
    setV(nv);
    const map: Record<V, any> = { archive: 'agent', home: 'agent', page: 'projects', tasks: 'kanban', gantt: 'kanban', report: 'analytics', mind: 'wellbeing' };
    setViewMode(map[nv]);
  };
  React.useEffect(() => {
    // something inside an old screen asked for another view
    const to: Record<string, V> = { agent: 'home', list: 'home', projects: 'page', kanban: 'tasks', calendar: 'tasks', analytics: 'report', wellbeing: 'mind' };
    const nv = to[viewMode];
    if (!nv) return;
    if (nv === 'page' && isMenCategory(selectedCategory)) { setSelectedCategory('all'); setV('home'); return; }
    setV((cur) => (cur === 'archive' && viewMode === 'agent' ? cur : (cur === 'gantt' && viewMode === 'kanban') || (cur === 'tasks' && viewMode === 'calendar') ? cur : cur === 'page' && viewMode === 'projects' ? cur : nv));
  }, [viewMode]);

  const newTask = () => openTaskModal(null, inScope || undefined);
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'n' || e.key === 'N') { e.preventDefault(); newTask(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      const overlays = Array.from(document.querySelectorAll<HTMLElement>('.fixed.inset-0')).filter((o) => o.querySelector('button'));
      const x = overlays.pop()?.querySelector<HTMLButtonElement>('button:has(svg.lucide-x)');
      if (x) { e.preventDefault(); x.click(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  React.useEffect(() => {
    const api = (window as any).electronAPI;
    if (!api?.onMenu) return;
    return api.onMenu((action: string) => {
      if (action.startsWith('go-')) {
        const m: Record<string, V> = { agent: 'home', list: 'home', kanban: 'tasks', calendar: 'tasks', projects: 'page', analytics: 'report', wellbeing: 'mind' };
        const nv = m[action.slice(3)];
        if (nv) go(nv);
      } else if (action === 'new-task') newTask();
      else if (action === 'new-page') { go('page'); setFreePage(createPage('Untitled')); }
    });
  }); // eslint-disable-line

  const pick = (id: string) => {
    setSelectedCategory(id);
    setFreePage(null);
    if (v === 'mind' || v === 'archive') go('home');
  };
  const openPage = (id: string) => {
    setSelectedCategory(id);
    setFreePage(null);
    go('page');
  };
  // "All" = every project at once. Stays on the current view (Home, Tasks, Gantt, Report); only Mind/archive go to Home.
  const goHome = () => {
    setSelectedCategory('all');
    setFreePage(null);
    if (v === 'mind' || v === 'archive') go('home');
  };
  const archivedCount = categories.filter((c) => archive.has('cat:' + c.id)).length;
  const count = (id: string) => tasks.filter((t) => t.categoryId === id && !t.completed).length;
  const isElectron = typeof window !== 'undefined' && !!(window as any).electronAPI;
  const swIdx = Math.max(0, SWITCH.findIndex(([k]) => k === v));
  const sw = SWITCH.filter(([k]) => k !== 'page');

  const thumbRef = React.useRef<HTMLDivElement>(null);
  const segRef = React.useRef<HTMLDivElement>(null);
  React.useLayoutEffect(() => {
    const seg = segRef.current, th = thumbRef.current;
    if (!seg || !th) return;
    const b = seg.querySelector<HTMLElement>('button.on');
    if (!b) { th.style.opacity = '0'; return; }
    th.style.opacity = '1';
    th.style.left = b.offsetLeft + 'px';
    th.style.width = b.offsetWidth + 'px';
  });

  const menuItems: [string, () => void][] = [
    ['Data backup…', () => window.dispatchEvent(new CustomEvent('tempo:menu', { detail: 'data' }))],
    ['Settings…', () => window.dispatchEvent(new CustomEvent('tempo:menu', { detail: 'settings' }))],
    ['Help', () => openGuideModal()],
    ['Undo', () => undo()],
    ['Redo', () => redo()],
    ['Appearance: ' + theme, () => setTheme(theme === 'dark' ? 'light' : theme === 'light' ? 'system' : 'dark')],
    [vac.on ? 'End travel mode' : 'Start travel mode', () => toggleVacation()],
    ['Turn repeated tasks into counter rows', async () => {
      const groups = repeatedGroups(live.tasks.filter((t) => !isMenCategory(t.categoryId)));
      if (!groups.length) { window.alert('No repeated tasks found (same name, same project).'); return; }
      const list = groups.map((g) => `${g[0].title} x${g.length}`).join('\n');
      if (!window.confirm(`These repeated tasks can each become ONE weekly-counter row:\n\n${list}\n\nDone ones become ticks on their dates (time stays in Report), open ones are removed. Undo is offered after each. Tip: Data Backup > Export first.\n\nGo ahead?`)) return;
      for (const g of groups) await convertToCounter(app as any, g.map((t) => t.id));
    }],
    ['Join split tasks now', () => { const n = mergeSplitTasks(); triggerToast(n ? `Joined ${n} split task${n > 1 ? 's' : ''} into one each` : 'No split tasks found', n ? 'Undo' : 'OK', () => { if (n) restoreBeforeMerge(); }); }],
    ['Switch to classic layout', () => setClassicLayout(true)],
    ...((() => { try { return localStorage.getItem('tempo_backup_before_join_parts') ? [['Undo joining split tasks', () => { if (window.confirm('Put the old "· pt.1/3" tasks back as they were before joining? Changes made since then to those tasks are lost.')) restoreBeforeMerge(); }]] : []; } catch { return []; } })() as [string, () => void][]),
  ];

  const body = () => {
    if (v === 'home') return <Home />;
    if (v === 'archive') return <ArchiveView onOpen={(id) => { setSelectedCategory(id); go('page'); }} />;
    if (v === 'page') return <PageView />;
    if (v === 'mind') return <PageView mind />;
    if (v === 'tasks') return <TasksView scope={inScope} />;
    if (v === 'gantt') return <Gantt scope={inScope} />;
    return <Report scope={inScope} />;
  };

  return (
    <div className="u2 h-[100dvh] max-h-[100dvh] flex overflow-hidden select-none selection:bg-[#0A84FF] selection:text-white">
      <CalendarSync />
      <Header bare />
      <aside className="u2-side">
        <div className={`app-drag shrink-0 ${isElectron ? 'h-[44px]' : 'h-3'}`} />
        <div className="flex-1 overflow-y-auto">
          <div className={`u2-row ${!inScope && (v === 'home' || v === 'tasks' || v === 'gantt' || v === 'report') ? 'on' : ''}`} onClick={goHome} title="Everything, all projects"><span className="w-[18px] text-center">🏠</span>All</div>
          <div className="h-3" />
          {displayCategories.map((c) => (
            <div key={c.id} className={`u2-row ${selectedCategory === c.id && (v === 'home' || v === 'page' || v === 'tasks' || v === 'gantt' || v === 'report') ? 'on' : ''}`} onClick={() => pick(c.id)} onContextMenu={(e) => { e.preventDefault(); openCategoryModal(c); }} title="Right-click to edit name, emoji and colour">
              <span className="u2-dot" style={{ background: c.color }} />
              <span className="truncate">{c.icon && /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(c.icon) ? c.icon + ' ' : ''}{c.name}</span>
              <span className="n">{count(c.id) || ''}</span>
            </div>
          ))}
          <div className="u2-row mute" onClick={() => openCategoryModal(null)}><span className="w-[18px] text-center">+</span>New project</div>
        </div>
        <div className="shrink-0 border-t border-[var(--u2-line)] py-1">
          <div className={`u2-row ${v === 'page' ? 'on' : ''}`} onClick={() => { setSelectedCategory('all'); setFreePage(null); go('page'); }}><span className="w-[18px] text-center">📄</span>Project pages</div>
          {archivedCount > 0 && <div className={`u2-row ${v === 'archive' ? 'on' : ''}`} onClick={() => go('archive')}><span className="w-[18px] text-center">🗄️</span>Archive<span className="n">{archivedCount}</span></div>}
          {mind && <div className={`u2-row ${v === 'mind' ? 'on' : ''}`} onClick={() => { setSelectedCategory(mind.id); go('mind'); }}><span className="w-[18px] text-center">🧠</span>Mind</div>}
          <div className="u2-row u2-pomo"><span className="w-[18px] flex justify-center"><PomodoroTimer up /></span><span className="flex-1 h-full flex items-center cursor-pointer" onClick={(e) => { (e.currentTarget.parentElement?.querySelector('button') as HTMLButtonElement | null)?.click(); }}>Pomodoro</span></div>
          <div className="u2-row" onClick={() => toggleVacation()} title="Keeps slack while you travel: nothing turns red, no missed alerts, repeating items pause">
            <span className="w-[18px] text-center">✈️</span>Travel mode
            <span className="ml-auto relative inline-block w-[38px] h-[22px] rounded-full transition-colors" style={{ background: vac.on ? '#34C759' : 'rgba(120,120,128,.32)' }}>
              <span className="absolute top-[2px] w-[18px] h-[18px] rounded-full bg-white shadow transition-all" style={{ left: vac.on ? 18 : 2 }} />
            </span>
          </div>
          <div className="flex items-center">
            <div className="u2-row flex-1 mute" onClick={() => setMenu((m) => !m)}><span className="w-[18px] text-center">⋯</span>Menu</div>
          </div>
        </div>
        {menu && createPortal(
          <div className="fixed inset-0 z-[60]" onClick={() => setMenu(false)}>
            <div className="u2 absolute left-3 bottom-12 w-[220px] py-1 rounded-lg bg-white dark:bg-[#2a2a2c] shadow-[0_8px_30px_rgba(0,0,0,.2)] ring-1 ring-black/5 dark:ring-white/10 text-[13px]">
              {menuItems.map(([l, f]) => (
                <div key={l} className="u2-row !h-8" onClick={() => { f(); setMenu(false); }}>{l}</div>
              ))}
            </div>
          </div>, document.body)}
      </aside>

      <main className="flex-1 min-w-0 min-h-0 flex flex-col relative">
        {isElectron && <div className="app-drag absolute top-0 left-0 right-0 h-[14px] z-30" />}
        <Bell />
        {v !== 'mind' && v !== 'archive' && (
          <div className="u2-bar shrink-0">
            <div className="u2-seg" ref={segRef}>
              <div className="thumb" ref={thumbRef} />
              {sw.map(([k, l]) => (
                <button key={k} className={v === k ? 'on' : ''} onClick={() => go(k)}>{l}</button>
              ))}
            </div>
          </div>
        )}
        <div className="flex-1 min-h-0 overflow-hidden">
          <ErrorBoundary key={v + selectedCategory} label={`page ${v}`} onBack={v === 'home' ? undefined : () => go('home')}>
            {body()}
          </ErrorBoundary>
        </div>
        <SelBar />
      </main>
    </div>
  );
};
