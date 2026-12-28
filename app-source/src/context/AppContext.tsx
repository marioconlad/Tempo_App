import { replaceTrackers } from '../lib/trackers';
import { useArchive } from '../lib/archive';
import { replacePages } from '../lib/projectStore';
import { replaceArchive } from '../lib/archive';
import { sweepMissed } from '../lib/missed';
import { applyCourseDurations } from '../data/courseDurations';
import { useToday } from '../lib/useToday';
import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, User } from 'firebase/auth';
import {
  collection,
  query,
  where,
  onSnapshot,
  doc,
  setDoc,
  updateDoc,
  deleteDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
  testFirestoreConnection,
} from '../lib/firebase';
import {
  Category,
  Task,
  HabitLog,
  EffortLog,
  TaskUnit,
  ProgressMetric,
  MentalCheckIn,
  NotificationItem,
  ViewMode,
  ThemeMode,
  TaskStatus,
  ItemType,
  HistoryStep,
  BurnsChecklistEntry,
  BurnsScheduleInterval,
} from '../types';
import {
  DEFAULT_CATEGORIES,
  DEFAULT_TASKS,
  generateDefaultHabitLogs,
  generateDefaultProgressMetrics,
  DEFAULT_MENTAL_CHECKINS,
} from '../lib/defaultData';
import { notificationService } from '../lib/notifications';
import { collectDueAlerts, markAlertsSent } from '../lib/deadlineAlerts';
import { sounds } from '../lib/audio';
import { seedCoursesIfNeeded } from '../lib/seedCourses';
import { repairDuplicateTaskIds, generateUniqueId } from '../lib/repairTaskIds';

export const isMenCategory = (catIdOrType?: string): boolean => {
  if (!catIdOrType) return false;
  const upper = String(catIdOrType).toUpperCase().trim();
  return upper === 'CAT_MEN' || upper === 'MEN';
};

interface ModalState {
  isTaskOpen: boolean;
  editingTask?: Task | null;
  defaultCategory?: string;
  defaultType?: ItemType;
  defaultStatus?: TaskStatus;
  defaultDueDate?: string;
  defaultDueTime?: string;
  isCategoryOpen: boolean;
  editingCategory?: Category | null;
  isProgressOpen: boolean;
  progressCategory?: string;
  isNotificationCenterOpen: boolean;
  isMentalCheckInOpen: boolean;
  isLegendOpen: boolean;
  isGuideOpen: boolean;
}

export interface UndoToastState {
  id: string;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}

interface AppContextType {
  user: User | null;
  isAuthLoading: boolean;
  categories: Category[];
  displayCategories: Category[]; // Excludes MEN category for general views
  isMenCategory: (catIdOrType?: string) => boolean;
  tasks: Task[];
  habitLogs: HabitLog[];
  effortLogs: EffortLog[];
  addEffortLog: (entry: Omit<EffortLog, 'id' | 'createdAt'>) => string;
  removeEffortLog: (id: string) => void;
  updateEffortLog: (id: string, patch: Partial<EffortLog>) => void;
  progressMetrics: ProgressMetric[];
  mentalCheckIns: MentalCheckIn[];
  notifications: NotificationItem[];
  unreadNotificationCount: number;
  viewMode: ViewMode;
  selectedCategory: string;
  theme: ThemeMode;
  syncStatus: 'synced' | 'syncing' | 'offline' | 'local';
  lastSyncedAt: Date | null;
  
  // Navigation & Modals
  setViewMode: (mode: ViewMode) => void;
  setSelectedCategory: (catId: string) => void;
  setTheme: (theme: ThemeMode) => void;
  modalState: ModalState;
  openTaskModal: (
    task?: Task | null,
    defaultCategory?: string,
    defaultType?: ItemType,
    defaultStatus?: TaskStatus,
    defaultDueDate?: string,
    defaultDueTime?: string
  ) => void;
  closeTaskModal: () => void;
  openCategoryModal: (cat?: Category | null) => void;
  closeCategoryModal: () => void;
  openProgressModal: (categoryId?: string) => void;
  closeProgressModal: () => void;
  openNotificationCenter: () => void;
  closeNotificationCenter: () => void;
  openMentalModal: () => void;
  closeMentalModal: () => void;
  openLegendModal: () => void;
  closeLegendModal: () => void;
  openGuideModal: () => void;
  closeGuideModal: () => void;

  // Burns Depression Checklist Modal & State
  isBurnsModalOpen: boolean;
  editingBurnsEntry: BurnsChecklistEntry | null;
  openBurnsModal: (entry?: BurnsChecklistEntry | null) => void;
  closeBurnsModal: () => void;
  burnsEntries: BurnsChecklistEntry[];
  addBurnsEntry: (data: Omit<BurnsChecklistEntry, 'id' | 'createdAt' | 'updatedAt'>) => Promise<BurnsChecklistEntry>;
  updateBurnsEntry: (id: string, updates: Partial<BurnsChecklistEntry>) => Promise<void>;
  deleteBurnsEntry: (id: string) => Promise<void>;
  burnsSchedule: BurnsScheduleInterval;
  setBurnsSchedule: (schedule: BurnsScheduleInterval) => void;
  isBurnsDue: boolean;
  nextBurnsDueDate: string | null;

  // Actions
  addTask: (data: Partial<Task>) => Promise<string>;
  updateTask: (taskId: string, updates: Partial<Task>, customHistoryDesc?: string) => Promise<void>;
  reorderTasks: (
    updates: { id: string; status?: TaskStatus; order: number; completed?: boolean; dueDate?: string; dueTime?: string }[],
    customDesc?: string
  ) => Promise<void>;
  deleteTask: (taskId: string) => Promise<void>;
  toggleTaskCompletion: (taskId: string) => Promise<void>;
  duplicateTask: (taskId: string) => Promise<void>;
  addCategory: (data: Partial<Category>) => Promise<string>;
  addTasksBulk: (list: Partial<Task>[]) => Promise<string[]>;
  updateCategory: (catId: string, updates: Partial<Category>) => Promise<void>;
  deleteCategory: (catId: string) => Promise<void>;
  logHabit: (taskId: string, date: string, completed: boolean, value?: number, note?: string) => Promise<void>;
  logProgress: (categoryId: string, value: number, date?: string, note?: string, taskId?: string) => Promise<void>;
  addMentalCheckIn: (checkIn: Partial<MentalCheckIn>) => Promise<string>;
  deleteMentalCheckIn: (id: string) => Promise<void>;
  
  // Bulk operations
  bulkUpdateTasks: (taskIds: string[], updates: Partial<Task>, description?: string) => Promise<void>;
  bulkDeleteTasks: (taskIds: string[]) => Promise<void>;
  patchTasks: (patches: { id: string; updates: Partial<Task> }[], description?: string) => Promise<void>;
  pasteTasks: (items: Task[]) => Promise<string[]>;
  restoreTasks: (items: Task[]) => Promise<void>; // put back exact tasks (same ids), used by Undo of bulk changes
  mergeSplitTasks: () => number;
  restoreBeforeMerge: () => boolean;
  bulkSetDate: (taskIds: string[], date?: string) => Promise<void>;
  bulkClearDateTime: (taskIds: string[], timeOnly?: boolean) => Promise<void>;
  bulkSetWellbeing: (taskIds: string[], wellbeing: boolean) => Promise<void>;
  saveCurrentOrderAsManual: (orderedTasks: Task[], description?: string) => Promise<void>;

  // Undo / Redo
  undo: () => Promise<void>;
  redo: () => Promise<void>;
  canUndo: boolean;
  canRedo: boolean;
  nextUndoDescription: string;
  nextRedoDescription: string;
  undoToast: UndoToastState | null;
  triggerToast: (message: string, actionLabel?: string, onAction?: () => void) => void;
  clearUndoToast: () => void;

  // Auth & Cloud
  signInWithGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;
  triggerTestNotification: () => void;
  markNotificationRead: (id: string) => void;
  clearNotifications: () => void;
  importAppData: (data: any, includeWellbeing?: boolean) => Promise<void>;
}

const AppContext = createContext<AppContextType | null>(null);

