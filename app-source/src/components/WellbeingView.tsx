import React, { useState, useMemo } from 'react';
import {
  Brain,
  Calendar,
  Clock,
  Plus,
  Trash2,
  Edit2,
  TrendingUp,
  CheckCircle2,
  Check,
  AlertTriangle,
  History,
  Sparkles,
  ExternalLink,
  GripVertical,
  ChevronDown,
  Info,
} from '../lib/icons';
import { useApp, isMenCategory } from '../context/AppContext';
import { Task, BurnsChecklistEntry, BurnsScheduleInterval, BurnsBand } from '../types';
import { MentalCheckInSection } from './MentalCheckInSection';
import { MindNotes } from './MindNotes';
import { MindFold } from './MindFold';
import { MindGameStrip } from './MindGameStrip';
import { BookLines } from './BookLines';
import { MoodScale } from './MoodScale';
import { MoodChart } from './MoodChart';
import { AutomaticThoughts } from './AutomaticThoughts';
import { MoodDrivers } from './MoodDrivers';
import { loadMap, passesFilter, setFilter, useMindTags, useTagFilter } from '../lib/mindTags';
import { DysfunctionalAttitudes } from './DysfunctionalAttitudes';
import { CategoryIcon } from './CategoryIcon';
import { openExternalUrl } from '../lib/openLink';
import { formatLocalDate } from '../lib/streak';

