import { loadTrackers } from '../lib/trackers';
import { loadPages } from '../lib/projectStore';
import { loadArchive } from '../lib/archive';
import React, { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, Upload, Database, X, AlertCircle, CheckCircle2 } from '../lib/icons';
import { useApp } from '../context/AppContext';

interface DataBackupModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const DataBackupModal: React.FC<DataBackupModalProps> = ({ isOpen, onClose }) => {
  const {
    tasks,
    categories,
    habitLogs,
    effortLogs,
    progressMetrics,
    mentalCheckIns,
    theme,
    importAppData,
    burnsEntries,
    burnsSchedule,
  } = useApp();

  const fileInputRef = useRef<HTMLInputElement>(null);
  const mergeInputRef = useRef<HTMLInputElement>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  if (!isOpen || typeof document === 'undefined') return null;

  const handleClearAll = () => {
    if (
      !window.confirm(
        'Delete ALL tasks, categories, course notes and undo history on this device? Export your data first if you may need it. Your API key is kept.'
      )
    )
      return;
    try {
      localStorage.setItem('focusflow_tasks_caps_v3', '[]');
      localStorage.setItem('focusflow_categories_caps_v3', '[]');
      localStorage.setItem('focusflow_habit_logs_caps_v3', '[]');
      localStorage.setItem('focusflow_metrics_caps_v3', '[]');
      ['tempo_undo_history_v1', 'tempo_course_notes', 'tempo_alerts_sent', 'tempo_agent_last_apply'].forEach((k) =>
        localStorage.removeItem(k)
      );
      // keep the built-in course seed from coming back
      localStorage.setItem('seed-courses-2026-10-30', 'true');
    } catch {}
    window.location.reload();
  };

