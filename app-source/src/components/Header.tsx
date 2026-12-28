import React, { useState, useEffect } from 'react';
import { setTabEmoji, useTabEmojis } from '../lib/tabEmojis';
import { toggleVacation, useVacation } from '../lib/vacation';
import { createPortal } from 'react-dom';
import {
  FolderOpen,
  PanelLeftOpen,
  PanelLeftClose,
  MoreHorizontal,
  CheckSquare,
  Columns3,
  CalendarDays,
  TrendingUp,
  Brain,
  Moon,
  Sun,
  Laptop,
  Database,
  HelpCircle,
  PanelLeft,
  Undo2,
  Redo2,
  X,
  Sparkles,
  Settings as SettingsIcon,
} from '../lib/icons';
import { useApp } from '../context/AppContext';
import { ViewMode } from '../types';
import { MacInstallModal } from './MacInstallModal';
import { PomodoroTimer } from './PomodoroTimer';
import { DataBackupModal } from './DataBackupModal';
import { SettingsModal } from './SettingsModal';

interface HeaderProps {
  sidebarCollapsed?: boolean;
  onToggleSidebar?: () => void;
  /** New layout: no bar, only the pop-up windows and the undo toast (opened by 'tempo:menu' events). */
  bare?: boolean;
}

export const Header: React.FC<HeaderProps> = ({
  sidebarCollapsed = false,
  onToggleSidebar,
  bare = false,
}) => {
  const {
    viewMode,
    setViewMode,
    theme,
    setTheme,
    openGuideModal,
    undo,
    redo,
    canUndo,
    canRedo,
    nextUndoDescription,
    nextRedoDescription,
    undoToast,
    clearUndoToast,
    isBurnsDue,
  } = useApp();

  const [showMacModal, setShowMacModal] = useState(false);
  const [showDataModal, setShowDataModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);

  const emojis = useTabEmojis();
  const [editTab, setEditTab] = useState<string | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const isElectron = typeof window !== 'undefined' && !!(window as any).electronAPI;
  // The window buttons sit in the strip above the logo, so the logo never moves (window or full screen)
  const topStrip = isElectron ? 'h-[76px] pt-[28px]' : 'h-15';
  const vac = useVacation();

  // macOS menu bar actions (Tempo / File / View / Help menus)
  React.useEffect(() => {
    const api = (window as any).electronAPI;
    if (!api?.onMenu) return;
    return api.onMenu((action: string) => {
      if (action === 'settings') setShowSettingsModal(true);
      else if (action === 'data') setShowDataModal(true);
      else if (action === 'install') setShowMacModal(true);
      else if (action === 'help') openGuideModal();
      else if (action === 'theme-light') setTheme('light');
      else if (action === 'theme-dark') setTheme('dark');
      else if (action === 'theme-system') setTheme('system');
      else if (action === 'vacation') toggleVacation();
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  React.useEffect(() => {
    const h = (e: Event) => {
      const a = (e as CustomEvent).detail;
      if (a === 'data') setShowDataModal(true);
      else if (a === 'settings') setShowSettingsModal(true);
      else if (a === 'install') setShowMacModal(true);
    };
    window.addEventListener('tempo:menu', h);
    return () => window.removeEventListener('tempo:menu', h);
  }, []);
  const emo = (id: string) => <span className="text-[20px] leading-none">{emojis[id]}</span>;
  const viewOptions: { id: ViewMode; label: string; icon: React.ReactNode }[] = [
    { id: 'agent', label: 'Plan', icon: emo('agent') },
    { id: 'kanban', label: 'Board', icon: emo('kanban') },
    { id: 'calendar', label: 'Calendar', icon: emo('calendar') },
    { id: 'projects', label: 'Projects', icon: emo('projects') },
    { id: 'analytics', label: 'Report', icon: emo('analytics') },
    {
      id: 'wellbeing',
      label: 'Mind',
      icon: (
        <span className="relative inline-flex items-center">
          {emo('wellbeing')}
        </span>
      ),
    },
  ];

  const cycleTheme = () => {
    if (theme === 'dark') setTheme('light');
    else if (theme === 'light') setTheme('system');
    else setTheme('dark');
  };

  const overlays = (
    <>
      {/* Global 5-second Undo / Redo Toast Banner */}
      {undoToast && typeof document !== 'undefined' && createPortal(
        <div className="fixed top-18 right-6 z-50 flex items-center gap-3 px-4 py-2.5 rounded-xl apple-panel shadow-2xl border border-black/10 dark:border-white/10 animate-slideDown">
          <span className="text-xs font-medium text-[#1C1C1E] dark:text-[#F5F5F7]">
            {undoToast.message}
          </span>

          {undoToast.onAction && (
            <button
              onClick={() => {
                undoToast.onAction?.();
                clearUndoToast();
              }}
              className="px-2.5 py-1 rounded-lg bg-[#0A84FF] text-white text-xs font-semibold hover:bg-[#0071E3] transition cursor-pointer"
            >
              {undoToast.actionLabel || 'Undo'}
            </button>
          )}

          <button
            onClick={clearUndoToast}
            className="p-1 rounded-md text-[#8E8E93] hover:text-[#1C1C1E] dark:hover:text-[#F5F5F7] transition cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>,
        document.body
      )}

      {/* Mac Desktop / DMG Installation Modal */}
      <MacInstallModal isOpen={showMacModal} onClose={() => setShowMacModal(false)} />

      {/* Data Backup Modal (JSON Export & Import) */}
      <DataBackupModal isOpen={showDataModal} onClose={() => setShowDataModal(false)} />

      {/* Settings Modal (Gemini API Key & Logs) */}
      <SettingsModal isOpen={showSettingsModal} onClose={() => setShowSettingsModal(false)} />
    </>
  );
  if (bare) return overlays;

  return (
    <header className="app-drag sticky top-0 z-40 w-full bg-white dark:bg-[#1C1C1E] border-b border-[rgba(60,60,67,0.10)] dark:border-[rgba(255,255,255,0.08)] transition-colors">
      <div className={`relative w-full pl-[30px] pr-4 sm:pr-6 lg:pr-8 ${topStrip} flex items-center gap-4`}>
        
        {/* Apple Segmented Control View Switcher */}
        {/* Brand + sidebar toggle (moved here from the sidebar) */}
        <div className="flex items-center gap-2.5 select-none">
          <img src={`${import.meta.env.BASE_URL}icon-192.png`} alt="" className="w-7 h-7" />
          <span className="font-bold text-[17px] tracking-tight text-[var(--text-primary)]">Tempo</span>
        </div>

        <nav className={`absolute left-1/2 -translate-x-1/2 bottom-0 ${isElectron ? 'top-[28px]' : 'top-0'} flex items-center gap-1`}>
          {viewOptions.map((opt) => {
            const isActive = viewMode === opt.id;
            return (
              <span key={opt.id} className="relative">
              <button
                onClick={() => setViewMode(opt.id)}
                onDoubleClick={() => setEditTab(opt.id)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setEditTab(opt.id);
                }}
                title="Right-click to change the emoji"
                className={`tab-btn flex items-center gap-2 px-3 py-1.5 rounded-md text-[15px] text-[var(--text-primary)] transition-colors cursor-pointer hover:bg-black/[0.04] dark:hover:bg-white/[0.06] ${
                  isActive ? 'font-bold' : 'font-normal opacity-75 hover:opacity-100'
                }`}
              >
                {opt.icon}
                <span className="hidden md:inline">{opt.label}</span>
              </button>
              {editTab === opt.id && (
                <div className="absolute left-0 top-full mt-2 z-50 p-2 rounded-xl bg-white dark:bg-[#2C2C2E] shadow-[0_8px_30px_rgba(0,0,0,0.2)] ring-1 ring-black/5 dark:ring-white/10 flex items-center gap-2">
                  <input
                    autoFocus
                    defaultValue={emojis[opt.id]}
                    aria-label={`Emoji for ${opt.label}`}
                    onFocus={(e) => e.target.select()}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        setTabEmoji(opt.id, (e.target as HTMLInputElement).value);
                        setEditTab(null);
                      } else if (e.key === 'Escape') setEditTab(null);
                    }}
                    onBlur={(e) => {
                      setTabEmoji(opt.id, e.target.value);
                      setEditTab(null);
                    }}
                    className="w-14 text-center text-lg bg-black/[0.04] dark:bg-white/10 rounded-lg py-1 focus:outline-none"
                  />
                  <span className="text-[11px] text-[#8E8E93] whitespace-nowrap">Type or paste an emoji (⌃⌘Space)</span>
                </div>
              )}
              </span>
            );
          })}
        </nav>

        {/* Right: live timer only. Everything else lives in the macOS menu bar (File, Edit, View, Go). */}
        <div className="ml-auto flex items-center gap-1">
          <button
            type="button"
            role="switch"
            aria-checked={vac.on}
            onClick={() => toggleVacation()}
            title={vac.on ? `Vacation on since ${vac.since}: nothing counts as overdue, streaks pause. Click to end.` : 'Vacation: turn on when you are on holiday'}
            className="tab-btn px-2 py-1.5 rounded-md hover:bg-black/[0.04] dark:hover:bg-white/[0.06] cursor-pointer"
          >
            <span className={`text-[20px] leading-none transition ${vac.on ? '' : 'grayscale opacity-35'}`}>🌴</span>
          </button>
          <PomodoroTimer />
          {!isElectron && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setMoreOpen((o) => !o)}
                aria-label="More"
                title="More"
                className="p-1.5 rounded-md text-[#6E6E73] dark:text-[#A1A1A6] hover:bg-black/[0.04] dark:hover:bg-white/[0.06] cursor-pointer"
              >
                <MoreHorizontal className="w-4 h-4" />
              </button>
              {moreOpen && (
                <div className="absolute right-0 top-full mt-1 w-48 z-50 py-1 rounded-lg bg-white dark:bg-[#252525] shadow-[0_8px_30px_rgba(0,0,0,0.18)] ring-1 ring-black/5 dark:ring-white/10 text-[13px]" onMouseLeave={() => setMoreOpen(false)}>
                  {[
                    ['Undo', () => undo()],
                    ['Redo', () => redo()],
                    ['Data backup…', () => setShowDataModal(true)],
                    ['Settings…', () => setShowSettingsModal(true)],
                    ['Help', () => openGuideModal()],
                    ['Appearance: ' + theme, () => cycleTheme()],
                    [vac.on ? 'End vacation' : 'Start vacation', () => toggleVacation()],
                  ].map(([l, f]) => (
                    <button key={l as string} type="button" onClick={() => { (f as () => void)(); setMoreOpen(false); }} className="w-full text-left px-3 py-1.5 hover:bg-black/[0.04] dark:hover:bg-white/[0.06] text-[var(--text-primary)] cursor-pointer">
                      {l as string}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {overlays}
    </header>
  );
};