const STORAGE_KEYS = {
  CATEGORIES: 'focusflow_categories_caps_v3',
  TASKS: 'focusflow_tasks_caps_v3',
  HABIT_LOGS: 'focusflow_habit_logs_caps_v3',
  EFFORT_LOGS: 'tempo_effort_logs_v1',
  METRICS: 'focusflow_metrics_caps_v3',
  MENTAL_CHECKINS: 'focusflow_mental_checkins_v1',
  NOTIFICATIONS: 'focusflow_notifications_v1',
  THEME: 'tempo_theme_mode_v2',
  HISTORY: 'tempo_undo_history_v1',
  BURNS_CHECKLIST: 'tempo_burns_checklist_v1',
  BURNS_SCHEDULE: 'tempo_burns_schedule_v1',
};

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [isAuthLoading, setIsAuthLoading] = useState(true);
  const [syncStatus, setSyncStatus] = useState<'synced' | 'syncing' | 'offline' | 'local'>('local');
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);

  // Core Data States with Automatic Migration & One-time Course Seeding
  const initialData = useMemo(() => {
    let initialCats: Category[] = [];
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.CATEGORIES);
      const parsed: Category[] = saved ? JSON.parse(saved) : DEFAULT_CATEGORIES;
      initialCats = parsed.map((cat) => ({
        ...cat,
        monthlyTaskGoal: cat.monthlyTaskGoal ?? 20,
      }));
    } catch {
      initialCats = DEFAULT_CATEGORIES;
    }

    let initialTaskList: Task[] = [];
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.TASKS);
      const parsed: Task[] = saved ? JSON.parse(saved) : DEFAULT_TASKS;
      initialTaskList = parsed.map((t) => {
        if ((t.itemType as any) === 'habit') {
          return { ...t, itemType: 'reminder' as ItemType };
        }
        return t;
      });
    } catch {
      initialTaskList = DEFAULT_TASKS;
    }

    const seeded = seedCoursesIfNeeded(initialCats, initialTaskList);

    // One-time startup repair: ensure all task IDs are unique (crypto.randomUUID())
    const repaired = repairDuplicateTaskIds(seeded.updatedTasks);
    if (repaired.didRepair) {
      try {
        localStorage.setItem(STORAGE_KEYS.TASKS, JSON.stringify(repaired.repairedTasks));
      } catch (e) {
        console.warn('Could not save repaired tasks to localStorage', e);
      }
    }

    if (seeded.didSeed) {
      try {
        localStorage.setItem(STORAGE_KEYS.CATEGORIES, JSON.stringify(seeded.updatedCategories));
        if (!repaired.didRepair) {
          localStorage.setItem(STORAGE_KEYS.TASKS, JSON.stringify(repaired.repairedTasks));
        }
      } catch (e) {
        console.warn('Could not save seeded data to localStorage', e);
      }
    }

    return {
      updatedCategories: seeded.updatedCategories,
      updatedTasks: repaired.repairedTasks,
      didSeed: seeded.didSeed,
    };
  }, []);

  const [categories, setCategories] = useState<Category[]>(initialData.updatedCategories);
  const [tasks, setTasks] = useState<Task[]>(initialData.updatedTasks);
  // Always-current copy of tasks so back-to-back actions (e.g. agent applying several changes) never work from a stale list
  const tasksRef = useRef<Task[]>(initialData.updatedTasks);
  tasksRef.current = tasks;

  // Filter out MEN category for standard views (Reminders, Calendar, Board, Report)
  const archivedNow = useArchive();
  const displayCategories = useMemo(() => {
    // archived projects live only in the Archive: no pickers, menus, filters or totals
    return categories.filter(
      (c) => !isMenCategory(c.id) && !isMenCategory(c.type) && !isMenCategory(c.name) && !archivedNow.has('cat:' + c.id)
    );
  }, [categories, archivedNow.list]); // eslint-disable-line react-hooks/exhaustive-deps

  const [habitLogs, setHabitLogs] = useState<HabitLog[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.HABIT_LOGS);
      return saved ? JSON.parse(saved) : generateDefaultHabitLogs();
    } catch {
      return generateDefaultHabitLogs();
    }
  });

  const [effortLogs, setEffortLogs] = useState<EffortLog[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.EFFORT_LOGS);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.EFFORT_LOGS, JSON.stringify(effortLogs));
    } catch {
      /* ignore */
    }
  }, [effortLogs]);
  const addEffortLog = (entry: Omit<EffortLog, 'id' | 'createdAt'>): string => {
    const id = `effort_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    setEffortLogs((prev) => [...prev, { ...entry, id, createdAt: new Date().toISOString() }]);
    return id;
  };
  const removeEffortLog = (id: string) => setEffortLogs((prev) => prev.filter((e) => e.id !== id));
  const updateEffortLog = (id: string, patch: Partial<EffortLog>) => setEffortLogs((prev) => prev.map((e) => (e.id === id ? { ...e, ...patch } : e)));

  const [progressMetrics, setProgressMetrics] = useState<ProgressMetric[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.METRICS);
      return saved ? JSON.parse(saved) : generateDefaultProgressMetrics();
    } catch {
      return generateDefaultProgressMetrics();
    }
  });

  const [mentalCheckIns, setMentalCheckIns] = useState<MentalCheckIn[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.MENTAL_CHECKINS);
      return saved ? JSON.parse(saved) : DEFAULT_MENTAL_CHECKINS;
    } catch {
      return DEFAULT_MENTAL_CHECKINS;
    }
  });

  const [notifications, setNotifications] = useState<NotificationItem[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.NOTIFICATIONS);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  // Undo / Redo Stacks (persisted across reloads, max 100 entries)
  const [undoStack, setUndoStack] = useState<HistoryStep[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.HISTORY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed.undo)) return parsed.undo.slice(-100);
      }
    } catch {
      // ignore
    }
    return [];
  });

  const [redoStack, setRedoStack] = useState<HistoryStep[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.HISTORY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed.redo)) return parsed.redo.slice(-100);
      }
    } catch {
      // ignore
    }
    return [];
  });

  const [undoToast, setUndoToast] = useState<UndoToastState | null>(null);
  const undoToastTimerRef = useRef<any>(null);

  const clearUndoToast = useCallback(() => {
    if (undoToastTimerRef.current) {
      clearTimeout(undoToastTimerRef.current);
      undoToastTimerRef.current = null;
    }
    setUndoToast(null);
  }, []);

  const triggerToast = useCallback(
    (message: string, actionLabel = 'Undo', onAction?: () => void) => {
      clearUndoToast();
      const id = 'toast_' + Date.now();
      setUndoToast({
        id,
        message,
        actionLabel,
        onAction,
      });
      undoToastTimerRef.current = setTimeout(() => {
        setUndoToast(null);
      }, 5000);
    },
    [clearUndoToast]
  );

  // Persist history stacks
  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_KEYS.HISTORY,
        JSON.stringify({
          undo: undoStack.slice(-100),
          redo: redoStack.slice(-100),
        })
      );
    } catch (e) {
      console.warn('History storage limit', e);
    }
  }, [undoStack, redoStack]);

  // Push new history step
  const pushHistory = useCallback(
    (
      description: string,
      tasksBefore: Task[],
      tasksAfter: Task[],
      categoriesBefore?: Category[],
      categoriesAfter?: Category[]
    ) => {
      const step: HistoryStep = {
        id: 'hist_' + Date.now() + '_' + Math.random().toString(36).substr(2, 4),
        description,
        timestamp: Date.now(),
        tasksBefore,
        tasksAfter,
        categoriesBefore,
        categoriesAfter,
      };

      setUndoStack((prev) => [...prev.slice(-99), step]);
      setRedoStack([]); // New action clears redo stack
    },
    []
  );

  // Core Undo Execution
  const undo = useCallback(async () => {
    if (undoStack.length === 0) return;
    const lastStep = undoStack[undoStack.length - 1];
    setUndoStack((prev) => prev.slice(0, -1));
    setRedoStack((prev) => [...prev.slice(-99), lastStep]);

    // Apply tasksBefore & categoriesBefore
    setTasks(lastStep.tasksBefore);
    if (!user) {
      localStorage.setItem(STORAGE_KEYS.TASKS, JSON.stringify(lastStep.tasksBefore));
    } else {
      try {
        const batch = writeBatch(db);
        lastStep.tasksBefore.forEach((t) => {
          batch.set(doc(db, 'tasks', t.id), t);
        });
        await batch.commit();
      } catch (err) {
        console.error('Error undoing tasks to firestore', err);
      }
    }

    if (lastStep.categoriesBefore) {
      setCategories(lastStep.categoriesBefore);
      if (!user) {
        localStorage.setItem(STORAGE_KEYS.CATEGORIES, JSON.stringify(lastStep.categoriesBefore));
      }
    }

    triggerToast(`Undone: ${lastStep.description}`, 'Redo', () => {
      redo();
    });
  }, [undoStack, user, triggerToast]);

  // Core Redo Execution
  const redo = useCallback(async () => {
    if (redoStack.length === 0) return;
    const nextStep = redoStack[redoStack.length - 1];
    setRedoStack((prev) => prev.slice(0, -1));
    setUndoStack((prev) => [...prev.slice(-99), nextStep]);

    // Apply tasksAfter & categoriesAfter
    setTasks(nextStep.tasksAfter);
    if (!user) {
      localStorage.setItem(STORAGE_KEYS.TASKS, JSON.stringify(nextStep.tasksAfter));
    } else {
      try {
        const batch = writeBatch(db);
        nextStep.tasksAfter.forEach((t) => {
          batch.set(doc(db, 'tasks', t.id), t);
        });
        await batch.commit();
      } catch (err) {
        console.error('Error redoing tasks to firestore', err);
      }
    }

    if (nextStep.categoriesAfter) {
      setCategories(nextStep.categoriesAfter);
      if (!user) {
        localStorage.setItem(STORAGE_KEYS.CATEGORIES, JSON.stringify(nextStep.categoriesAfter));
      }
    }

    triggerToast(`Redone: ${nextStep.description}`, 'Undo', () => {
      undo();
    });
  }, [redoStack, user, triggerToast]);

  const canUndo = undoStack.length > 0;
  const canRedo = redoStack.length > 0;
  const nextUndoDescription = undoStack[undoStack.length - 1]?.description || '';
  const nextRedoDescription = redoStack[redoStack.length - 1]?.description || '';

  // Keyboard shortcut handler for Undo (Cmd+Z / Ctrl+Z) and Redo (Cmd+Shift+Z / Cmd+Y / Ctrl+Y)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Don't intercept when user is typing in an input, textarea, or contentEditable element
      const activeEl = document.activeElement;
      if (
        activeEl &&
        (activeEl.tagName === 'INPUT' ||
          activeEl.tagName === 'TEXTAREA' ||
          (activeEl as HTMLElement).isContentEditable)
      ) {
        return;
      }

      const isMac = navigator.platform.toUpperCase().indexOf('MAC') >= 0;
      const isCmdOrCtrl = isMac ? e.metaKey : e.ctrlKey;

      if (!isCmdOrCtrl) return;
      if ((window as any).__tempoUndo) return; // an open whiteboard has its own undo

      if (e.key === 'z' || e.key === 'Z') {
        if (e.shiftKey) {
          // Redo
          e.preventDefault();
          redo();
        } else {
          // Undo
          e.preventDefault();
          undo();
        }
      } else if (e.key === 'y' || e.key === 'Y') {
        // Redo (Windows / Linux standard Ctrl+Y)
        e.preventDefault();
        redo();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [undo, redo]);

  // Electron IPC bridge listener
  useEffect(() => {
    const electronAPI = (window as any).electronAPI;
    if (electronAPI) {
      const unsubUndo = electronAPI.onUndo(() => {
        const activeEl = document.activeElement;
        if (
          activeEl &&
          (activeEl.tagName === 'INPUT' ||
            activeEl.tagName === 'TEXTAREA' ||
            (activeEl as HTMLElement).isContentEditable)
        ) {
          document.execCommand('undo');
          return;
        }
        if ((window as any).__tempoUndo) {
          (window as any).__tempoUndo();
          return;
        }
        undo();
      });

      const unsubRedo = electronAPI.onRedo(() => {
        const activeEl = document.activeElement;
        if (
          activeEl &&
          (activeEl.tagName === 'INPUT' ||
            activeEl.tagName === 'TEXTAREA' ||
            (activeEl as HTMLElement).isContentEditable)
        ) {
          document.execCommand('redo');
          return;
        }
        if ((window as any).__tempoRedo) {
          (window as any).__tempoRedo();
          return;
        }
        redo();
      });

      return () => {
        if (typeof unsubUndo === 'function') unsubUndo();
        if (typeof unsubRedo === 'function') unsubRedo();
      };
    }
  }, [undo, redo]);

  // UI Navigation State
  const [viewMode, setViewMode] = useState<ViewMode>('agent');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [theme, setThemeState] = useState<ThemeMode>(() => {
    return (localStorage.getItem(STORAGE_KEYS.THEME) as ThemeMode) || 'system';
  });

  // Modals state
  const [modalState, setModalState] = useState<ModalState>({
    isTaskOpen: false,
    editingTask: null,
    isCategoryOpen: false,
    editingCategory: null,
    isProgressOpen: false,
    isNotificationCenterOpen: false,
    isMentalCheckInOpen: false,
    isLegendOpen: false,
    isGuideOpen: false,
  });

  // Burns Depression Checklist (stored locally only, never in Firestore or external APIs)
  const [burnsEntries, setBurnsEntries] = useState<BurnsChecklistEntry[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.BURNS_CHECKLIST);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [burnsSchedule, setBurnsScheduleState] = useState<BurnsScheduleInterval>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.BURNS_SCHEDULE) as BurnsScheduleInterval;
      return saved === '1_week' || saved === '2_weeks' || saved === '1_month' ? saved : '1_week';
    } catch {
      return '1_week';
    }
  });

  const [isBurnsModalOpen, setIsBurnsModalOpen] = useState(false);
  const [editingBurnsEntry, setEditingBurnsEntry] = useState<BurnsChecklistEntry | null>(null);

  const openBurnsModal = useCallback((entry?: BurnsChecklistEntry | null) => {
    setEditingBurnsEntry(entry || null);
    setIsBurnsModalOpen(true);
  }, []);

  const closeBurnsModal = useCallback(() => {
    setIsBurnsModalOpen(false);
    setEditingBurnsEntry(null);
  }, []);

  const setBurnsSchedule = useCallback((schedule: BurnsScheduleInterval) => {
    setBurnsScheduleState(schedule);
    try {
      localStorage.setItem(STORAGE_KEYS.BURNS_SCHEDULE, schedule);
    } catch (e) {
      console.warn(e);
    }
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.BURNS_CHECKLIST, JSON.stringify(burnsEntries));
    } catch (e) {
      console.warn('Failed saving Burns checklist to localStorage', e);
    }
  }, [burnsEntries]);

  const addBurnsEntry = async (data: Omit<BurnsChecklistEntry, 'id' | 'createdAt' | 'updatedAt'>) => {
    const newEntry: BurnsChecklistEntry = {
      ...data,
      id: generateUniqueId('burns'),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    setBurnsEntries((prev) => [newEntry, ...prev]);
    return newEntry;
  };

  const updateBurnsEntry = async (id: string, updates: Partial<BurnsChecklistEntry>) => {
    setBurnsEntries((prev) =>
      prev.map((e) => (e.id === id ? { ...e, ...updates, updatedAt: new Date().toISOString() } : e))
    );
  };

  const deleteBurnsEntry = async (id: string) => {
    const target = burnsEntries.find((e) => e.id === id);
    if (!target) return;
    const prev = [...burnsEntries];
    setBurnsEntries((current) => current.filter((e) => e.id !== id));
    triggerToast('Burns checklist entry deleted', 'Undo', () => {
      setBurnsEntries(prev);
    });
  };

  const { isBurnsDue, nextBurnsDueDate } = useMemo(() => {
    if (burnsEntries.length === 0) {
      return { isBurnsDue: true, nextBurnsDueDate: 'Today' };
    }
    const latestDateStr = burnsEntries[0].date;
    const [y, m, d] = latestDateStr.split('-').map(Number);
    const latest = new Date(y, m - 1, d);
    const intervalDays = burnsSchedule === '1_month' ? 30 : burnsSchedule === '2_weeks' ? 14 : 7;
    const nextDue = new Date(latest.getTime() + intervalDays * 24 * 60 * 60 * 1000);
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const isDue = today.getTime() >= nextDue.getTime();
    return {
      isBurnsDue: isDue,
      nextBurnsDueDate: nextDue.toISOString().split('T')[0],
    };
  }, [burnsEntries, burnsSchedule]);

  // Theme application
  const setTheme = useCallback((newTheme: ThemeMode) => {
    setThemeState(newTheme);
    localStorage.setItem(STORAGE_KEYS.THEME, newTheme);
    const root = document.documentElement;
    if (newTheme === 'dark') {
      root.classList.add('dark');
    } else if (newTheme === 'light') {
      root.classList.remove('dark');
    } else {
      const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
      if (prefersDark) {
        root.classList.add('dark');
      } else {
        root.classList.remove('dark');
      }
    }
  }, []);

  useEffect(() => {
    setTheme(theme);
    // In "system" mode follow macOS appearance changes (for example day to night) while the app is open
    if (theme !== 'system') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => setTheme('system');
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [theme, setTheme]);

  // Persist locally
  useEffect(() => {
    if (!user) {
      localStorage.setItem(STORAGE_KEYS.CATEGORIES, JSON.stringify(categories));
    }
  }, [categories, user]);

  useEffect(() => {
    if (!user) {
      localStorage.setItem(STORAGE_KEYS.TASKS, JSON.stringify(tasks));
    }
  }, [tasks, user]);

  // Course modules get their real length once (see src/data/courseDurations.ts)
  useEffect(() => {
    const next = applyCourseDurations(tasks, categories);
    if (!next) return;
    setTasks(next);
    if (user) {
      const batch = writeBatch(db);
      next.filter((t, i) => t !== tasks[i]).forEach((t) => batch.update(doc(db, 'tasks', t.id), { duration: t.duration ?? null, updatedAt: t.updatedAt }));
      batch.commit().catch(() => {});
    }
  }, [tasks, categories, user]);

  // Missed items go back to the backlog (with "!") once their day has passed
  const sweepDay = useToday();
  useEffect(() => {
    const next = sweepMissed(tasks, sweepDay);
    if (!next) return;
    setTasks(next);
    if (user) {
      const changed = next.filter((t, i) => t !== tasks[i]);
      const batch = writeBatch(db);
      changed.forEach((t) => batch.update(doc(db, 'tasks', t.id), { missedFrom: t.missedFrom ?? null, dueDate: t.dueDate ?? null, dueTime: t.dueTime ?? null, status: t.status, updatedAt: t.updatedAt }));
      batch.commit().catch(() => {});
    }
  }, [tasks, sweepDay, user]);

  useEffect(() => {
    if (!user) {
      localStorage.setItem(STORAGE_KEYS.HABIT_LOGS, JSON.stringify(habitLogs));
    }
  }, [habitLogs, user]);

  useEffect(() => {
    if (!user) {
      localStorage.setItem(STORAGE_KEYS.METRICS, JSON.stringify(progressMetrics));
    }
  }, [progressMetrics, user]);

  useEffect(() => {
    if (!user) {
      localStorage.setItem(STORAGE_KEYS.MENTAL_CHECKINS, JSON.stringify(mentalCheckIns));
    }
  }, [mentalCheckIns, user]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.NOTIFICATIONS, JSON.stringify(notifications));
  }, [notifications]);

  // Push notifications listener
  useEffect(() => {
    const unsub = notificationService.subscribe((newItem) => {
      setNotifications((prev) => [newItem, ...prev.slice(0, 49)]);
    });
    return unsub;
  }, []);

  useEffect(() => {
    testFirestoreConnection();
  }, []);

  // Firebase Auth listener
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      setUser(currentUser);
      setIsAuthLoading(false);

      if (currentUser) {
        setSyncStatus('syncing');
        // Initial setup for categories if none exist
        try {
          const catRef = collection(db, 'categories');
          const catSnap = await onSnapshot(query(catRef, where('userId', '==', currentUser.uid)), (snap) => {
            if (snap.empty) {
              const batch = writeBatch(db);
              DEFAULT_CATEGORIES.forEach((cat) => {
                const docRef = doc(db, 'categories', cat.id);
                batch.set(docRef, { ...cat, userId: currentUser.uid });
              });
              batch.commit();
            } else {
              const userCats = snap.docs.map((d) => d.data() as Category);
              setCategories(userCats);
            }
          });

          // Sync tasks
          const taskRef = collection(db, 'tasks');
          onSnapshot(query(taskRef, where('userId', '==', currentUser.uid)), (snap) => {
            const userTasks = snap.docs.map((d) => {
              const data = d.data() as Task;
              if ((data.itemType as any) === 'habit') {
                return { ...data, itemType: 'reminder' as ItemType };
              }
              return data;
            });
            setTasks(userTasks);
            setSyncStatus('synced');
            setLastSyncedAt(new Date());
          });

          return () => {
            catSnap();
          };
        } catch (e) {
          console.error(e);
          setSyncStatus('offline');
        }
      } else {
        setSyncStatus('local');
      }
    });

    return () => unsubscribe();
  }, []);

  // Check scheduled tasks for reminders every 30s
  useEffect(() => {
    const interval = setInterval(() => {
      const now = new Date();
      const currentHours = String(now.getHours()).padStart(2, '0');
      const currentMinutes = String(now.getMinutes()).padStart(2, '0');
      const currentTimeStr = `${currentHours}:${currentMinutes}`;
      const todayDateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

      tasks.forEach((task) => {
        if (
          !task.completed &&
          task.reminderEnabled &&
          task.dueDate === todayDateStr &&
          task.dueTime === currentTimeStr
        ) {
          const alreadyNotified = notifications.some(
            (n) => n.taskId === task.id && n.timestamp.startsWith(todayDateStr)
          );
          if (!alreadyNotified) {
            notificationService.notify(
              `Reminder: ${task.title}`,
              task.description || `Scheduled for today at ${task.dueTime}.`,
              task.id
            );
          }
        }
      });
    }, 30000);

    return () => clearInterval(interval);
  }, [tasks, notifications]);

  // Deadline and event alerts (also catches up shortly after the app opens)
  useEffect(() => {
    const run = () => {
      const due = collectDueAlerts(tasks);
      if (due.length === 0) return;
      markAlertsSent(due.map((d) => d.key));
      due.forEach((d) => notificationService.notify(d.title, d.body, d.taskId));
    };
    run();
    const interval = setInterval(run, 60000);
    return () => clearInterval(interval);
  }, [tasks]);

  // --- CRUD ACTIONS ---

  // 1. ADD TASK (Empty date, time, duration by default; push enabled only if date & time are set)
  const buildTask = (data: Partial<Task>, uidIn?: string): Task => {
    const uid = uidIn || (user ? user.uid : 'local');
    const newId = generateUniqueId('task');

    // Push notification only valid if both date and time exist
    const hasDateTime = Boolean(data.dueDate && data.dueTime);
    const reminderEnabled = hasDateTime ? (data.reminderEnabled ?? true) : false;

    const newTask: Task = {
      id: newId,
      userId: uid,
      categoryId: data.categoryId || (displayCategories[0]?.id ?? 'cat_COD'),
      title: data.title || 'Untitled Item',
      description: data.description || '',
      link: data.link || undefined,
      wellbeing: Boolean(data.wellbeing),
      itemType: (data.itemType === ('habit' as any) ? 'reminder' : data.itemType) || 'reminder',
      status: data.status || 'todo',
      priority: data.priority || 'medium',
      dueDate: data.dueDate || undefined, // NO default date!
      dueTime: data.dueTime || undefined, // NO default time!
      duration: data.duration !== undefined ? data.duration : undefined, // NO default duration!
      frequency: data.frequency || 'once',
      targetValue: data.targetValue,
      currentValue: data.currentValue || 0,
      unit: data.unit,
      reminderEnabled,
      streakCount: data.streakCount || 0,
      bestStreak: data.bestStreak || 0,
      order: data.order !== undefined ? data.order : 0,
      completed: data.status === 'completed' || false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      // planning fields: only written when set, so Firestore never sees undefined values
      ...(data.scheduledStart ? { scheduledStart: data.scheduledStart } : {}),
      ...(data.dependencies?.length ? { dependencies: [...data.dependencies] } : {}),
      ...(data.locked ? { locked: true } : {}),
      ...(data.energyType ? { energyType: data.energyType } : {}),
      ...(data.totalMinutes ? { totalMinutes: data.totalMinutes } : {}),
      ...(data.units?.length ? { units: data.units.map((u) => ({ id: u.id, minutes: u.minutes, ...(u.date ? { date: u.date } : {}), ...(data.status === 'completed' ? { done: true } : {}) })) } : {}),
    };
    return newTask;
  };

  const addTask = async (data: Partial<Task>) => {
    const newTask = buildTask(data);
    const newId = newTask.id;
    const prevTasks = [...tasksRef.current];
    const nextTasks = [newTask, ...prevTasks];

    if (user) {
      try {
        await setDoc(doc(db, 'tasks', newId), newTask);
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `tasks/${newId}`);
      }
    } else {
      tasksRef.current = nextTasks;
      setTasks(nextTasks);
    }

    pushHistory(`Created "${newTask.title}"`, prevTasks, nextTasks);

    if (newTask.reminderEnabled && newTask.dueDate && newTask.dueTime) {
      notificationService.notify(
        'Reminder Scheduled',
        `"${newTask.title}" is set for ${newTask.dueDate} ${newTask.dueTime}`.trim()
      );
    }
    return newId;
  };

  /** Adds many items in ONE save, one render, one undo step and one summary: no sound or notification per item. */
  const addTasksBulk = async (list: Partial<Task>[]): Promise<string[]> => {
    if (list.length === 0) return [];
    const uid = user ? user.uid : 'local';
    const made = list.map((d) => buildTask(d, uid));
    const prevTasks = [...tasksRef.current];
    const nextTasks = [...made, ...prevTasks];
    if (user) {
      try {
        for (let i = 0; i < made.length; i += 400) {
          const batch = writeBatch(db);
          made.slice(i, i + 400).forEach((c) => batch.set(doc(db, 'tasks', c.id), c));
          await batch.commit();
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, 'tasks/bulk');
      }
    } else {
      tasksRef.current = nextTasks;
      setTasks(nextTasks);
    }
    pushHistory(`Added ${made.length} item${made.length > 1 ? 's' : ''}`, prevTasks, nextTasks);
    return made.map((t) => t.id);
  };

  const updateTask = async (taskId: string, updates: Partial<Task>, customHistoryDesc?: string) => {
    const timestamp = new Date().toISOString();
    const cleanUpdates = { ...updates, updatedAt: timestamp };

    // A finished item moved to another day counts as done on that day (Report, Board, counters)
    const before = tasksRef.current.find((t) => t.id === taskId);
    if (before?.completed && updates.dueDate && updates.dueDate !== before.dueDate && !('completedAt' in updates) && updates.completed !== false) {
      const [y, m, d] = updates.dueDate.split('-').map(Number);
      cleanUpdates.completedAt = new Date(y, m - 1, d, 12).toISOString();
    }

    // Clean habit type if passed
    if ((cleanUpdates.itemType as any) === 'habit') {
      cleanUpdates.itemType = 'reminder';
    }

    // Disable reminder if date or time cleared
    if (cleanUpdates.dueDate === '' || cleanUpdates.dueDate === undefined || cleanUpdates.dueTime === '' || cleanUpdates.dueTime === undefined) {
      if (cleanUpdates.reminderEnabled) {
        cleanUpdates.reminderEnabled = false;
      }
    }

    const prevTasks = [...tasksRef.current];
    const nextTasks = prevTasks.map((t) => (t.id === taskId ? { ...t, ...cleanUpdates } : t));

    if (user) {
      try {
        await updateDoc(doc(db, 'tasks', taskId), cleanUpdates);
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `tasks/${taskId}`);
      }
    } else {
      tasksRef.current = nextTasks;
      setTasks(nextTasks);
    }

    const desc = customHistoryDesc || `Updated "${prevTasks.find((t) => t.id === taskId)?.title || 'task'}"`;
    pushHistory(desc, prevTasks, nextTasks);
  };

  const reorderTasks = async (
    updates: { id: string; status?: TaskStatus; order: number; completed?: boolean; dueDate?: string; dueTime?: string }[],
    customDesc = 'Reordered tasks'
  ) => {
    const timestamp = new Date().toISOString();
    const updateMap = new Map(updates.map((u) => [u.id, u]));

    const prevTasks = [...tasks];
    const nextTasks = prevTasks.map((t) => {
      const u = updateMap.get(t.id);
      if (u) {
        const nextCompleted = u.completed !== undefined ? u.completed : t.completed;
        return {
          ...t,
          ...(u.status !== undefined ? { status: u.status } : {}),
          ...(u.order !== undefined ? { order: u.order } : {}),
          ...(u.dueDate !== undefined ? { dueDate: u.dueDate || undefined } : {}),
          ...(u.dueTime !== undefined ? { dueTime: u.dueTime || undefined } : {}),
          completed: nextCompleted,
          updatedAt: timestamp,
        };
      }
      return t;
    });

    setTasks(nextTasks);

    if (user) {
      try {
        const batch = writeBatch(db);
        updates.forEach((u) => {
          const docRef = doc(db, 'tasks', u.id);
          const fields: Record<string, any> = {
            order: u.order,
            updatedAt: timestamp,
          };
          if (u.status !== undefined) fields.status = u.status;
          if (u.completed !== undefined) fields.completed = u.completed;
          if (u.dueDate !== undefined) fields.dueDate = u.dueDate || null;
          if (u.dueTime !== undefined) fields.dueTime = u.dueTime || null;
          batch.update(docRef, fields);
        });
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, 'tasks/batch');
      }
    }

    pushHistory(customDesc, prevTasks, nextTasks);
  };

  const deleteTask = async (taskId: string) => {
    const target = tasks.find((t) => t.id === taskId);
    if (!target) return;

    const prevTasks = [...tasksRef.current];
    const nextTasks = prevTasks.filter((t) => t.id !== taskId);

    if (user) {
      try {
        await deleteDoc(doc(db, 'tasks', taskId));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `tasks/${taskId}`);
      }
    } else {
      tasksRef.current = nextTasks;
      setTasks(nextTasks);
    }

    pushHistory(`Deleted "${target.title}"`, prevTasks, nextTasks);
    triggerToast(`Deleted "${target.title}"`, 'Undo', () => {
      undo();
    });
  };

  const duplicateTask = async (taskId: string) => {
    const original = tasks.find((t) => t.id === taskId);
    if (!original) return;

    await addTask({
      ...original,
      title: `${original.title} (Copy)`,
      units: original.units?.map((u, i) => ({ id: `u_${Date.now().toString(36)}_${i}`, minutes: u.minutes, ...(u.date ? { date: u.date } : {}) })),
      order: (original.order ?? 0) + 1,
      completed: false,
      completedAt: undefined,
    });
  };

  const toggleTaskCompletion = async (taskId: string) => {
    const task = tasks.find((t) => t.id === taskId);
    if (!task) return;

    const nextCompleted = !task.completed;
    const nowStr = new Date().toISOString().split('T')[0];

    if (nextCompleted) {
      sounds.playCheck();
      if (task.itemType === 'goal' || (task.streakCount && task.streakCount > 5)) {
        sounds.playCelebration();
      }
    }

    const prevTasks = [...tasks];
    const nextTasks = prevTasks.map((t) => {
      if (t.id === taskId) {
        return {
          ...t,
          completed: nextCompleted,
          status: (nextCompleted ? 'completed' : 'todo') as TaskStatus,
          completedAt: nextCompleted ? nowStr : undefined,
          updatedAt: new Date().toISOString(),
        };
      }
      return t;
    });

    setTasks(nextTasks);

    if (user) {
      try {
        await updateDoc(doc(db, 'tasks', taskId), {
          completed: nextCompleted,
          status: nextCompleted ? 'completed' : 'todo',
          completedAt: nextCompleted ? nowStr : null,
          updatedAt: new Date().toISOString(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `tasks/${taskId}`);
      }
    }

    const desc = nextCompleted ? `Completed "${task.title}"` : `Reopened "${task.title}"`;
    pushHistory(desc, prevTasks, nextTasks);
  };

  // Bulk Operations (Atomic 1-step undo)
  const bulkUpdateTasks = async (taskIds: string[], updates: Partial<Task>, description?: string) => {
    if (taskIds.length === 0) return;
    const timestamp = new Date().toISOString();
    const idSet = new Set(taskIds);

    const prevTasks = [...tasks];
    const nextTasks = prevTasks.map((t) => {
      if (idSet.has(t.id)) {
        return { ...t, ...updates, updatedAt: timestamp };
      }
      return t;
    });

    setTasks(nextTasks);

    if (user) {
      try {
        const batch = writeBatch(db);
        taskIds.forEach((id) => {
          batch.update(doc(db, 'tasks', id), { ...updates, updatedAt: timestamp });
        });
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, 'tasks/bulk');
      }
    }

    const desc = description || `Updated ${taskIds.length} tasks`;
    pushHistory(desc, prevTasks, nextTasks);
  };

  // Different changes for several tasks, saved as ONE undo step (Gantt moves, multi-select moves)
  const patchTasks = async (patches: { id: string; updates: Partial<Task> }[], description?: string) => {
    if (patches.length === 0) return;
    const timestamp = new Date().toISOString();
    const byId = new Map(patches.map((p) => [p.id, p.updates]));
    const prevTasks = [...tasksRef.current];
    const nextTasks = prevTasks.map((t) => (byId.has(t.id) ? { ...t, ...byId.get(t.id)!, updatedAt: timestamp } : t));
    if (user) {
      try {
        const batch = writeBatch(db);
        patches.forEach((p) => batch.update(doc(db, 'tasks', p.id), { ...p.updates, updatedAt: timestamp }));
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, 'tasks/bulk');
      }
    } else {
      tasksRef.current = nextTasks;
      setTasks(nextTasks);
    }
    pushHistory(description || `Moved ${patches.length} task${patches.length > 1 ? 's' : ''}`, prevTasks, nextTasks);
  };

  // Paste copies of tasks (new ids, open, no links to other tasks), ONE undo step
  const restoreTasks = async (items: Task[]): Promise<void> => {
    const have = new Set(tasksRef.current.map((t) => t.id));
    const back = items.filter((t) => !have.has(t.id));
    if (!back.length) return;
    const nextTasks = [...back, ...tasksRef.current];
    if (user) {
      try {
        const batch = writeBatch(db);
        back.forEach((c) => batch.set(doc(db, 'tasks', c.id), c));
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, 'tasks/restore');
      }
    } else {
      tasksRef.current = nextTasks;
      setTasks(nextTasks);
    }
  };
  const pasteTasks = async (items: Task[]): Promise<string[]> => {
    if (items.length === 0) return [];
    const now = new Date().toISOString();
    const copies: Task[] = items.map((t, i) => {
      const c: any = { ...t, id: generateUniqueId('task'), userId: user ? user.uid : 'local', completed: false, status: 'todo', createdAt: now, updatedAt: now, order: (t.order ?? 0) + 1 };
      if (c.units) c.units = c.units.map((u: any, i: number) => ({ id: `u_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}_${i}`, minutes: u.minutes, ...(u.date ? { date: u.date } : {}) }));
      delete c.completedAt; delete c.dependencies; delete c.dayRank; delete c.dayRankDate; delete c.missedFrom;
      Object.keys(c).forEach((k) => c[k] === undefined && delete c[k]);
      return c as Task;
    });
    const prevTasks = [...tasksRef.current];
    const nextTasks = [...copies, ...prevTasks];
    if (user) {
      try {
        const batch = writeBatch(db);
        copies.forEach((c) => batch.set(doc(db, 'tasks', c.id), c));
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, 'tasks/paste');
      }
    } else {
      tasksRef.current = nextTasks;
      setTasks(nextTasks);
    }
    pushHistory(`Pasted ${copies.length} task${copies.length > 1 ? 's' : ''}`, prevTasks, nextTasks);
    triggerToast(`Pasted ${copies.length} task${copies.length > 1 ? 's' : ''}`, 'Undo', () => { undo(); });
    return copies.map((c) => c.id);
  };

  // Old planner made "Title · pt.1/3" copies. Join each set back into ONE task whose parts become units (sessions) inside it.
  const MERGE_BACKUP = 'tempo_backup_before_join_parts';
  const mergeSplitTasks = (): number => {
    const PART = /^(.*?)\s+·\s+(?:pt\.?\s?)?(\d+)\/(\d+)\s*$/i;
    const all = tasksRef.current;
    const groups = new Map<string, { t: Task; k: number }[]>();
    all.forEach((t) => {
      const m = (t.title || '').match(PART);
      if (!m) return;
      const key = `${t.categoryId}|${m[1].trim().toLowerCase()}|${m[3]}`;
      groups.set(key, [...(groups.get(key) || []), { t, k: Number(m[2]) }]);
    });
    if (!groups.size) return 0;
    try { localStorage.setItem(MERGE_BACKUP, JSON.stringify({ at: new Date().toISOString(), tasks: all, effortLogs })); } catch { /* ignore */ }
    const remap = new Map<string, string>(); // removed part id -> kept id
    const kept = new Map<string, Task>();
    const newLogs: EffortLog[] = [];
    const now = new Date().toISOString();
    const dayOf = (iso?: string) => { if (!iso) return ''; const d = new Date(iso); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
    groups.forEach((parts) => {
      parts.sort((a, b) => a.k - b.k);
      const keep = parts[0].t;
      const base = (keep.title.match(PART) || [])[1]?.trim() || keep.title;
      const ids = new Set(parts.map((p) => p.t.id));
      parts.slice(1).forEach((p) => remap.set(p.t.id, keep.id));
      const units: TaskUnit[] = parts.map((p, i) => {
        const minutes = p.t.duration && p.t.duration > 0 ? p.t.duration : 30;
        const u: TaskUnit = { id: `u_${keep.id.slice(-6)}_${i + 1}`, minutes, ...(p.t.dueDate ? { date: p.t.dueDate } : {}) };
        if (p.t.completed) {
          u.done = true;
          const own = effortLogs.filter((l) => l.taskId === p.t.id);
          if (own.length) u.logId = own[0].id;
          else {
            const id = `effort_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
            newLogs.push({ id, date: dayOf(p.t.completedAt) || p.t.dueDate || dayOf(now), minutes, categoryId: p.t.categoryId, taskId: keep.id, note: 'session', createdAt: now });
            u.logId = id;
          }
        }
        return u;
      });
      const firstOpen = parts.find((p) => !p.t.completed)?.t;
      const allDone = !firstOpen;
      const deps = Array.from(new Set(parts.flatMap((p) => p.t.dependencies || []))).filter((d) => !ids.has(d));
      kept.set(keep.id, {
        ...keep,
        title: base,
        units,
        totalMinutes: units.reduce((m, u) => m + u.minutes, 0),
        duration: Math.max(...units.map((u) => u.minutes)),
        dueDate: (firstOpen || keep).dueDate,
        dueTime: (firstOpen || keep).dueTime,
        completed: allDone,
        status: allDone ? 'completed' : firstOpen!.status === 'completed' ? 'todo' : firstOpen!.status,
        ...(allDone ? { completedAt: parts[parts.length - 1].t.completedAt || now } : { completedAt: undefined }),
        dependencies: deps,
        updatedAt: now,
      });
    });
    const fix = (deps?: string[], self?: string) => (deps ? Array.from(new Set(deps.map((d) => remap.get(d) || d))).filter((d) => d !== self) : deps);
    const nextTasks = all
      .filter((t) => !remap.has(t.id))
      .map((t) => kept.get(t.id) || t)
      .map((t) => (t.dependencies?.length ? { ...t, dependencies: fix(t.dependencies, t.id) } : t))
      .map((t) => { const c: any = { ...t }; Object.keys(c).forEach((k) => c[k] === undefined && delete c[k]); return c as Task; });
    tasksRef.current = nextTasks;
    setTasks(nextTasks);
    setEffortLogs((prev) => [...prev.map((l) => (l.taskId && remap.has(l.taskId) ? { ...l, taskId: remap.get(l.taskId) } : l)), ...newLogs]);
    return groups.size;
  };
  const restoreBeforeMerge = (): boolean => {
    try {
      const raw = localStorage.getItem(MERGE_BACKUP);
      if (!raw) return false;
      const b = JSON.parse(raw);
      if (!Array.isArray(b.tasks)) return false;
      tasksRef.current = b.tasks;
      setTasks(b.tasks);
      if (Array.isArray(b.effortLogs)) setEffortLogs(b.effortLogs);
      return true;
    } catch { return false; }
  };

  const bulkDeleteTasks = async (taskIds: string[]) => {
    if (taskIds.length === 0) return;
    const idSet = new Set(taskIds);
    const count = taskIds.length;

    const prevTasks = [...tasks];
    const nextTasks = prevTasks.filter((t) => !idSet.has(t.id));

    tasksRef.current = nextTasks;
    setTasks(nextTasks);

    if (user) {
      try {
        const batch = writeBatch(db);
        taskIds.forEach((id) => {
          batch.delete(doc(db, 'tasks', id));
        });
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, 'tasks/bulk');
      }
    }

    const desc = `Deleted ${count} task${count > 1 ? 's' : ''}`;
    pushHistory(desc, prevTasks, nextTasks);
    triggerToast(`Deleted ${count} task${count > 1 ? 's' : ''}`, 'Undo', () => {
      undo();
    });
  };

  const bulkSetDate = async (taskIds: string[], date?: string) => {
    await bulkUpdateTasks(
      taskIds,
      { dueDate: date || undefined },
      date ? `Moved ${taskIds.length} tasks to ${date}` : `Moved ${taskIds.length} tasks to Backlog`
    );
  };

  const bulkClearDateTime = async (taskIds: string[], timeOnly = false) => {
    if (timeOnly) {
      await bulkUpdateTasks(
        taskIds,
        { dueTime: undefined, reminderEnabled: false },
        `Cleared time for ${taskIds.length} tasks`
      );
    } else {
      await bulkUpdateTasks(
        taskIds,
        { dueDate: undefined, dueTime: undefined, reminderEnabled: false },
        `Moved ${taskIds.length} tasks to Backlog`
      );
    }
  };

  const bulkSetWellbeing = async (taskIds: string[], wellbeing: boolean) => {
    await bulkUpdateTasks(
      taskIds,
      { wellbeing },
      `${wellbeing ? 'Added' : 'Removed'} ${taskIds.length} tasks ${wellbeing ? 'to' : 'from'} Mind`
    );
  };

  const saveCurrentOrderAsManual = async (orderedTasks: Task[], description = 'Saved manual order') => {
    const timestamp = new Date().toISOString();
    const prevTasks = [...tasks];
    const orderMap = new Map<string, number>();
    orderedTasks.forEach((t, idx) => orderMap.set(t.id, idx));

    const nextTasks = prevTasks.map((t) => {
      if (orderMap.has(t.id)) {
        return { ...t, order: orderMap.get(t.id)!, updatedAt: timestamp };
      }
      return t;
    });

    setTasks(nextTasks);

    if (user) {
      try {
        const batch = writeBatch(db);
        orderedTasks.forEach((t, idx) => {
          batch.update(doc(db, 'tasks', t.id), { order: idx, updatedAt: timestamp });
        });
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, 'tasks/saveOrder');
      }
    }

    pushHistory(description, prevTasks, nextTasks);
  };

  // Category Actions
  const addCategory = async (data: Partial<Category>): Promise<string> => {
    const uid = user ? user.uid : 'local';
    const newId = 'cat_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5);
    const newCat: Category = {
      id: newId,
      userId: uid,
      name: data.name || 'New Category',
      type: data.type || 'custom',
      color: data.color || '#007AFF',
      icon: data.icon || 'Folder',
      monthlyTarget: data.monthlyTarget,
      monthlyTaskGoal: data.monthlyTaskGoal ?? 20,
      unit: data.unit,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const prevCats = [...categories];
    const nextCats = [...prevCats, newCat];

    if (user) {
      try {
        await setDoc(doc(db, 'categories', newId), newCat);
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `categories/${newId}`);
      }
    } else {
      setCategories((cur) => [...cur, newCat]);
    }

    pushHistory(`Added category "${newCat.name}"`, tasks, tasks, prevCats, nextCats);
    return newId;
  };

  const updateCategory = async (catId: string, updates: Partial<Category>) => {
    const cleanUpdates = { ...updates, updatedAt: new Date().toISOString() };
    const prevCats = [...categories];
    const nextCats = prevCats.map((c) => (c.id === catId ? { ...c, ...cleanUpdates } : c));

    if (user) {
      try {
        await updateDoc(doc(db, 'categories', catId), cleanUpdates);
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `categories/${catId}`);
      }
    } else {
      setCategories(nextCats);
    }

    const catName = prevCats.find((c) => c.id === catId)?.name || 'category';
    pushHistory(`Updated category "${catName}"`, tasks, tasks, prevCats, nextCats);
  };

  const deleteCategory = async (catId: string) => {
    if (categories.length <= 1) {
      alert('You must keep at least one category.');
      return;
    }

    const prevCats = [...categories];
    const catToDelete = prevCats.find((c) => c.id === catId);
    const nextCats = prevCats.filter((c) => c.id !== catId);

    if (user) {
      try {
        await deleteDoc(doc(db, 'categories', catId));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `categories/${catId}`);
      }
    } else {
      setCategories((cur) => cur.filter((c) => c.id !== catId));
    }

    if (selectedCategory === catId) {
      setSelectedCategory('all');
    }

    pushHistory(`Deleted category "${catToDelete?.name || ''}"`, tasks, tasks, prevCats, nextCats);
  };

  const logHabit = async (taskId: string, date: string, completed: boolean, value = 1, note = '') => {
    const uid = user ? user.uid : 'local';
    const logId = `log_${taskId}_${date}`;
    const newLog: HabitLog = {
      id: logId,
      userId: uid,
      taskId,
      date,
      completed,
      value,
      note,
      createdAt: new Date().toISOString(),
    };

    if (user) {
      try {
        await setDoc(doc(db, 'habitLogs', logId), newLog);
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `habitLogs/${logId}`);
      }
    } else {
      setHabitLogs((prev) => [...prev.filter((l) => l.id !== logId), newLog]);
    }
  };

  const logProgress = async (categoryId: string, value: number, date?: string, note = '', taskId?: string) => {
    const uid = user ? user.uid : 'local';
    const newId = 'metric_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5);
    const newMetric: ProgressMetric = {
      id: newId,
      userId: uid,
      categoryId,
      taskId,
      date: date || new Date().toISOString().split('T')[0],
      value,
      note,
      createdAt: new Date().toISOString(),
    };

    if (user) {
      try {
        await setDoc(doc(db, 'progressMetrics', newId), newMetric);
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `progressMetrics/${newId}`);
      }
    } else {
      setProgressMetrics((prev) => [...prev, newMetric]);
    }

    sounds.playCheck();
  };

  const signInWithGoogle = async () => {
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, 'auth/signin');
    }
  };

  const signOutUser = async () => {
    try {
      await signOut(auth);
      setSyncStatus('local');
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, 'auth/signout');
    }
  };

  const triggerTestNotification = () => {
    notificationService.notify(
      'Test Alert from Tempo',
      'Push notification dispatch verified working seamlessly!'
    );
  };

  const markNotificationRead = (id: string) => {
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
  };

  const clearNotifications = () => {
    setNotifications([]);
  };

  const importAppData = async (imported: any, includeWellbeing = false) => {
    const payload = imported.data || imported;
    if (Array.isArray(payload.categories) && payload.categories.length > 0) {
      setCategories(payload.categories);
      localStorage.setItem(STORAGE_KEYS.CATEGORIES, JSON.stringify(payload.categories));
    }
    if (Array.isArray(payload.tasks)) {
      const migrated = payload.tasks.map((t: Task) => {
        if ((t.itemType as any) === 'habit') {
          return { ...t, itemType: 'reminder' as ItemType };
        }
        return t;
      });
      const repaired = repairDuplicateTaskIds(migrated);
      setTasks(repaired.repairedTasks);
      localStorage.setItem(STORAGE_KEYS.TASKS, JSON.stringify(repaired.repairedTasks));
    }
    if (Array.isArray(payload.habitLogs)) {
      setHabitLogs(payload.habitLogs);
      localStorage.setItem(STORAGE_KEYS.HABIT_LOGS, JSON.stringify(payload.habitLogs));
    }
    if (Array.isArray(payload.effortLogs)) {
      setEffortLogs(payload.effortLogs);
    }
    if (payload.trackers) replaceTrackers(payload.trackers);
    if (Array.isArray(payload.projectPages)) replacePages(payload.projectPages);
    if (Array.isArray(payload.archivedProjects)) replaceArchive(payload.archivedProjects);
    if (payload.eventProjects && typeof payload.eventProjects === 'object' && !Array.isArray(payload.eventProjects)) {
      try {
        localStorage.setItem('tempo_event_projects_v1', JSON.stringify(payload.eventProjects));
        window.dispatchEvent(new Event('tempo-event-projects'));
      } catch {
        // ignore
      }
    }
    if (payload.moodScale && typeof payload.moodScale === 'object') {
      try {
        localStorage.setItem('tempo_mood_scale_v1', JSON.stringify(payload.moodScale));
        window.dispatchEvent(new Event('tempo-mood-scale'));
      } catch {
        // ignore
      }
    }
    if (Array.isArray(payload.mindTags) && payload.mindTagMap && typeof payload.mindTagMap === 'object') {
      try {
        localStorage.setItem('tempo_mind_tags_v1', JSON.stringify(payload.mindTags));
        localStorage.setItem('tempo_mind_tag_map_v1', JSON.stringify(payload.mindTagMap));
        window.dispatchEvent(new Event('tempo-mind-tags-changed'));
      } catch {
        // ignore
      }
    }
    for (const [k, v] of [['tempo_mind_arrows_v1', payload.mindArrows], ['tempo_mind_das_v1', payload.mindDas], ['tempo_book_lines_v1', payload.bookLines], ['tempo_boards_v1', payload.boards]] as const) {
      if (Array.isArray(v)) {
        try {
          localStorage.setItem(k, JSON.stringify(v));
        } catch {
          // ignore
        }
      }
    }
    if (Array.isArray(payload.mindNotes)) {
      try {
        localStorage.setItem('tempo_mind_notes_v1', JSON.stringify(payload.mindNotes));
        window.dispatchEvent(new Event('tempo-notes-changed'));
      } catch {
        // ignore
      }
    }
    window.dispatchEvent(new Event('tempo-notes-changed'));
    if (Array.isArray(payload.progressMetrics)) {
      setProgressMetrics(payload.progressMetrics);
      localStorage.setItem(STORAGE_KEYS.METRICS, JSON.stringify(payload.progressMetrics));
    }
    if (Array.isArray(payload.mentalCheckIns)) {
      setMentalCheckIns(payload.mentalCheckIns);
      localStorage.setItem(STORAGE_KEYS.MENTAL_CHECKINS, JSON.stringify(payload.mentalCheckIns));
    }
    if (includeWellbeing && Array.isArray(payload.burnsEntries)) {
      setBurnsEntries(payload.burnsEntries);
      localStorage.setItem(STORAGE_KEYS.BURNS_CHECKLIST, JSON.stringify(payload.burnsEntries));
    }
    if (payload.pomodoroSettings) {
      localStorage.setItem('tempo_pomodoro_settings', JSON.stringify(payload.pomodoroSettings));
    }
    if (payload.theme) {
      setTheme(payload.theme);
    }
    sounds.playCelebration();
  };

  // Modal handlers
  const openTaskModal = (
    task?: Task | null,
    defaultCategory?: string,
    defaultType?: ItemType,
    defaultStatus?: TaskStatus,
    defaultDueDate?: string,
    defaultDueTime?: string
  ) => {
    setModalState((prev) => ({
      ...prev,
      isTaskOpen: true,
      editingTask: task || null,
      defaultCategory: defaultCategory !== undefined ? defaultCategory : (selectedCategory !== 'all' ? selectedCategory : undefined),
      defaultType: defaultType === ('habit' as any) ? 'reminder' : defaultType,
      defaultStatus,
      defaultDueDate,
      defaultDueTime,
    }));
  };

  const closeTaskModal = () => {
    setModalState((prev) => ({ ...prev, isTaskOpen: false, editingTask: null }));
  };

  const openCategoryModal = (cat?: Category | null) => {
    setModalState((prev) => ({ ...prev, isCategoryOpen: true, editingCategory: cat || null }));
  };

  const closeCategoryModal = () => {
    setModalState((prev) => ({ ...prev, isCategoryOpen: false, editingCategory: null }));
  };

  const openProgressModal = (categoryId?: string) => {
    setModalState((prev) => ({
      ...prev,
      isProgressOpen: true,
      progressCategory: categoryId || (selectedCategory !== 'all' ? selectedCategory : undefined),
    }));
  };

  const closeProgressModal = () => {
    setModalState((prev) => ({ ...prev, isProgressOpen: false, progressCategory: undefined }));
  };

  const openNotificationCenter = () => {
    setModalState((prev) => ({ ...prev, isNotificationCenterOpen: true }));
  };

  const closeNotificationCenter = () => {
    setModalState((prev) => ({ ...prev, isNotificationCenterOpen: false }));
  };

  const openMentalModal = () => {
    setModalState((prev) => ({ ...prev, isMentalCheckInOpen: true }));
  };

  const closeMentalModal = () => {
    setModalState((prev) => ({ ...prev, isMentalCheckInOpen: false }));
  };

  const openLegendModal = () => {
    setModalState((prev) => ({ ...prev, isLegendOpen: true }));
  };

  const closeLegendModal = () => {
    setModalState((prev) => ({ ...prev, isLegendOpen: false }));
  };

  const openGuideModal = () => {
    setModalState((prev) => ({ ...prev, isGuideOpen: true }));
  };

  const closeGuideModal = () => {
    setModalState((prev) => ({ ...prev, isGuideOpen: false }));
  };

  const addMentalCheckIn = async (data: Partial<MentalCheckIn>) => {
    const uid = user ? user.uid : 'local';
    const newId = generateUniqueId('mcheck');
    const newCheckIn: MentalCheckIn = {
      id: newId,
      userId: uid,
      date: data.date || new Date().toISOString().split('T')[0],
      situation: data.situation || '',
      emotion: data.emotion || '',
      voteBefore: data.voteBefore,
      distortion1: data.distortion1,
      distortion2: data.distortion2,
      distortion3: data.distortion3,
      afterThought: data.afterThought,
      voteAfter: data.voteAfter || 50,
      createdAt: new Date().toISOString(),
    };

    if (user) {
      try {
        await setDoc(doc(db, 'mentalCheckIns', newId), newCheckIn);
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `mentalCheckIns/${newId}`);
      }
    } else {
      setMentalCheckIns((prev) => [newCheckIn, ...prev]);
    }

    sounds.playCelebration();
    return newId;
  };

  const deleteMentalCheckIn = async (id: string) => {
    if (user) {
      try {
        await deleteDoc(doc(db, 'mentalCheckIns', id));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `mentalCheckIns/${id}`);
      }
    } else {
      setMentalCheckIns((prev) => prev.filter((m) => m.id !== id));
    }
  };

  const unreadNotificationCount = useMemo(() => {
    return notifications.filter((n) => !n.read).length;
  }, [notifications]);

  return (
    <AppContext.Provider
      value={{
        user,
        isAuthLoading,
        categories,
        displayCategories,
        isMenCategory,
        tasks,
        habitLogs,
        effortLogs,
        addEffortLog,
        removeEffortLog,
        updateEffortLog,
        progressMetrics,
        mentalCheckIns,
        notifications,
        unreadNotificationCount,
        viewMode,
        selectedCategory,
        theme,
        syncStatus,
        lastSyncedAt,
        setViewMode,
        setSelectedCategory,
        setTheme,
        modalState,
        openTaskModal,
        closeTaskModal,
        openCategoryModal,
        closeCategoryModal,
        openProgressModal,
        closeProgressModal,
        openNotificationCenter,
        closeNotificationCenter,
        openMentalModal,
        closeMentalModal,
        openLegendModal,
        closeLegendModal,
        openGuideModal,
        closeGuideModal,
        isBurnsModalOpen,
        editingBurnsEntry,
        openBurnsModal,
        closeBurnsModal,
        burnsEntries,
        addBurnsEntry,
        updateBurnsEntry,
        deleteBurnsEntry,
        burnsSchedule,
        setBurnsSchedule,
        isBurnsDue,
        nextBurnsDueDate,
        addTask,
        updateTask,
        reorderTasks,
        deleteTask,
        toggleTaskCompletion,
        duplicateTask,
        addCategory,
        addTasksBulk,
        updateCategory,
        deleteCategory,
        logHabit,
        logProgress,
        addMentalCheckIn,
        deleteMentalCheckIn,
        bulkUpdateTasks,
        bulkDeleteTasks,
        patchTasks,
        mergeSplitTasks,
        restoreBeforeMerge,
        triggerToast,
        pasteTasks,
        restoreTasks,
        bulkSetDate,
        bulkClearDateTime,
        bulkSetWellbeing,
        saveCurrentOrderAsManual,
        undo,
        redo,
        canUndo,
        canRedo,
        nextUndoDescription,
        nextRedoDescription,
        undoToast,
        clearUndoToast,
        signInWithGoogle,
        signOutUser,
        triggerTestNotification,
        markNotificationRead,
        clearNotifications,
        importAppData,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export const useApp = () => {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp must be used within an AppProvider');
  }
  return context;
};
