/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { AppProvider, useApp } from './context/AppContext';
import { Header } from './components/Header';
import { Sidebar } from './components/Sidebar';
import { PlanLists } from './components/PlanLists';
import { KanbanView } from './components/KanbanView';
import { CalendarView } from './components/CalendarView';
import { AnalyticsView } from './components/AnalyticsView';
import { TaskModal } from './components/TaskModal';
import { CategoryModal } from './components/CategoryModal';
import { LogProgressModal } from './components/LogProgressModal';
import { NotificationCenterModal } from './components/NotificationCenterModal';
import { MentalCheckInModal } from './components/MentalCheckInModal';
import { CognitiveDistortionLegendModal } from './components/CognitiveDistortionLegendModal';
import { ItemTypesGuideModal } from './components/ItemTypesGuideModal';
import { WellbeingView } from './components/WellbeingView';
import { ProjectsView } from './components/ProjectsView';
import { BurnsChecklistModal } from './components/BurnsChecklistModal';
import { AgentView } from './components/AgentView';
import { Plus } from './lib/icons';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PageHeader } from './components/PageHeader';
import { useToday } from './lib/useToday';
import { useTabEmojis } from './lib/tabEmojis';
import { createPage } from './lib/projectStore';
import { setFreePage } from './lib/projectNav';

const PAGE_TITLE: Record<string, string> = { agent: 'Plan', list: 'Plan', kanban: 'Board', calendar: 'Calendar', analytics: 'Report', wellbeing: 'Mind' };
import { useTrackerReminders } from './lib/trackers';
import { CalendarSync } from './components/CalendarSync';
import { Shell } from './ui2/Shell';

const useClassic = () => {
  try { return localStorage.getItem('tempo_layout') === 'classic'; } catch { return false; }
};

const Modals: React.FC = () => (
  <>
      {/* Sheet Modals */}
      <TaskModal />
      <CategoryModal />
      <LogProgressModal />
      <NotificationCenterModal />
      <MentalCheckInModal />
      <CognitiveDistortionLegendModal />
      <ItemTypesGuideModal />
      <BurnsChecklistModal />
  </>
);

const MainContent: React.FC = () => (useClassic() ? <ClassicMain /> : <><Shell /><Modals /></>);

const ClassicMain: React.FC = () => {
  const { viewMode, setViewMode, openTaskModal, selectedCategory, openBurnsModal, isBurnsDue } = useApp();
  const tabEmojis = useTabEmojis();
  const today = useToday();
  const toPlan = () => setViewMode('agent');
  useTrackerReminders();
  const [sideCollapsed, setSideCollapsed] = React.useState(() => {
    try {
      return localStorage.getItem('tempo_sidebar_collapsed') === '1';
    } catch {
      return false;
    }
  });
  const toggleSide = () =>
    setSideCollapsed((c) => {
      try {
        localStorage.setItem('tempo_sidebar_collapsed', c ? '0' : '1');
      } catch {
        /* ignore */
      }
      return !c;
    });

  // Esc closes the pop-up window on top (its ✕ button)
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      const overlays = Array.from(document.querySelectorAll<HTMLElement>('.fixed.inset-0')).filter((o) => o.offsetParent !== null || getComputedStyle(o).position === 'fixed');
      const top = overlays.filter((o) => o.querySelector('button')).pop();
      const x = top?.querySelector<HTMLButtonElement>('button:has(svg.lucide-x)');
      if (x) {
        e.preventDefault();
        x.click();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // macOS menu bar: Go ⌘1–6, File › New Task / New Project Page, View › Toggle Sidebar
  React.useEffect(() => {
    const api = (window as any).electronAPI;
    if (!api?.onMenu) return;
    return api.onMenu((action: string) => {
      if (action.startsWith('go-')) setViewMode(action.slice(3) as any);
      else if (action === 'new-task') openTaskModal(null, selectedCategory !== 'all' ? selectedCategory : undefined);
      else if (action === 'toggle-sidebar') toggleSide();
      else if (action === 'new-page') {
        setViewMode('projects');
        setFreePage(createPage('Untitled'));
      }
    });
  }, [selectedCategory]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="h-[100dvh] max-h-[100dvh] overflow-hidden flex flex-col bg-transparent text-[var(--text-primary)] transition-colors selection:bg-[#0A84FF] selection:text-white select-none">
      <CalendarSync />
      {/* Top Header - Fixed */}
      <Header sidebarCollapsed={sideCollapsed} onToggleSidebar={toggleSide} />

      {/* Main App Body with 12px shell padding and 12px gap - Flex-1 fixed */}
      <div className="flex-1 min-h-0 flex overflow-hidden p-3 gap-3">
        <Sidebar collapsed={sideCollapsed} onToggleCollapse={toggleSide} />

        <main className="tempo-canvas flex-1 min-h-0 min-w-0 overflow-hidden">
          <ErrorBoundary key={viewMode} label={`page ${viewMode}`} onBack={viewMode === 'agent' || viewMode === 'list' ? undefined : toPlan}>
            {viewMode === 'projects' ? (
              <ProjectsView />
            ) : (
              <div className="h-full flex flex-col min-h-0">
                {viewMode === 'calendar' ? (
                  // Calendar: a slim header with just today's date
                  <div className="shrink-0 px-10 pt-6 pb-3">
                    <h1 className="text-[24px] font-bold tracking-tight leading-none text-[var(--text-primary)]">
                      {new Date(today + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}
                    </h1>
                  </div>
                ) : (
                <PageHeader
                  emoji={tabEmojis[viewMode === 'list' ? 'agent' : viewMode]}
                  title={PAGE_TITLE[viewMode] || 'Plan'}
                  actions={
                    viewMode === 'wellbeing' ? (
                      <button type="button" onClick={() => openBurnsModal()} className="text-[14px] font-semibold text-[#0A84FF] hover:underline cursor-pointer">
                        Take Burns checklist{isBurnsDue ? ' · due' : ''}
                      </button>
                    ) : undefined
                  }
                />
                )}
                <div className="flex-1 min-h-0 px-10 pb-6">
                  {viewMode === 'kanban' && <KanbanView />}
                  {viewMode === 'calendar' && <CalendarView />}
                  {viewMode === 'analytics' && <AnalyticsView />}
                  {viewMode === 'wellbeing' && <WellbeingView />}
                  {(viewMode === 'agent' || viewMode === 'list') && (
                    <AgentView
                      footer={
                        <PlanLists />
                      }
                    />
                  )}
                </div>
              </div>
            )}
          </ErrorBoundary>
        </main>
      </div>

      {/* Floating Action Button (Mobile Friendly Apple Action) */}
      <div className="fixed bottom-6 right-6 z-30 md:hidden">
        <button
          onClick={() => openTaskModal(null, selectedCategory !== 'all' ? selectedCategory : undefined)}
          aria-label="Add new item"
          className="w-13 h-13 rounded-full bg-[#0A84FF] active:scale-95 text-white shadow-md shadow-blue-500/25 flex items-center justify-center cursor-pointer transition ring-1 ring-white/30"
        >
          <Plus className="w-5 h-5 stroke-[2.5]" />
        </button>
      </div>

      <Modals />
    </div>
  );
};

export default function App() {
  return (
    <ErrorBoundary root label="app">
      <AppProvider>
        <MainContent />
      </AppProvider>
    </ErrorBoundary>
  );
}