  const handleExport = () => {
    try {
      const now = new Date();
      const year = now.getFullYear();
      const month = String(now.getMonth() + 1).padStart(2, '0');
      const day = String(now.getDate()).padStart(2, '0');
      const dateStr = `${year}-${month}-${day}`;

      let pomodoroSettings = null;
      try {
        const raw = localStorage.getItem('tempo_pomodoro_settings');
        if (raw) pomodoroSettings = JSON.parse(raw);
      } catch {
        // ignore
      }

      let mindNotes: any[] = [];
      try {
        const raw = localStorage.getItem('tempo_mind_notes_v1');
        if (raw) mindNotes = JSON.parse(raw);
      } catch {
        // ignore
      }

      const readList = (k: string) => {
        try {
          const v = JSON.parse(localStorage.getItem(k) || '[]');
          return Array.isArray(v) ? v : [];
        } catch {
          return [];
        }
      };
      const mindArrows = readList('tempo_mind_arrows_v1');
      // Tags describe mood drivers, so they only leave the device after this explicit confirmation
      const includeTags = window.confirm('Include wellbeing data (Mind tags and which entries they are on) in this export? Cancel keeps them out of the file.');
      const mindTags = includeTags ? readList('tempo_mind_tags_v1') : undefined;
      let mindTagMap: any = undefined;
      if (includeTags) {
        try {
          mindTagMap = JSON.parse(localStorage.getItem('tempo_mind_tag_map_v1') || '{}');
        } catch {
          mindTagMap = {};
        }
      }
      const mindDas = readList('tempo_mind_das_v1');

      const backupData = {
        version: 1,
        appName: 'Tempo',
        exportedAt: now.toISOString(),
        data: {
          categories,
          tasks,
          habitLogs,
          effortLogs,
          progressMetrics,
          mentalCheckIns,
          burnsEntries,
          burnsSchedule,
          pomodoroSettings,
          mindNotes,
          mindArrows,
          mindDas,
          ...(includeTags ? { mindTags, mindTagMap } : {}),
          trackers: loadTrackers(),
          bookLines: readList('tempo_book_lines_v1'),
          boards: readList('tempo_boards_v1'),
          moodScale: (() => { try { return JSON.parse(localStorage.getItem('tempo_mood_scale_v1') || 'null'); } catch { return null; } })(),
          eventProjects: (() => { try { return JSON.parse(localStorage.getItem('tempo_event_projects_v1') || 'null'); } catch { return null; } })(),
          projectPages: loadPages(),
          archivedProjects: loadArchive(), // notes + checklists + file names; the files themselves stay on this Mac
          theme,
        },
      };

      const jsonStr = JSON.stringify(backupData, null, 2);
      const blob = new Blob([jsonStr], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `tempo-backup-${dateStr}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      setSuccessMessage(`Successfully exported data to tempo-backup-${dateStr}.json`);
      setTimeout(() => setSuccessMessage(null), 4000);
    } catch (err: any) {
      setErrorMessage(`Export failed: ${err.message || 'Unknown error'}`);
    }
  };

  const handleImportClick = () => {
    setErrorMessage(null);
    setSuccessMessage(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
      fileInputRef.current.click();
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const text = event.target?.result as string;
        if (!text) {
          throw new Error('File is empty.');
        }

        const parsed = JSON.parse(text);

        // Validation check
        if (!parsed || typeof parsed !== 'object') {
          throw new Error('Invalid JSON structure.');
        }

        const dataContent = parsed.data || parsed;

        if (!Array.isArray(dataContent.categories) || !Array.isArray(dataContent.tasks)) {
          throw new Error('Missing required tasks or categories list in backup.');
        }

        const confirmed = window.confirm('This will replace all current data. Continue?');
        if (!confirmed) {
          return;
        }

        await importAppData(parsed);
        setSuccessMessage('All data restored successfully!');
        setTimeout(() => {
          onClose();
        }, 1200);
      } catch (err: any) {
        setErrorMessage(
          `Import error: ${err.message || 'Invalid JSON file. Existing data was left untouched.'}`
        );
      }
    };

    reader.onerror = () => {
      setErrorMessage('Could not read the selected file. Existing data was left untouched.');
    };

    reader.readAsText(file);
  };

  const handleMergeClick = () => {
    setErrorMessage(null);
    setSuccessMessage(null);
    if (mergeInputRef.current) {
      mergeInputRef.current.value = '';
      mergeInputRef.current.click();
    }
  };

  /** Adds and updates items from a JSON file. Never deletes anything. Same id = update, new id = add. */
  const handleMergeFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const parsed = JSON.parse(String(event.target?.result || ''));
        const inc = parsed?.data || parsed;
        if (!inc || typeof inc !== 'object') throw new Error('Invalid JSON structure.');
        const incCats: any[] = Array.isArray(inc.categories) ? inc.categories.filter((c: any) => c && c.id) : [];
        const incTasks: any[] = Array.isArray(inc.tasks) ? inc.tasks.filter((t: any) => t && t.id) : [];
        const incPages: any[] = Array.isArray(inc.projectPages) ? inc.projectPages.filter((p: any) => p && p.id) : [];
        if (!incCats.length && !incTasks.length && !incPages.length) {
          throw new Error('Nothing to merge: no categories, tasks or project pages in the file.');
        }

        // Categories: add new ones, keep yours as they are
        const catIds = new Set(categories.map((c) => c.id));
        const newCats = incCats.filter((c) => !catIds.has(c.id));
        const mergedCats = [...categories, ...newCats];

        // Tasks: same id = update fields, new id = add
        const incById = new Map(incTasks.map((t) => [t.id, t]));
        let updated = 0;
        const mergedTasks = tasks.map((t) => {
          const u = incById.get(t.id);
          if (!u) return t;
          incById.delete(t.id);
          updated++;
          return { ...t, ...u };
        });
        const added = [...incById.values()];
        mergedTasks.push(...added);

        // Project pages: add new pages; on existing pages add/replace notes and checklist items by id
        const pages = loadPages();
        const byId = <T extends { id: string }>(a: T[], b: T[]) => {
          const m = new Map(a.map((x) => [x.id, x]));
          b.forEach((x) => m.set(x.id, x));
          return [...m.values()];
        };
        const pageIds = new Set(pages.map((p) => p.id));
        const mergedPages = pages.map((p) => {
          const u = incPages.find((x) => x.id === p.id);
          if (!u) return p;
          return {
            ...p,
            notes: byId(p.notes, Array.isArray(u.notes) ? u.notes : []),
            checklist: byId(p.checklist, Array.isArray(u.checklist) ? u.checklist : []),
            updatedAt: new Date().toISOString(),
          };
        });
        mergedPages.push(...incPages.filter((x) => !pageIds.has(x.id)));

        const ok = window.confirm(
          `Merge this file?\n\nNew projects: ${newCats.length}\nNew tasks: ${added.length}\nUpdated tasks: ${updated}\nProject pages touched: ${incPages.length}\n\nNothing will be deleted.`
        );
        if (!ok) return;

        await importAppData({ categories: mergedCats, tasks: mergedTasks, projectPages: mergedPages });
        setSuccessMessage(`Merged: ${newCats.length} projects, ${added.length} new tasks, ${updated} updated.`);
        setTimeout(() => onClose(), 1500);
      } catch (err: any) {
        setErrorMessage(`Merge error: ${err.message || 'Invalid JSON file.'} Existing data was left untouched.`);
      }
    };
    reader.onerror = () => setErrorMessage('Could not read the selected file. Existing data was left untouched.');
    reader.readAsText(file);
  };

  return createPortal(
    <div className="tm fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm animate-fadeIn">
      <div className="w-full max-w-md apple-panel rounded-2xl shadow-2xl border border-black/10 dark:border-white/10 p-5 space-y-4 animate-scaleUp">
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-[rgba(60,60,67,0.12)] dark:border-white/10">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-lg bg-[#0A84FF]/10 text-[#0A84FF] flex items-center justify-center">
              <Database className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
                Data Backup
              </h3>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-md text-[#6E6E73] hover:text-[#1C1C1E] dark:hover:text-[#F5F5F7] hover:bg-black/5 dark:hover:bg-white/10 transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content info */}
        <div className="text-xs text-[#6E6E73] dark:text-[#A1A1A6] space-y-2">
          <p>
            Backup includes all tasks, habits, reminders, goals, custom categories, CBT thought logs, and timer settings.
          </p>
        </div>

        {/* Status Alerts */}
        {errorMessage && (
          <div className="p-2.5 rounded-xl bg-red-500/10 border border-red-500/20 text-xs text-[#FF3B30] flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMessage}</span>
          </div>
        )}

        {successMessage && (
          <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-xs text-emerald-600 dark:text-emerald-400 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{successMessage}</span>
          </div>
        )}

        {/* Action Buttons */}
        <div className="grid grid-cols-3 gap-2.5 pt-1">
          <button
            onClick={handleExport}
            className="flex flex-col items-center justify-center gap-1.5 p-3.5 rounded-xl apple-subpanel hover:bg-black/5 dark:hover:bg-white/10 transition cursor-pointer group"
          >
            <div className="w-7 h-7 rounded-lg bg-[#0A84FF]/10 text-[#0A84FF] flex items-center justify-center transition group-hover:scale-105">
              <Download className="w-4 h-4" />
            </div>
            <span className="text-xs font-medium text-[#1C1C1E] dark:text-[#F5F5F7]">
              Export data
            </span>
            <span className="text-[10px] text-[#6E6E73] dark:text-[#A1A1A6] text-center">
              Download JSON backup
            </span>
          </button>

          <button
            onClick={handleImportClick}
            className="flex flex-col items-center justify-center gap-1.5 p-3.5 rounded-xl apple-subpanel hover:bg-black/5 dark:hover:bg-white/10 transition cursor-pointer group"
          >
            <div className="w-7 h-7 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center transition group-hover:scale-105">
              <Upload className="w-4 h-4" />
            </div>
            <span className="text-xs font-medium text-[#1C1C1E] dark:text-[#F5F5F7]">
              Import data
            </span>
            <span className="text-[10px] text-[#6E6E73] dark:text-[#A1A1A6] text-center">
              Restore from JSON
            </span>
          </button>

          <button
            onClick={handleMergeClick}
            className="flex flex-col items-center justify-center gap-1.5 p-3.5 rounded-xl apple-subpanel hover:bg-black/5 dark:hover:bg-white/10 transition cursor-pointer group"
          >
            <div className="w-7 h-7 rounded-lg bg-[#A78BFA]/10 text-[#A78BFA] flex items-center justify-center transition group-hover:scale-105">
              <Database className="w-4 h-4" />
            </div>
            <span className="text-xs font-medium text-[#1C1C1E] dark:text-[#F5F5F7]">
              Merge import
            </span>
            <span className="text-[10px] text-[#6E6E73] dark:text-[#A1A1A6] text-center">
              Add plan, keep data
            </span>
          </button>
        </div>

        {/* Hidden File Input */}
        <input
          ref={fileInputRef}
          type="file"
          accept=".json,application/json"
          onChange={handleFileChange}
          className="hidden"
        />
        <input
          ref={mergeInputRef}
          type="file"
          accept=".json,application/json"
          onChange={handleMergeFile}
          className="hidden"
        />

        <div className="pt-2 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={handleClearAll}
            className="px-3.5 py-1.5 rounded-lg bg-red-500/10 text-red-600 dark:text-red-400 text-xs font-medium hover:bg-red-500/20 transition cursor-pointer"
          >
            Clear all tasks and categories
          </button>
          <button
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-lg bg-black/5 dark:bg-white/10 text-[#1C1C1E] dark:text-[#F5F5F7] text-xs font-medium hover:bg-black/10 transition cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