export const WellbeingView: React.FC = () => {
  const tagFilter = useTagFilter();
  const { tags: mindTags } = useMindTags();
  const {
    tasks,
    categories,
    addTask,
    toggleTaskCompletion,
    deleteTask,
    reorderTasks,
    burnsEntries,
    burnsSchedule,
    setBurnsSchedule,
    isBurnsDue,
    nextBurnsDueDate,
    openBurnsModal,
    deleteBurnsEntry,
    mentalCheckIns,
  } = useApp();

  // Range selector for Burns trend chart
  const [trendRange, setTrendRange] = useState<'3m' | '6m' | 'all'>('3m');
  const [showSubscores, setShowSubscores] = useState(false);

  // Quick add for MEN tasks
  const [menInputTitle, setMenInputTitle] = useState('');

  // MEN Tasks
  const menTasks = useMemo(() => {
    return tasks
      .filter((t) => isMenCategory(t.categoryId))
      .sort((a, b) => {
        if (a.completed !== b.completed) return a.completed ? 1 : -1;
        if (a.order !== undefined && b.order !== undefined) return a.order - b.order;
        return (b.createdAt || '').localeCompare(a.createdAt || '');
      });
  }, [tasks]);

  const menCategory = categories.find((c) => isMenCategory(c.id));

  // Linked Activities (any task tagged with wellbeing === true)
  const linkedWellbeingTasks = useMemo(() => {
    return tasks.filter((t) => t.wellbeing === true);
  }, [tasks]);

  const completedWellbeingTasks = useMemo(() => {
    return linkedWellbeingTasks.filter((t) => t.completed);
  }, [linkedWellbeingTasks]);

  // Handle adding new MEN task
  const handleAddMenTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!menInputTitle.trim()) return;

    await addTask({
      title: menInputTitle.trim(),
      categoryId: menCategory?.id || 'cat_MEN',
      itemType: 'reminder',
      priority: 'medium',
      status: 'todo',
      wellbeing: true, // Auto-mark MEN tasks as wellbeing
    });
    setMenInputTitle('');
  };

  // Filtered Burns entries by range
  const sortedBurnsEntries = useMemo(() => {
    return [...burnsEntries].sort((a, b) => a.date.localeCompare(b.date));
  }, [burnsEntries]);

  const filteredTrendEntries = useMemo(() => {
    if (trendRange === 'all') return sortedBurnsEntries;
    const now = new Date();
    const cutoffMonths = trendRange === '3m' ? 3 : 6;
    now.setMonth(now.getMonth() - cutoffMonths);
    const cutoffStr = formatLocalDate(now);
    return sortedBurnsEntries.filter((e) => e.date >= cutoffStr);
  }, [sortedBurnsEntries, trendRange]);

  // Delta from previous entry
  const lastEntry = sortedBurnsEntries[sortedBurnsEntries.length - 1];
  const secondLastEntry = sortedBurnsEntries[sortedBurnsEntries.length - 2];
  const scoreDelta =
    lastEntry && secondLastEntry ? lastEntry.totalScore - secondLastEntry.totalScore : null;

  return (
    <div className="h-full flex flex-col min-h-0 space-y-4 overflow-hidden select-none animate-fadeIn">
      
      {/* Main Scrolling Content Area */}
      <div className="flex-1 min-h-0 overflow-y-auto space-y-2 pr-1">
        
        <MindGameStrip />

        <BookLines />

        <MoodScale className="py-2" plain />
        <div className="mood-min"><MoodChart /></div>

        {tagFilter.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 px-1">
            <span className="text-[11px] text-[#8E8E93]">Filtered by</span>
            {tagFilter.map((id) => {
              const t = mindTags.find((x) => x.id === id);
              return t ? (
                <span key={id} className="px-2.5 py-1 rounded-full text-[11px] font-medium text-white" style={{ backgroundColor: t.color }}>
                  {t.name}
                </span>
              ) : null;
            })}
            <button type="button" onClick={() => setFilter([])} className="text-[11px] text-[#8E8E93] hover:text-[var(--text-primary)] cursor-pointer">
              Clear
            </button>
          </div>
        )}

        <MindFold title="Burns Depression Checklist" color="#EF4444">
        {/* ========================================================= */}
        {/* SECTION 1: Burns Depression Checklist Trends & History   */}
        {/* ========================================================= */}
        <div className="apple-panel rounded-[14px] p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm sm:text-base font-semibold text-[var(--text-primary)] flex items-center gap-2">
                <span>Burns Depression Checklist (BDC)</span>
                {lastEntry && (
                  <span
                    className={`text-xs px-2 py-0.5 rounded-full font-semibold ${
                      lastEntry.totalScore <= 4
                        ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                        : lastEntry.totalScore <= 10
                        ? 'bg-blue-500/15 text-blue-600 dark:text-blue-400'
                        : lastEntry.totalScore <= 25
                        ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                        : 'bg-red-500/15 text-red-600 dark:text-red-400'
                    }`}
                  >
                    Latest: {lastEntry.totalScore}/100 · {lastEntry.band}
                  </span>
                )}
              </h2>
            </div>

            {/* Schedule interval picker & trend filters */}
            <div className="flex items-center gap-2">

              {/* Range Toggle */}
              <div className="flex items-center apple-segmented-pill p-0.5 rounded-lg text-xs font-medium">
                {(['3m', '6m', 'all'] as const).map((r) => (
                  <button
                    key={r}
                    onClick={() => setTrendRange(r)}
                    className={`px-2 py-1 rounded-[6px] transition cursor-pointer capitalize ${
                      trendRange === r
                        ? 'bg-white dark:bg-[#3A3A3C] text-[#0A84FF] shadow-xs'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {r}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* BDC Trend Chart with Shaded Bands */}
          <div className="apple-subpanel rounded-xl p-4 space-y-2">
            <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
              <span className="font-semibold text-[var(--text-primary)]">Score Progression</span>
              <button
                type="button"
                onClick={() => setShowSubscores(!showSubscores)}
                className="text-[11px] text-[#0A84FF] hover:underline cursor-pointer"
              >
                {showSubscores ? 'Hide subscores' : 'Show subscores'}
              </button>
            </div>

            {filteredTrendEntries.length === 0 ? (
              <div className="py-8 text-center text-xs text-[var(--text-tertiary)] italic">
                No Burns checklist entries in this period. Click &ldquo;Take Burns Checklist&rdquo; to begin tracking.
              </div>
            ) : (
              <div className="relative pt-2 pb-1">
                {/* SVG Chart with Score Zones */}
                <svg viewBox="0 0 500 150" className="w-full h-36 overflow-visible">
                  {/* Shaded Band Zones */}
                  {/* Extreme: 76-100 */}
                  <rect x="0" y="0" width="500" height="36" fill="rgba(239, 68, 68, 0.08)" />
                  {/* Severe: 51-75 */}
                  <rect x="0" y="36" width="500" height="36" fill="rgba(239, 68, 68, 0.04)" />
                  {/* Moderate: 26-50 */}
                  <rect x="0" y="72" width="500" height="36" fill="rgba(245, 158, 11, 0.06)" />
                  {/* Mild: 11-25 */}
                  <rect x="0" y="108" width="500" height="21" fill="rgba(59, 130, 246, 0.06)" />
                  {/* Normal: 0-10 */}
                  <rect x="0" y="129" width="500" height="21" fill="rgba(16, 185, 129, 0.08)" />

                  {/* Horizontal Threshold Grid Lines */}
                  <line x1="0" y1="36" x2="500" y2="36" stroke="rgba(0,0,0,0.06)" strokeDasharray="3 3" />
                  <line x1="0" y1="72" x2="500" y2="72" stroke="rgba(0,0,0,0.06)" strokeDasharray="3 3" />
                  <line x1="0" y1="108" x2="500" y2="108" stroke="rgba(0,0,0,0.06)" strokeDasharray="3 3" />

                  {/* Total Score Line & Points */}
                  {filteredTrendEntries.length > 1 && (
                    <polyline
                      fill="none"
                      stroke="#EC4899"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      points={filteredTrendEntries
                        .map((e, idx) => {
                          const x = (idx / (filteredTrendEntries.length - 1)) * 480 + 10;
                          const y = 150 - (e.totalScore / 100) * 150;
                          return `${x},${y}`;
                        })
                        .join(' ')}
                    />
                  )}

                  {/* Data Points */}
                  {filteredTrendEntries.map((e, idx) => {
                    const x =
                      filteredTrendEntries.length === 1
                        ? 250
                        : (idx / (filteredTrendEntries.length - 1)) * 480 + 10;
                    const y = 150 - (e.totalScore / 100) * 150;

                    return (
                      <g key={e.id} className="group cursor-pointer">
                        <circle
                          cx={x}
                          cy={y}
                          r={e.hasSuicidalUrge ? 5 : 4}
                          fill={e.hasSuicidalUrge ? '#EF4444' : '#EC4899'}
                          stroke="#FFFFFF"
                          strokeWidth="2"
                        />
                        <text
                          x={x}
                          y={y - 8}
                          fontSize="9"
                          fontWeight="bold"
                          textAnchor="middle"
                          fill="currentColor"
                          className="opacity-0 group-hover:opacity-100 transition-opacity"
                        >
                          {e.totalScore} ({e.date})
                        </text>
                      </g>
                    );
                  })}
                </svg>

              </div>
            )}
          </div>

          {/* Checklist History Accordion / List */}
          <div className="space-y-2">
            <h3 className="text-xs font-semibold text-[var(--text-secondary)] flex items-center gap-1.5">
              <History className="w-3.5 h-3.5" />
              <span>Assessment History ({burnsEntries.length})</span>
            </h3>

            {burnsEntries.length === 0 ? (
              <p className="text-xs text-[var(--text-tertiary)] italic">
                No past check-ins recorded yet.
              </p>
            ) : (
              <div className="divide-y divide-[rgba(60,60,67,0.08)] dark:divide-white/5 border border-[rgba(60,60,67,0.08)] dark:border-white/5 rounded-xl apple-subpanel overflow-hidden">
                {[...burnsEntries].reverse().filter((e) => passesFilter(loadMap(), 'burns', e.id, tagFilter)).map((entry) => (
                  <div
                    key={entry.id}
                    className="p-3 flex items-center justify-between gap-3 text-xs hover:bg-black/[0.02] dark:hover:bg-white/[0.02] transition"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="font-mono text-[var(--text-secondary)] shrink-0">
                        {entry.date}
                      </span>
                      <span className="font-bold font-mono text-sm text-[var(--text-primary)]">
                        {entry.totalScore}/100
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full font-semibold text-[11px] ${
                          entry.totalScore <= 4
                            ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                            : entry.totalScore <= 10
                            ? 'bg-blue-500/10 text-blue-600 dark:text-blue-400'
                            : entry.totalScore <= 25
                            ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400'
                            : 'bg-red-500/10 text-red-600 dark:text-red-400'
                        }`}
                      >
                        {entry.band}
                      </span>
                      {entry.hasSuicidalUrge && (
                        <span className="px-1.5 py-0.5 rounded-full bg-red-500/15 text-red-600 text-[10px] font-bold">
                          Urge flagged
                        </span>
                      )}
                      {entry.notes && (
                        <span className="text-[11px] text-[var(--text-tertiary)] truncate max-w-xs">
                          {entry.notes}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => openBurnsModal(entry)}
                        className="p-1 rounded-md text-[var(--text-secondary)] hover:text-[#0A84FF] hover:bg-black/5 dark:hover:bg-white/10 transition cursor-pointer"
                        title="Edit entry"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteBurnsEntry(entry.id)}
                        className="p-1 rounded-md text-[var(--text-secondary)] hover:text-red-500 hover:bg-red-500/10 transition cursor-pointer"
                        title="Delete entry (with undo)"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        </MindFold>

        <MindFold title="Cognitive check-in" color="#EC4899">
          <MentalCheckInSection showAlways />
        </MindFold>

        <MindFold title="Notes" color="#F97316">
          <MindNotes />
        </MindFold>

        <MindFold title="Automatic thoughts" color="#F59E0B">
          <AutomaticThoughts />
        </MindFold>

        <MindFold title="Dysfunctional attitudes" color="#CA8A04">
          <DysfunctionalAttitudes />
        </MindFold>

        <MindFold title="Mood drivers" color="#84CC16">
          <MoodDrivers />
        </MindFold>

        <MindFold title="Mind tasks and activities" color="#14B8A6">
        {/* ========================================================= */}
        {/* SECTION 3: Dedicated MEN Category Tasks                   */}
        {/* ========================================================= */}
        <div className="apple-panel rounded-[14px] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="text-xl">🧠</span>
              <div>
                <h3 className="text-sm sm:text-base font-semibold text-[var(--text-primary)]">
                  Add a mental health or mindfulness task
                </h3>
                <p className="text-xs text-[var(--text-secondary)]">
                  Dedicated self-care practices, therapy reflections, and mindfulness tasks
                </p>
              </div>
            </div>
            <span className="text-xs text-[var(--text-secondary)] font-mono">
              {menTasks.filter((t) => !t.completed).length} open
            </span>
          </div>

          {/* MEN Quick Add Input */}
          <form onSubmit={handleAddMenTask} className="flex items-center gap-2">
            <input
              type="text"
              value={menInputTitle}
              onChange={(e) => setMenInputTitle(e.target.value)}
              placeholder="Add a task"
              className="flex-1 px-3 py-1.5 text-xs rounded-xl bg-white/70 dark:bg-black/20 border border-black/10 dark:border-white/10 text-[var(--text-primary)] placeholder-[var(--text-tertiary)] focus:outline-hidden"
            />
            <button
              type="submit"
              disabled={!menInputTitle.trim()}
              title="Add task"
              aria-label="Add task"
              className="p-2 rounded-full bg-[#0A84FF] text-white disabled:opacity-40 transition cursor-pointer"
            >
              <Plus className="w-4 h-4 stroke-[2.5]" />
            </button>
          </form>

          {/* MEN Tasks List */}
          <div className="divide-y divide-[rgba(60,60,67,0.08)] dark:divide-white/5 border border-[rgba(60,60,67,0.08)] dark:border-white/5 rounded-xl apple-subpanel overflow-hidden">
            {menTasks.length === 0 ? (
              <div className="p-4 text-center text-xs text-[var(--text-tertiary)] italic">
                No MEN tasks yet. Add one above or use #men shorthand in quick add.
              </div>
            ) : (
              menTasks.map((task) => (
                <div
                  key={task.id}
                  className="px-3 py-2 flex items-center justify-between gap-2 text-xs hover:bg-black/[0.02] dark:hover:bg-white/[0.02] transition"
                >
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => toggleTaskCompletion(task.id)}
                      className={`w-[18px] h-[18px] rounded-full flex items-center justify-center transition cursor-pointer shrink-0 ${
                        task.completed
                          ? 'bg-[#0A84FF] text-white border border-[#0A84FF]'
                          : 'border-[1.5px] border-[rgba(60,60,67,0.35)] dark:border-[rgba(255,255,255,0.45)] hover:border-[#0A84FF]'
                      }`}
                    >
                      {task.completed && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                    </button>
                    <span
                      className={`truncate ${
                        task.completed
                          ? 'line-through text-[var(--text-secondary)]'
                          : 'text-[var(--text-primary)] font-normal'
                      }`}
                    >
                      {task.title}
                    </span>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {task.dueTime && (
                      <span className="text-[11px] text-[var(--text-secondary)] flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        <span>{task.dueTime}</span>
                      </span>
                    )}

                    {task.link && (
                      <button
                        type="button"
                        onClick={() => openExternalUrl(task.link!)}
                        className="p-1 rounded text-[#0A84FF] hover:bg-[#0A84FF]/10 transition cursor-pointer"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => deleteTask(task.id)}
                      className="p-1 rounded text-[var(--text-secondary)] hover:text-red-500 hover:bg-red-500/10 transition cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>


        {/* ========================================================= */}
        {/* SECTION 4: Linked Mind Activities Across App         */}
        {/* ========================================================= */}
        <div className="apple-panel rounded-[14px] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm sm:text-base font-semibold text-[var(--text-primary)] flex items-center gap-2">
                <span>Counts for Mind</span>
                <span className="text-xs font-normal text-[var(--text-secondary)]">
                  ({completedWellbeingTasks.length} completed / {linkedWellbeingTasks.length} tagged)
                </span>
              </h3>
              <p className="text-xs text-[var(--text-secondary)]">
                Tasks from any project tagged with &ldquo;Counts for Mind&rdquo;
              </p>
            </div>
          </div>

          <div className="divide-y divide-[rgba(60,60,67,0.08)] dark:divide-white/5 border border-[rgba(60,60,67,0.08)] dark:border-white/5 rounded-xl apple-subpanel overflow-hidden">
            {linkedWellbeingTasks.length === 0 ? (
              <div className="p-4 text-center text-xs text-[var(--text-tertiary)] italic">
                No activities tagged for Mind yet. Enable &ldquo;Counts for Mind&rdquo; on any task to link it here.
              </div>
            ) : (
              linkedWellbeingTasks.slice(0, 15).map((task) => {
                const cat = categories.find((c) => c.id === task.categoryId);
                return (
                  <div
                    key={task.id}
                    className="px-3 py-2 flex items-center justify-between gap-2 text-xs hover:bg-black/[0.02] dark:hover:bg-white/[0.02] transition"
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => toggleTaskCompletion(task.id)}
                        className={`w-[18px] h-[18px] rounded-full flex items-center justify-center transition cursor-pointer shrink-0 ${
                          task.completed
                            ? 'bg-[#0A84FF] text-white border border-[#0A84FF]'
                            : 'border-[1.5px] border-[rgba(60,60,67,0.35)] dark:border-[rgba(255,255,255,0.45)] hover:border-[#0A84FF]'
                        }`}
                      >
                        {task.completed && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                      </button>

                      {cat && (
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: cat.color }}
                          title={cat.name}
                        />
                      )}

                      <span
                        className={`truncate ${
                          task.completed
                            ? 'line-through text-[var(--text-secondary)]'
                            : 'text-[var(--text-primary)] font-normal'
                        }`}
                      >
                        {task.title}
                      </span>
                    </div>

                    {cat && (
                      <span className="text-[11px] text-[var(--text-tertiary)] shrink-0">
                        {cat.name}
                      </span>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>

        </MindFold>

      </div>
    </div>
  );
};
