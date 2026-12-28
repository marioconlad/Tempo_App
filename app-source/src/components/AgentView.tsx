import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Sparkles,
  Sun,
  Send,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Calendar,
  AlertCircle,
  HelpCircle,
  Check,
  RotateCcw,
  Key,
  ShieldCheck,
  Download,
  Trash2,
  FileText,
  ChevronRight,
  ChevronDown,
  Info,
  Paperclip,
  X,
} from '../lib/icons';
import { useApp } from '../context/AppContext';
import { getAgentApiKey, setAgentApiKey } from '../agent/apiKey';
import { buildSnapshot } from '../agent/snapshot';
import { isClaudeKey, CLAUDE_MODEL } from '../agent/llm';
import { SPORT_WORDS_RE } from '../agent/validator';
import { dayStartFrom, planDayStart } from '../agent/dayStart';
import { eventsOn, loadCalSettings } from '../lib/appleCalendar';
import { looksLikeSchedule, planSchedule } from '../agent/schedulePlan';
import { PHRASE_RE, planPhrase } from '../agent/phrases';
import { SPLIT_RE, SPREAD_RE, dailyMinutesFrom, partMinutesFrom, planSpread, windowDaysFrom } from '../agent/spreadPlan';
import { generateAgentPlan, PlannerRunResult, AGENT_MODEL_NAME, friendlyGeminiError } from '../agent/planner';
import { ProposedChange, PlanOptions } from '../agent/validator';
import { ImportPanel } from './ImportPanel';
import { BacklogReport } from './BacklogReport';
import { MorningBrief } from './MorningBrief';
import {
  rankBacklog,
  rankOverdue,
  targetSessionsFor,
  sessionWindow,
  sessionsOverlapping,
  catchUpWindow,
  parseDaysOff,
  DISRUPTION_RE,
  REPLAN_RE,
  EXPLICIT_MOVE_RE,
  dateReference,
  CATCHUP_RE,
  COURSE_CATEGORY_NAMES,
  courseCode,
  UNSCHEDULE_RE,
  DUPLICATE_RE,
  findDuplicates,
  findUnscheduleTargets,
} from '../agent/backlog';
import { downloadIcs } from '../agent/ics';
import { UndoRecord } from '../agent/apply';
import { applyProposedChanges } from '../agent/apply';
import type { Task } from '../types';
import { formatLocalDate } from '../lib/streak';
import { TrackerPanel } from './TrackerPanel';
import { MoodScale } from './MoodScale';
import { askProjects, isProjectQuestion, ProjectAnswer } from '../agent/projectAsk';
import { loadPages, openDoc } from '../lib/projectStore';
import { requestOpen } from '../lib/projectNav';
import { useTabEmojis } from '../lib/tabEmojis';
import { addCount, addEntry, loadTrackers, parseTrackerIntent, trackerBump, trackerStatusText, countOn, weekTotal, weeklyGoal } from '../lib/trackers';
import { SPARE_RE, EASY_RE, CHECKIN_RE, RISK_RE, LOAD_RE, EXAM_RE, TIMESPENT_RE, timeRecap, DEADLINE_FIRST_RE, insightKind, pickSpareTime, deadlineFirst, buildInsight, checkIn, riskCheck, loadEstimate, examPlan, parseMinutes, CodeResult } from '../agent/insights';
import { namedCategoryIds } from '../agent/backlog';
import { SPORT_DONE_RE } from '../lib/sportWords';
import { exportAgentLogs, getAgentLogs, AgentLogEntry, appendAgentLog } from '../agent/log';

// Clock-time schedule hidden: tasks are planned by date only
const SHOW_TODAY_SCHEDULE = false;

export const AgentView: React.FC<{ footer?: React.ReactNode; plain?: boolean }> = ({ footer, plain }) => {
  const { setViewMode, openTaskModal } = useApp();
  const tabEmojis = useTabEmojis();
  const { tasks, categories, displayCategories, addCategory, deleteCategory, addTasksBulk, bulkDeleteTasks, habitLogs, addTask, updateTask, deleteTask, effortLogs, addEffortLog, removeEffortLog } = useApp();
  const [lastRunId, setLastRunId] = useState<string | null>(null);
  const [appliedIdx, setAppliedIdx] = useState<Set<number>>(new Set());
  const LAST_APPLY_KEY = 'tempo_agent_last_apply';
  const [lastApply, setLastApply] = useState<{ runId: string; updated: UndoRecord[]; logged?: string[]; deleted?: Partial<Task>[]; counted?: { trackerId: string; date: string; n: number }[]; projects?: string[] } | null>(() => {
    try {
      const raw = localStorage.getItem('tempo_agent_last_apply');
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });
  const saveLastApply = (v: { runId: string; updated: UndoRecord[]; logged?: string[]; deleted?: Partial<Task>[]; counted?: { trackerId: string; date: string; n: number }[]; projects?: string[] } | null) => {
    setLastApply(v);
    try {
      if (v) localStorage.setItem(LAST_APPLY_KEY, JSON.stringify(v));
      else localStorage.removeItem(LAST_APPLY_KEY);
    } catch {}
  };
  // A run that was cut off (app closed or frozen) leaves items marked "Created by agent (run: ...)": offer Undo for runs from the last 24 hours.
  const orphanRun = useMemo(() => {
    if (lastApply) return null;
    const cut = Date.now() - 86400000;
    let best: { id: string; at: number } | null = null;
    tasks.forEach((t) => {
      const m = /^Created by agent \(run: (run_(\d+))\)/.exec(t.description || '');
      if (m && Number(m[2]) > cut && (!best || Number(m[2]) > best.at)) best = { id: m[1], at: Number(m[2]) };
    });
    return best as { id: string; at: number } | null;
  }, [tasks, lastApply]);
  const handleUndoLastApply = async () => {
    if (!lastApply && orphanRun) {
      const ids = tasks.filter((t) => (t.description || '').includes(`run: ${orphanRun.id}`)).map((t) => t.id);
      if (ids.length) await bulkDeleteTasks(ids);
      setAppliedSuccessMessage(`Removed ${ids.length} items from the interrupted run.`);
      return;
    }
    if (!lastApply) return;
    for (const u of lastApply.updated) {
      await updateTask(u.id, u.prev);
    }
    const created = tasks.filter((t) => (t.description || '').includes(`run: ${lastApply.runId}`));
    if (created.length) await bulkDeleteTasks(created.map((t) => t.id));
    (lastApply.logged || []).forEach((id) => removeEffortLog(id));
    (lastApply.counted || []).forEach((c) => addCount(c.trackerId, c.date, -c.n));
    for (const d of lastApply.deleted || []) await addTask(d);
    for (const id of lastApply.projects || []) await deleteCategory(id);
    saveLastApply(null);
    setAppliedSuccessMessage('Undid the last applied agent run.');
  };
  const [icsMessage, setIcsMessage] = useState<string | null>(null);

  const [apiKey, setApiKey] = useState<string>('');
  const [inlineKeyInput, setInlineKeyInput] = useState<string>('');
  const [requestText, setRequestText] = useState<string>('');
  const LONG_TEXT = 800;
  const [attached, setAttached] = useState<File[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [importFiles, setImportFiles] = useState<File[]>([]);
  const [importHint, setImportHint] = useState('');
  const [importText, setImportText] = useState('');
  const [importRun, setImportRun] = useState(0);
  const addFiles = (fs: File[]) => {
    // .md / .txt: read as text, same as pasting. A schedule prompt goes straight to the review card.
    const isText = (f: File) => /\.(md|markdown|txt)$/i.test(f.name) || f.type === 'text/markdown' || f.type === 'text/plain';
    fs.filter(isText).forEach((f) => {
      f.text().then((t) => {
        const body = t.trim();
        if (!body) return;
        if (looksLikeSchedule(body)) { setRequestText(body); runAgent(body); }
        else setRequestText((cur) => (cur ? cur + '\n' : '') + body);
      });
    });
    fs = fs.filter((f) => !isText(f));
    const ok = fs.filter((f) => /^image\//.test(f.type) || f.type === 'application/pdf' || /\.(pdf|ics)$/i.test(f.name) || f.type === 'text/calendar');
    if (ok.length) setAttached((a) => [...a, ...ok]);
  };
  const send = () => {
    const text = requestText.trim();
    if (attached.length > 0 || (text.length > LONG_TEXT && !looksLikeSchedule(text))) {
      const longPaste = attached.length === 0;
      setImportFiles(attached);
      setImportHint(longPaste ? '' : text);
      setImportText(longPaste ? text : '');
      setImportRun((n) => n + 1);
      setImportOpen(true);
      setAttached([]);
      setRequestText('');
      return;
    }
    runAgent();
  };
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [loadingStep, setLoadingStep] = useState<string>('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Results
  const [currentResult, setCurrentResult] = useState<PlannerRunResult | null>(null);
  const [resultOpen, setResultOpen] = useState(false);
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
  useEffect(() => {
    if (currentResult) setResultOpen(true);
  }, [currentResult]);
  const [selectedChangeIndices, setSelectedChangeIndices] = useState<Set<number>>(new Set());
  const [isApplying, setIsApplying] = useState<boolean>(false);
  const [appliedSuccessMessage, setAppliedSuccessMessage] = useState<string | null>(null);
  const [projectAnswer, setProjectAnswer] = useState<(ProjectAnswer & { q: string }) | null>(null);

  // Logs
  const [logs, setLogs] = useState<AgentLogEntry[]>([]);

  useEffect(() => {
    const key = getAgentApiKey();
    setApiKey(key);
    setLogs(getAgentLogs());
  }, []);

  const refreshLogs = () => {
    setLogs(getAgentLogs());
  };

  const handleSaveInlineKey = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inlineKeyInput.trim()) return;
    setAgentApiKey(inlineKeyInput.trim());
    setApiKey(inlineKeyInput.trim());
    setInlineKeyInput('');
    setErrorMessage(null);
  };

  const runAgent = async (overrideRequest?: string, planOptions?: PlanOptions) => {
    const prompt = (overrideRequest !== undefined ? overrideRequest : requestText).trim();
    if (!prompt) return;
    setProjectAnswer(null);

    // Habit counters ("I applied to 2 jobs", "did a workout", "how am I doing on applications") are handled in code.
    // A count is trivially reversible (minus button) and is written to the audit log, so no approval card.
    {
      const todayIso = formatLocalDate(new Date());
      const st = loadTrackers();
      // with a duration ("90 min swimming") it is a time entry: handled by the check-in below, which also counts it
      const ti = parseMinutes(prompt) ? null : parseTrackerIntent(prompt, st.trackers, todayIso);
      if (ti) {
        let msg: string;
        if (ti.kind === 'log') {
          let total: number;
          if (ti.note && addEntry(ti.tracker.id, ti.date, ti.note)) total = countOn(loadTrackers(), ti.tracker.id, ti.date);
          else total = addCount(ti.tracker.id, ti.date, ti.n);
          const wk = weekTotal(loadTrackers(), ti.tracker.id, ti.date);
          msg = `${ti.tracker.name} +${ti.n}${ti.date !== todayIso ? ' (yesterday)' : ''}. This week: ${wk}${weeklyGoal(ti.tracker, ti.date) ? ` of ${weeklyGoal(ti.tracker, ti.date)}` : ''} (${ti.date === todayIso ? 'today' : 'that day'}: ${total}).`;
        } else {
          msg = trackerStatusText(st, todayIso, ti.tracker);
        }
        appendAgentLog({
          timestamp: new Date().toISOString(),
          request: prompt,
          kind: 'plan',
          attempts: 0,
          validationFailures: [],
          proposedCount: ti.kind === 'log' ? 1 : 0,
          appliedCount: ti.kind === 'log' ? 1 : 0,
          rejectedIds: [],
          notes: ['habit counter handled in code, no model call'],
        });
        setErrorMessage(null);
        setCurrentResult(null);
        setAppliedSuccessMessage(msg);
        setRequestText('');
        refreshLogs();
        return;
      }
    }

    // Questions about project pages (notes, checklists, documents): local search, then a short grounded answer.
    if (isProjectQuestion(prompt, loadPages())) {
      setErrorMessage(null);
      setCurrentResult(null);
      setAppliedSuccessMessage(null);
      setProjectAnswer(null);
      setIsLoading(true);
      try {
        const a = await askProjects(prompt, { tasks, categories });
        setProjectAnswer({ ...a, q: prompt });
        setRequestText('');
        appendAgentLog({
          timestamp: new Date().toISOString(),
          request: prompt,
          kind: 'plan',
          attempts: 1,
          validationFailures: [],
          proposedCount: 0,
          appliedCount: 0,
          rejectedIds: [],
          notes: [`project question, ${a.sources.length} source(s), read-only`],
        });
        refreshLogs();
      } catch (e: any) {
        setErrorMessage(e?.message || 'Could not answer from your projects.');
      } finally {
        setIsLoading(false);
      }
      return;
    }

    // A whole pasted schedule prompt (projects | title | date table): read in code, mapped to the existing projects only.
    if (looksLikeSchedule(prompt)) {
      const res = planSchedule(prompt, tasks, displayCategories, formatLocalDate(new Date()));
      const entry = appendAgentLog({ timestamp: new Date().toISOString(), request: prompt.slice(0, 200) + '…', kind: 'plan', attempts: 0, validationFailures: [], proposedCount: res.changes.length, appliedCount: 0, rejectedIds: [], notes: ['schedule prompt read in code, no model call'] });
      setErrorMessage(null);
      setAppliedSuccessMessage(null);
      setAppliedIdx(new Set());
      setCurrentResult({
        runId: 'run_' + Date.now(), attempts: 0, logEntry: entry,
        validation: { isValid: true, failures: [], changeValidations: res.changes.map(() => ({ valid: true, errors: [] })) },
        plan: { summary: res.summary, schedule_today: [], problems_found: res.problems, changes: res.changes, assumptions: res.assumptions, risks_and_uncertainties: [], questions: [], ...(res.insight ? { kind: 'insight' as const } : {}) },
      });
      setSelectedChangeIndices(new Set(res.changes.map((_, i) => i)));
      refreshLogs();
      setRequestText('');
      return;
    }

    // Plain-language planning ("study 2h per day every day this week on SQL", "move X to tomorrow", "block Friday afternoon").
    if (PHRASE_RE.test(prompt)) {
      const todayP = formatLocalDate(new Date());
      const res = planPhrase(prompt, tasks, categories, todayP);
      if (res) {
        const entry = appendAgentLog({ timestamp: new Date().toISOString(), request: prompt, kind: 'plan', attempts: 0, validationFailures: [], proposedCount: res.changes.length, appliedCount: 0, rejectedIds: [], notes: ['planning phrase handled in code, no model call'] });
        setErrorMessage(null);
        setAppliedSuccessMessage(null);
        setAppliedIdx(new Set());
        setCurrentResult({
          runId: 'run_' + Date.now(), attempts: 0, logEntry: entry,
          validation: { isValid: true, failures: [], changeValidations: res.changes.map(() => ({ valid: true, errors: [] })) },
          plan: { summary: res.summary, schedule_today: [], problems_found: res.problems, changes: res.changes, assumptions: res.assumptions, risks_and_uncertainties: [], questions: [], ...(res.insight ? { kind: 'insight' as const } : {}) },
        });
        setSelectedChangeIndices(new Set(res.changes.map((_, i) => i)));
        refreshLogs();
        return;
      }
    }

    // Spare-time picks, deadline-first plans and "what am I neglecting" style questions are computed in code (exact, instant, no quota).
    {
      const replanish = REPLAN_RE.test(prompt);
      const todayIso0 = formatLocalDate(new Date());
      // a habit named next to a duration ("yesterday I spent 90 min swimming") is also a time entry
      const bump = parseMinutes(prompt) ? trackerBump(prompt, loadTrackers().trackers, todayIso0) : null;
      const checkin = (CHECKIN_RE.test(prompt) || Boolean(bump && (SPORT_DONE_RE.test(prompt) || /\b(spent|did|done|went|worked|yesterday|today|this morning|tonight)\b/i.test(prompt)))) && !/\b(spare|free|have|got)\b/i.test(prompt);
      const recap = !checkin && TIMESPENT_RE.test(prompt);
      const exam = !checkin && !recap && !replanish && EXAM_RE.test(prompt) && /\b(plan|prepare|prep|study|i have|countdown|before|coming up|upcoming)\b/i.test(prompt);
      const risk = !checkin && !recap && !exam && RISK_RE.test(prompt);
      const load = !checkin && !recap && !exam && !risk && LOAD_RE.test(prompt);
      const spare = !checkin && !recap && (SPARE_RE.test(prompt) || (EASY_RE.test(prompt) && /\b(give|pick|show|choose|items?|tasks?|something)\b/i.test(prompt)));
      const kindI = checkin || recap || exam || risk || load || (replanish && !spare) ? null : insightKind(prompt);
      const dfirst = !checkin && !recap && !exam && !risk && !load && !spare && !kindI && DEADLINE_FIRST_RE.test(prompt);
      if (checkin || recap || exam || risk || load || spare || dfirst || kindI) {
        const todayIso = formatLocalDate(new Date());
        // the habit tells the project when none is named: Sport → SPORT, Jobs → Job Seek
        let checkinText = prompt;
        if (checkin && bump && namedCategoryIds(categories, prompt).length === 0) {
          const key = bump.tracker.name.toLowerCase().replace(/s$/, '');
          const cat = categories.find((c) => c.name.toLowerCase() === bump.tracker.name.toLowerCase()) || categories.find((c) => c.name.toLowerCase().startsWith(key));
          if (cat) checkinText = `${prompt} for ${cat.name}`;
        }
        const res: CodeResult = checkin
          ? checkIn(checkinText, tasks, categories, todayIso, effortLogs)
          : recap
          ? timeRecap(prompt, tasks, categories, todayIso, effortLogs)
          : exam
          ? examPlan(prompt, tasks, categories, todayIso)
          : risk
          ? riskCheck(prompt, tasks, categories, todayIso, effortLogs)
          : load
          ? loadEstimate(prompt, tasks, categories, todayIso, effortLogs)
          : spare
          ? pickSpareTime(prompt, tasks, categories, todayIso, effortLogs)
          : dfirst
          ? deadlineFirst(prompt, tasks, categories, todayIso)
          : buildInsight(kindI!, prompt, tasks, categories, todayIso, effortLogs);
        if (checkin && bump && res.changes.length) {
          // the weekly counter moves with the time entry
          const st2 = loadTrackers();
          const wk = weekTotal(st2, bump.tracker.id, bump.date);
          const goal = weeklyGoal(bump.tracker, bump.date);
          res.changes.push({
            op: 'count',
            item_id: bump.tracker.id,
            fields: { title: `${bump.tracker.name} +${bump.n}`, date: bump.date, minutes: bump.n },
            reason: `${bump.tracker.name} this week: ${wk} → ${wk + bump.n}${goal ? ` of ${goal}` : ''}`,
            source: 'request',
          });
          res.summary += ` ${bump.tracker.name} counter +${bump.n} for ${bump.date === todayIso ? 'today' : bump.date}.`;
        }
        const entry = appendAgentLog({
          timestamp: new Date().toISOString(),
          request: prompt,
          kind: 'plan',
          attempts: 0,
          validationFailures: [],
          proposedCount: res.changes.length,
          appliedCount: 0,
          rejectedIds: [],
          notes: ['handled in code, no model call'],
        });
        setErrorMessage(null);
        setAppliedSuccessMessage(null);
        setAppliedIdx(new Set());
        setCurrentResult({
          runId: 'run_' + Date.now(),
          attempts: 0,
          logEntry: entry,
          validation: { isValid: true, failures: [], changeValidations: res.changes.map(() => ({ valid: true, errors: [] })) },
          plan: {
            summary: res.summary,
            schedule_today: [],
            problems_found: res.problems,
            changes: res.changes,
            assumptions: res.assumptions,
            risks_and_uncertainties: [],
            questions: [],
            ...(res.insight ? { kind: 'insight' as const } : {}),
          },
        });
        setSelectedChangeIndices(new Set(res.changes.map((_, i) => i)));
        refreshLogs();
        return;
      }
    }

    // "Check for duplicates and remove them" is handled in code: exact and instant. Review, then Apply.
    if (DUPLICATE_RE.test(prompt)) {
      const groups = findDuplicates(tasks, categories, prompt);
      const entry = appendAgentLog({
        timestamp: new Date().toISOString(),
        request: prompt,
        kind: 'plan',
        attempts: 0,
        validationFailures: [],
        proposedCount: groups.reduce((n, g) => n + g.remove.length, 0),
        appliedCount: 0,
        rejectedIds: [],
        notes: ['duplicate check handled in code, no model call'],
      });
      const changes = groups.flatMap((g) =>
        g.remove.map((t) => ({
          op: 'delete' as const,
          item_id: t.id,
          fields: {},
          reason: `Duplicate of "${g.keep.title}"${g.keep.dueDate ? ` (kept copy is on ${g.keep.dueDate})` : ''}`,
          source: g.keep.id,
        }))
      );
      setErrorMessage(null);
      setAppliedSuccessMessage(null);
      setAppliedIdx(new Set());
      setCurrentResult({
        runId: 'run_' + Date.now(),
        attempts: 0,
        logEntry: entry,
        validation: { isValid: true, failures: [], changeValidations: changes.map(() => ({ valid: true, errors: [] })) },
        plan: {
          summary: changes.length
            ? `Found ${groups.length} duplicated ${groups.length === 1 ? 'item' : 'items'}. Proposing to delete ${changes.length} extra ${changes.length === 1 ? 'copy' : 'copies'} and keep one of each.`
            : 'No duplicates found.',
          schedule_today: [],
          problems_found: [],
          changes,
          assumptions: ['Duplicates have the same category and the same title. Numbered session items (like 6.2) match on title alone; other items must also share the date and time. The copy kept is the completed one, else the dated one, else the oldest.'],
          risks_and_uncertainties: [],
          questions: [],
        },
      });
      setSelectedChangeIndices(new Set(changes.map((_, i) => i)));
      refreshLogs();
      return;
    }

    // "Spread / distribute my project tasks over the next days": a daily mix (one item per project per day), in code.
    const spreadEsc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const spreadNamed = categories.filter((c) => new RegExp(`\\b(${[c.name, courseCode(c)].filter(Boolean).map(spreadEsc).join('|')})\\b`, 'i').test(prompt)).map((c) => c.id);
    // A mix across projects: "spread my projects…", "1 BIDA, 1 job, 1 website a day", two or more projects named.
    // "Spread the ENT items over this week" (one course) keeps the course planner.
    // "Reorganize BIDA in ascending order, break long ones into parts, max 2h per task": the same planner, for the
    // projects named, over as many days as it takes.
    const numberOrder: 'asc' | 'desc' | undefined = /\bdescending\b/i.test(prompt) ? 'desc' : /\b(ascending|in order|numerical order)\b/i.test(prompt) ? 'asc' : undefined;
    // ENT/EPS week sessions and "move … to Wednesday" keep their own planners
    const sessionCourse = categories.some((c) => spreadNamed.includes(c.id) && ['ENT', 'EPS'].includes(courseCode(c)));
    const reorganize =
      spreadNamed.length > 0 && REPLAN_RE.test(prompt) && !EXPLICIT_MOVE_RE.test(prompt) && (SPLIT_RE.test(prompt) || (Boolean(numberOrder) && !sessionCourse));
    const mixDaily = SPREAD_RE.test(prompt) && (/\bprojects?\b|\b(per|a|each|every)\s+day\b|\bdaily\b/i.test(prompt) || spreadNamed.length >= 2);
    if (reorganize || mixDaily) {
      // the named projects when reorganizing or when the request says "only"; otherwise every active project
      const named = reorganize || /\bonly\b/i.test(prompt) ? spreadNamed : [];
      const skipIds = categories.filter((c) => /^(cat_)?(sport|men)$/i.test(String(c.id)) || /^(sport|men)$/i.test(c.name) || courseCode(c) === 'SPORT').map((c) => c.id);
      const partMinutes = partMinutesFrom(prompt);
      // one project reorganized: one piece a day, pieces up to the stated maximum
      const dailyMinutes = reorganize && named.length === 1 ? partMinutes || dailyMinutesFrom(prompt) : dailyMinutesFrom(prompt);
      const { plan } = planSpread({
        tasks,
        categories,
        today: formatLocalDate(new Date()),
        days: windowDaysFrom(prompt),
        dailyMinutes,
        onlyCategoryIds: named.length ? named : undefined,
        skipCategoryIds: skipIds,
        partMinutes,
        numberOrder,
        allDates: reorganize,
      });
      const entry = appendAgentLog({
        timestamp: new Date().toISOString(),
        request: prompt,
        kind: 'plan',
        attempts: 0,
        validationFailures: [],
        proposedCount: plan.changes.length,
        appliedCount: 0,
        rejectedIds: [],
        notes: ['daily mix planned in code, no model call'],
      });
      setErrorMessage(null);
      setAppliedSuccessMessage(null);
      setAppliedIdx(new Set());
      setCurrentResult({
        runId: 'run_' + Date.now(),
        attempts: 0,
        logEntry: entry,
        validation: { isValid: true, failures: [], changeValidations: plan.changes.map(() => ({ valid: true, errors: [] })) },
        plan,
      });
      setSelectedChangeIndices(new Set(plan.changes.map((_, i) => i)));
      refreshLogs();
      return;
    }

    // "My day starts at 10 today": move today's open earlier tasks to start then, in code.
    {
      const startMin = dayStartFrom(prompt);
      if (startMin !== null) {
        const todayIso = formatLocalDate(new Date());
        const d0 = new Date(todayIso + 'T00:00:00').getTime();
        const busy = loadCalSettings().enabled
          ? eventsOn(todayIso)
              .filter((e) => !e.allDay)
              .map((e) => ({ start: Math.max(0, Math.round((e.start - d0) / 60000)), end: Math.min(24 * 60, Math.round((e.end - d0) / 60000)), title: e.title }))
          : [];
        const plan = planDayStart(tasks, todayIso, startMin, busy);
        const entry = appendAgentLog({
          timestamp: new Date().toISOString(),
          request: prompt,
          kind: 'plan',
          attempts: 0,
          validationFailures: [],
          proposedCount: plan.changes.length,
          appliedCount: 0,
          rejectedIds: [],
          notes: ['day start handled in code, no model call'],
        });
        setErrorMessage(null);
        setAppliedSuccessMessage(null);
        setAppliedIdx(new Set());
        setCurrentResult({
          runId: 'run_' + Date.now(),
          attempts: 0,
          logEntry: entry,
          validation: { isValid: true, failures: [], changeValidations: plan.changes.map(() => ({ valid: true, errors: [] })) },
          plan,
        });
        setSelectedChangeIndices(new Set(plan.changes.map((_, i) => i)));
        refreshLogs();
        return;
      }
    }

    // "Unschedule ..." is handled in code, no model call: instant and exact. Still goes through review + Apply.
    if (UNSCHEDULE_RE.test(prompt)) {
      const targets = findUnscheduleTargets(prompt, tasks, categories);
      const entry = appendAgentLog({
        timestamp: new Date().toISOString(),
        request: prompt,
        kind: 'plan',
        attempts: 0,
        validationFailures: [],
        proposedCount: targets.length,
        appliedCount: 0,
        rejectedIds: [],
        notes: ['handled in code, no model call'],
      });
      const changes = targets.map((t) => ({
        op: 'update' as const,
        item_id: t.id,
        fields: { dueDate: '', dueTime: '' },
        reason: 'Return to backlog (remove date and time)',
        source: 'request',
      }));
      setErrorMessage(null);
      setAppliedSuccessMessage(null);
      setAppliedIdx(new Set());
      setCurrentResult({
        runId: 'run_' + Date.now(),
        attempts: 0,
        logEntry: entry,
        validation: { isValid: true, failures: [], changeValidations: changes.map(() => ({ valid: true, errors: [] })) },
        plan: {
          summary: targets.length
            ? `Return ${targets.length} ${targets.length === 1 ? 'item' : 'items'} to the backlog by removing their date and time.`
            : 'No dated items matched your request. Name a category and numbers, for example: unschedule BIDA 6, 8, 9, 10.',
          schedule_today: [],
          problems_found: [],
          changes,
          assumptions: [],
          risks_and_uncertainties: [],
          questions: [],
        },
      });
      setSelectedChangeIndices(new Set(changes.map((_, i) => i)));
      refreshLogs();
      return;
    }

    const key = getAgentApiKey();
    if (!key) {
      setErrorMessage('An API key (Gemini or Claude) is required. Please add one below.');
      return;
    }

    try {
      setIsLoading(true);
      setErrorMessage(null);
      setAppliedSuccessMessage(null);
      setCurrentResult(null);
      setAppliedIdx(new Set());

      setLoadingStep('Building privacy-safe snapshot (Mind & private data excluded)...');
      await new Promise((r) => setTimeout(r, 150));

      const snapshot = buildSnapshot(tasks, categories, habitLogs);

      const idsOf = (names: string[]) =>
        categories.filter((c) => names.includes(courseCode(c))).map((c) => c.id);
      const baseOpts: PlanOptions = {
        ...planOptions,
        sportCategoryIds: idsOf(['SPORT']),
        weeklyOneCategoryIds: idsOf(['BIDA']),
        priorityCategoryIds: idsOf(['ENT', 'EPS']),
        sessionCategoryOrder: ['EPS', 'ENT'].flatMap((n) => idsOf([n])),
      };

      const todayIso = snapshot.today.date;
      // Sport asked for in the request itself: the agent may create or move sport items this time
      baseOpts.sportRequested = SPORT_WORDS_RE.test(prompt);
      // "connected to Mind": new items go to the Mind page's category
      if (/\bmind\b/i.test(prompt)) {
        const men = categories.find((c) => /(^|_)MEN$/i.test(String(c.id)) || /^men$/i.test(String(c.name)));
        baseOpts.mindCategoryId = men?.id || 'cat_MEN';
      }
      const disruption = DISRUPTION_RE.test(prompt);
      // Days off only when the request says you are out (sick, accident, away). "This week" alone is not a day off.
      const off = disruption ? parseDaysOff(prompt, todayIso) : { dates: [] as string[], found: false };
      if (disruption && !off.found && !REPLAN_RE.test(prompt) && !CATCHUP_RE.test(prompt)) {
        throw new Error("Tell me which days you are out, for example: \"I'm out Tuesday to Thursday\" or \"I'm out for 3 days\".");
      }
      const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      // Courses named in the request, by code, full category name or common long name
      const namedCats = categories
        .filter((c) => {
          const words = [String(c.name), courseCode(c)].filter(Boolean).map(esc).join('|');
          return new RegExp(`\\b(${words})\\b`, 'i').test(prompt);
        })
        .map((c) => c.id);
      const longNames: [RegExp, string][] = [
        [/entrepreneurial\s+strateg|entr\.?\s+strateg/i, 'EPS'],
        [/entrepreneurship/i, 'ENT'],
        [/business intelligence|data analytics|\bbida\b/i, 'BIDA'],
        [/\bcoding\b|\bpython\b/i, 'COD'],
      ];
      for (const [re, code] of longNames) {
        if (re.test(prompt)) idsOf([code]).forEach((id) => namedCats.includes(id) || namedCats.push(id));
      }
      const weekNamed = /\b(?:weeks?|sessions?)\s*\d|\bthis week\b|\bnext week\b/i.test(prompt);
      const WORK_RE = /\b(work(ing)? on|focus(ing)? on|study(ing)?|tackle|get ahead|prioriti[sz]e|plan|schedule|revise|update|fix|arrange|spread)\b/i;
      // "I'm in week 6 and want to work on entrepreneurial strategy" revises the items already listed
      const reviseCourse = namedCats.length > 0 && (weekNamed || WORK_RE.test(prompt));
      const replan = REPLAN_RE.test(prompt) || (disruption && off.found) || reviseCourse;
      const catchUp = CATCHUP_RE.test(prompt);
      baseOpts.daysOff = off.dates;
      if (namedCats.length > 0 && EXPLICIT_MOVE_RE.test(prompt)) {
        baseOpts.explicitMove = true;
        baseOpts.dateHints = dateReference(todayIso);
      }
      // "Create / add / make … tasks" (or a numbered list of new items) asks for NEW items: never the
      // reschedule-existing-backlog mode, even when a course like EPS is named or "10.5" looks like a week.
      const createIntent =
        /\b(create|add|make|set up|put in|book|block( out)?|new)\b[^.\n]{0,60}\b(tasks?|items?|events?|reminders?|blocks?|slots?|deadlines?|to-?dos?)\b/i.test(prompt) ||
        (/^\s*(create|add|make|book|schedule)\b/i.test(prompt) && /\n\s*(\d+[.)]|[-*•])\s+\S/.test(prompt));
      const isScheduling =
        !createIntent && (replan || catchUp || reviseCourse || /backlog|unscheduled|session items|\b(EPS|ENT)\b/i.test(prompt));
      // Projects named in a mixed request ("move the BIDA task to today and …"): list their open items in working
      // order so "the BIDA task" points at a real item without the user naming it
      if (namedCats.length) {
        const num = (t: string) => t.match(/^\d+(?:\.\d+)*/)?.[0] || '';
        baseOpts.namedCategoryItems = namedCats.map((cid) => {
          const c = categories.find((x) => x.id === cid)!;
          const open = tasks
            .filter((t) => t.categoryId === cid && !t.completed && t.itemType !== 'habit' && !t.wellbeing)
            .sort(
              (a, b) =>
                Number(Boolean(b.missedFrom)) - Number(Boolean(a.missedFrom)) ||
                (a.dueDate || '9999').localeCompare(b.dueDate || '9999') ||
                num(a.title).localeCompare(num(b.title), undefined, { numeric: true }) ||
                a.title.localeCompare(b.title, undefined, { numeric: true })
            )
            .slice(0, 8);
          return { category: courseCode(c) || c.name, categoryId: cid, items: open.map((t) => ({ item_id: t.id, title: t.title, ...(t.dueDate ? { dueDate: t.dueDate } : {}) })) };
        });
      }
      let result: PlannerRunResult;
      let partialNote = '';

      if (!isScheduling) {
        setLoadingStep(isClaudeKey(apiKey) ? 'Consulting Claude client-side...' : `Consulting Gemini Flash (${AGENT_MODEL_NAME}) client-side...`);
        result = await generateAgentPlan(prompt, snapshot, key, baseOpts);
      } else {
        // One run per week (weeks named in the request), merged into one proposal for review
        let sessions: number[];
        const namedWeeks = /\b(?:weeks?|sessions?)\s*\d/i.test(prompt);
        if (!namedWeeks && off.found) {
          // sessions that contain the days you are out
          sessions = sessionsOverlapping(off.dates[0], off.dates[off.dates.length - 1]);
          if (sessions.length === 0) sessions = targetSessionsFor(prompt, todayIso);
        } else if (catchUp && !namedWeeks) {
          sessions = [];
        } else {
          sessions = targetSessionsFor(prompt, todayIso);
        }
        const courseIds = idsOf(COURSE_CATEGORY_NAMES);
        const named = namedCats;
        const exclude = new Set<string>();
        const runs: { session: number | string; res: PlannerRunResult }[] = [];
        const skipped: number[] = [];
        if (catchUp) {
          setLoadingStep('Carrying overdue items forward...');
          const win = catchUpWindow(todayIso);
          const overdue = rankOverdue(tasks, categories, todayIso, win, exclude, named.length ? named : courseIds);
          if (overdue.length > 0) {
            const res = await generateAgentPlan(prompt, snapshot, key, {
              ...baseOpts,
              backlogOrder: overdue,
              targetWindow: win,
            });
            runs.push({ session: 'Catch-up', res });
            res.plan.changes.forEach((c) => c.item_id && exclude.add(c.item_id));
          } else {
            skipped.push(0);
          }
        }
        for (let i = 0; i < sessions.length; i++) {
          const sn = sessions[i];
          setLoadingStep(
            sessions.length > 1
              ? `Planning week ${sn} (${i + 1} of ${sessions.length}) with ${AGENT_MODEL_NAME}...`
              : `Consulting Gemini Flash (${AGENT_MODEL_NAME}) client-side...`
          );
          let ranked = rankBacklog(tasks, categories, sn, 40, prompt, exclude, {
            includeDated: replan,
            window: sessionWindow(sn),
            onlyCategoryIds: replan && named.length === 0 ? courseIds : undefined,
          });
          if (named.length) ranked = ranked.filter((b) => named.includes(b.categoryId));
          if (ranked.length === 0) {
            skipped.push(sn);
            continue;
          }
          try {
            const res = await generateAgentPlan(prompt, snapshot, key, {
              ...baseOpts,
              backlogOrder: ranked,
              targetWindow: sessionWindow(sn),
            });
            runs.push({ session: sn, res });
            res.plan.changes.forEach((c) => c.item_id && exclude.add(c.item_id));
          } catch (e: any) {
            if (runs.length === 0) throw e;
            partialNote = `Week ${sn} failed (${e?.message || 'error'}). Weeks planned so far are shown below.`;
            break;
          }
        }
        if (runs.length === 0) {
          throw new Error(
            catchUp && sessions.length === 0
              ? 'Nothing is overdue in ENT, EPS, BIDA or COD.'
              : `Nothing to schedule: no items found for week${sessions.length > 1 ? 's' : ''} ${sessions.join(', ')}.`
          );
        }
        const uniq = (xs: string[]) => Array.from(new Set(xs));
        const last = runs[runs.length - 1].res;
        result = {
          runId: 'run_' + Date.now(),
          attempts: runs.reduce((n, r) => n + r.res.attempts, 0),
          logEntry: last.logEntry,
          validation: {
            isValid: runs.every((r) => r.res.validation.isValid),
            failures: uniq(runs.flatMap((r) => r.res.validation.failures)),
            changeValidations: runs.flatMap((r) => r.res.validation.changeValidations),
          },
          plan: {
            summary:
              runs.length > 1
                ? runs.map((r) => `${typeof r.session === 'number' ? `Week ${r.session}` : r.session}: ${r.res.plan.summary}`).join(' ')
                : last.plan.summary,
            schedule_today: [],
            problems_found: runs.flatMap((r) => r.res.plan.problems_found),
            changes: runs.flatMap((r) => r.res.plan.changes),
            assumptions: uniq(runs.flatMap((r) => r.res.plan.assumptions)),
            risks_and_uncertainties: uniq([
              ...runs.flatMap((r) => r.res.plan.risks_and_uncertainties),
              ...(skipped.filter((n) => n > 0).length ? [`No items found for week ${skipped.filter((n) => n > 0).join(', ')}; nothing proposed.`] : []),
            ]),
            questions: runs.flatMap((r) => r.res.plan.questions),
          },
        };
      }
      if (partialNote) setErrorMessage(partialNote);

      setLoadingStep('Validating rules (sleep, sport, deadlines & conflicts)...');
      await new Promise((r) => setTimeout(r, 150));

      setCurrentResult(result);

      // Pre-select only changes that PASSED validation
      const initialSelected = new Set<number>();
      result.plan.changes.forEach((_, idx) => {
        const check = result.validation.changeValidations[idx];
        if (check && check.valid) {
          initialSelected.add(idx);
        }
      });
      setSelectedChangeIndices(initialSelected);

      refreshLogs();
    } catch (err: any) {
      console.error('Agent execution failed', err);
      setErrorMessage(friendlyGeminiError(err) || 'Failed to generate agent plan.');
    } finally {
      setIsLoading(false);
      setLoadingStep('');
    }
  };

  const toggleSelectChange = (index: number) => {
    // Only allow toggling if it passed validation
    const check = currentResult?.validation.changeValidations[index];
    if (check && !check.valid) return;

    setSelectedChangeIndices((prev) => {
      const next = new Set(prev);
      if (next.has(index)) {
        next.delete(index);
      } else {
        next.add(index);
      }
      return next;
    });
  };

  const handleApplySelected = async () => {
    if (!currentResult || isApplying) return;

    const allChanges = currentResult.plan.changes;
    const selectedChanges: ProposedChange[] = [];
    selectedChangeIndices.forEach((idx) => {
      if (allChanges[idx]) {
        selectedChanges.push(allChanges[idx]);
      }
    });

    if (selectedChanges.length === 0) return;

    try {
      setIsApplying(true);
      const defaultCatId = categories[0]?.id || 'custom';

      // saved BEFORE the work starts, so Undo exists even if the app is closed halfway
      saveLastApply({ runId: currentResult.runId, updated: [], logged: [], deleted: [], counted: [], projects: [] });
      const res = await applyProposedChanges(
        selectedChanges,
        allChanges,
        currentResult.runId,
        currentResult.logEntry.id,
        {
          addTask,
          addTasksBulk,
          updateTask,
          deleteTask,
          addEffortLog,
          defaultCategoryId: defaultCatId,
          addCategory,
          categories,
          fallbackCategoryId: categories.find((c) => /^general$/i.test(String(c.name)))?.id,
          tasks,
        }
      );

      setAppliedSuccessMessage(
        `Successfully applied ${res.appliedCount} ${res.appliedCount === 1 ? 'change' : 'changes'} to your schedule!`
      );
      setAppliedIdx((prev) => new Set([...prev, ...selectedChangeIndices]));
      setSelectedChangeIndices(new Set());
      setLastRunId(currentResult.runId);
      saveLastApply({ runId: currentResult.runId, updated: res.updated, logged: res.logged, deleted: res.deleted, counted: res.counted, projects: res.projects });
      refreshLogs();
      setResultOpen(false);
    } catch (err: any) {
      console.error('Failed applying changes', err);
      setErrorMessage(`Failed to apply changes: ${err.message || 'Unknown error'}`);
    } finally {
      setIsApplying(false);
    }
  };

  return (
    <div className="h-full flex flex-col apple-panel rounded-2xl border border-black/10 dark:border-white/10 shadow-xs overflow-hidden">
      {/* Top Bar Header */}
      <div className="pb-1 shrink-0 flex items-center justify-between">
        <span title={`Agent model: ${isClaudeKey(apiKey) ? CLAUDE_MODEL : AGENT_MODEL_NAME}`} />
        <div className="flex items-center gap-2">
          {(lastApply || orphanRun) && (
            <button
              onClick={handleUndoLastApply}
              title="Revert the last applied agent run (restores previous dates and times, removes items it created)"
              className="flex items-center gap-1.5 px-2 py-1 rounded-md text-xs text-[#6E6E73] dark:text-[#A1A1A6] hover:bg-black/[0.04] dark:hover:bg-white/[0.06] transition cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Undo</span>
            </button>
          )}
          <button
            onClick={() => {
              const items = tasks.filter(
                (t) =>
                  lastRunId &&
                  (((t.description || '').startsWith('Created by agent') && (t.description || '').includes(`run: ${lastRunId}`)) ||
                    (lastApply?.runId === lastRunId && lastApply.updated.some((u) => u.id === t.id)))
              );
              const n = downloadIcs(items);
              setIcsMessage(
                n > 0
                  ? `Exported ${n} ${n === 1 ? 'event' : 'events'} to a .ics file. Open it to add them to Apple Calendar.`
                  : 'Nothing to export yet: apply or create something first.'
              );
            }}
            disabled={!lastRunId}
            title="Export items created in the last run as .ics"
            className={`flex items-center gap-1.5 px-2 py-1 rounded-md text-xs transition cursor-pointer ${
              lastRunId
                ? 'text-[#6E6E73] dark:text-[#A1A1A6] hover:bg-black/[0.04] dark:hover:bg-white/[0.06]'
                : 'text-[#8E8E93]/50 cursor-not-allowed'
            }`}
          >
            <Calendar className="w-3.5 h-3.5" />
            
          </button>
        </div>
      </div>

      {/* Main Content Area - Scrollable */}
      <div className={`flex-1 min-h-0 overflow-y-auto ${plain ? 'py-4 flex flex-col gap-8 [&>*]:shrink-0' : 'py-4 space-y-8'}`}>
        {/* Missing API Key Banner */}
        {!apiKey && (
          <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/20 text-[#1C1C1E] dark:text-[#F5F5F7] space-y-3">
            <div className="flex items-start gap-3">
              <Key className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h3 className="text-sm font-semibold">API Key Required</h3>
              </div>
            </div>

            <form onSubmit={handleSaveInlineKey} className="flex flex-col sm:flex-row gap-2 pt-1">
              <input
                type="password"
                placeholder="API key"
                value={inlineKeyInput}
                onChange={(e) => setInlineKeyInput(e.target.value)}
                className="flex-1 px-3 py-2 text-xs rounded-xl bg-white dark:bg-black/30 border border-black/10 dark:border-white/15 focus:outline-none focus:border-[#0A84FF] font-mono text-[#1C1C1E] dark:text-[#F5F5F7]"
              />
              <button
                type="submit"
                disabled={!inlineKeyInput.trim()}
                className="px-4 py-2 bg-[#0A84FF] text-white text-xs font-semibold rounded-xl hover:bg-[#0071E3] transition cursor-pointer disabled:opacity-50"
              >
                Save Key
              </button>
            </form>
          </div>
        )}

        {!plain && <MorningBrief />}
        {!plain && <BacklogReport />}
        {!plain && <MoodScale className="px-1 pt-2" showTags={false} />}
        {!plain && <TrackerPanel />}

        {/* Single composer: type, drop, paste or attach */}
        <div
          style={plain ? { order: -1 } : undefined}
          className={`${plain ? 'tempo-bar rounded-xl px-3 py-1 flex flex-wrap items-center gap-2' : 'p-3 rounded-2xl apple-subpanel space-y-2'} transition ${dragOver ? 'ring-2 ring-[#0A84FF]' : ''}`}
          onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => { e.preventDefault(); setDragOver(false); addFiles(Array.from(e.dataTransfer.files)); }}
        >
          {attached.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {attached.map((f, i) => (
                <span key={f.name + i} className="inline-flex items-center gap-1 pl-2 pr-1 py-1 rounded-lg bg-[#0A84FF]/10 text-[#0A84FF] text-[11px] font-medium">
                  <Paperclip className="w-3 h-3" />
                  <span className="max-w-[200px] truncate">{f.name}</span>
                  <button type="button" aria-label="Remove" onClick={() => setAttached((a) => a.filter((_, j) => j !== i))} className="p-0.5 rounded hover:bg-[#0A84FF]/20 cursor-pointer">
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
          )}
          <textarea
            rows={plain ? 1 : 2}
            placeholder={attached.length > 0 ? '' : plain ? '✨  Tell Tempo' : 'Ask the agent...'}
            value={requestText}
            onChange={(e) => setRequestText(e.target.value)}
            onPaste={(e) => {
              const fs = Array.from(e.clipboardData?.files || []);
              if (fs.length) { e.preventDefault(); addFiles(fs); }
            }}
            disabled={isLoading || !apiKey}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); }
            }}
            className={plain ? 'flex-1 min-w-0 py-3 text-[15px] bg-transparent border-none resize-none focus:outline-none text-[var(--text-primary)]' : 'w-full p-3 text-xs sm:text-sm rounded-xl bg-white/70 dark:bg-black/20 border border-[rgba(60,60,67,0.15)] dark:border-white/10 text-[#1C1C1E] dark:text-[#F5F5F7] focus:outline-none focus:border-[#0A84FF] resize-none'}
          />
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="application/pdf,.pdf,image/*,.ics,text/calendar,.md,.markdown,.txt,text/markdown,text/plain"
            className="hidden"
            onChange={(e) => { addFiles(Array.from(e.target.files || [])); e.target.value = ''; }}
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isLoading || !apiKey}
                title="Attach PDF, image or .ics"
                className="p-2 rounded-xl bg-black/5 dark:bg-white/5 text-[#6E6E73] dark:text-[#A1A1A6] hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer disabled:opacity-50"
              >
                <Paperclip className="w-4 h-4" />
              </button>
            </div>
            <button
              type="button"
              onClick={send}
              disabled={isLoading || !apiKey || (!requestText.trim() && attached.length === 0)}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0A84FF] text-white text-xs font-semibold hover:bg-[#0071E3] transition cursor-pointer disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{attached.length > 0 || requestText.length > LONG_TEXT ? 'Read files' : 'Send'}</span>
            </button>
          </div>
        </div>

        {icsMessage && (
          <div className="text-xs p-2 rounded-lg bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">{icsMessage}</div>
        )}

        {/* Loading State Banner */}
        {isLoading && (
          <div className="p-6 rounded-2xl apple-subpanel flex flex-col items-center justify-center space-y-3 animate-fadeIn">
            <div className="w-8 h-8 border-3 border-[#0A84FF] border-t-transparent rounded-full animate-spin" />
            <div className="text-center space-y-1">
              <p className="text-xs font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
                Planning your schedule...
              </p>
              <p className="text-[11px] text-[#6E6E73] dark:text-[#A1A1A6]">{loadingStep}</p>
            </div>
          </div>
        )}

        {/* Error Message */}
        {errorMessage && (
          <div className="p-4 rounded-2xl bg-red-500/10 border border-red-500/20 text-red-600 dark:text-red-400 text-xs flex items-start gap-2.5 animate-fadeIn">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="space-y-1 flex-1">
              <span className="font-semibold">Error</span>
              <p>{errorMessage}</p>
            </div>
          </div>
        )}

        {/* Applied Success Message */}
        {appliedSuccessMessage && (
          <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 dark:text-emerald-400 text-xs flex items-center gap-2.5 animate-fadeIn">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span className="font-medium">{appliedSuccessMessage}</span>
          </div>
        )}

        {projectAnswer && !isLoading && (
          <div className="p-4 rounded-2xl apple-subpanel space-y-2.5 animate-fadeIn">
            <div className="flex items-start gap-2">
              <span className="text-[10px] font-semibold text-[#0A84FF] mt-0.5">From your projects</span>
              <button type="button" onClick={() => setProjectAnswer(null)} aria-label="Close" className="ml-auto text-[#8E8E93] hover:text-[var(--text-primary)] cursor-pointer text-sm leading-none">×</button>
            </div>
            <p className="text-[11px] text-[#8E8E93]">{projectAnswer.q}</p>
            <p className="text-[13px] text-[var(--text-primary)] whitespace-pre-wrap leading-relaxed">{projectAnswer.answer}</p>
            {projectAnswer.sources.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {projectAnswer.sources.map((h, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => {
                      if (h.kind === 'doc' && h.itemId) openDoc(h.itemId, h.itemTitle);
                      else if (h.kind === 'task') {
                        const t = tasks.find((x) => x.id === h.itemId);
                        if (t) openTaskModal(t);
                      } else {
                        requestOpen(h.pageId, h.kind === 'note' ? h.itemId : undefined);
                        setViewMode('projects');
                      }
                    }}
                    title={h.snippet.slice(0, 300)}
                    className="px-2.5 py-1 rounded-full text-[11px] bg-[#0A84FF]/10 text-[#0A84FF] hover:bg-[#0A84FF]/20 cursor-pointer max-w-[260px] truncate"
                  >
                    {h.pageTitle} › {h.itemTitle}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Results Area */}
        {currentResult && !isLoading && !resultOpen && (
          <button
            type="button"
            onClick={() => setResultOpen(true)}
            className="px-3 py-2 rounded-xl bg-[#0A84FF]/10 text-[#0A84FF] text-xs font-semibold hover:bg-[#0A84FF]/20 transition cursor-pointer"
          >
            Reopen last proposal ({currentResult.plan.changes.length} changes)
          </button>
        )}
        {currentResult && !isLoading && resultOpen && (() => {
          const res = currentResult;
          const chs = res.plan.changes;
          const catOf = (c: ProposedChange) => (c.op === 'project' ? 'new:' + (c.fields?.title || '') : c.fields?.categoryId) || tasks.find((t) => t.id === c.item_id)?.categoryId || '';
          const groups: { id: string; items: number[] }[] = [];
          chs.forEach((c, i) => { const id = catOf(c); let g = groups.find((x) => x.id === id); if (!g) { g = { id, items: [] }; groups.push(g); } g.items.push(i); });
          const cat = (id: string) => {
            if (id.startsWith('new:')) { const pc = chs.find((x) => x.op === 'project' && 'new:' + x.fields?.title === id); return { name: id.slice(4), color: pc?.fields?.color || '#8E8E93', icon: pc?.fields?.icon, isNew: true } as any; }
            return categories.find((c) => c.id === id);
          };
          const dayLabel = (d?: string, tm?: string, dur?: number) => {
            if (!d) return 'Backlog';
            const dt = new Date(d + 'T12:00:00');
            return dt.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) + (tm ? ' ' + tm : '') + (dur ? ' · ' + (dur >= 60 && dur % 60 === 0 ? dur / 60 + 'h' : dur + 'm') : '');
          };
          const isOpenG = (id: string, n: number) => openGroups[id] ?? chs.length <= 40;
          const warn = (i: number) => { const v = res.validation.changeValidations[i]; return v && !v.valid ? v.errors : []; };
          const setMany = (idx: number[], on: boolean) => setSelectedChangeIndices((prev) => { const n = new Set(prev); idx.forEach((i) => { if (on) { if (res.validation.changeValidations[i]?.valid !== false && !appliedIdx.has(i)) n.add(i); } else n.delete(i); }); return n; });
          return (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/30" onClick={() => setResultOpen(false)}>
            <div className="relative w-full max-w-2xl max-h-[88vh] flex flex-col rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/10 dark:border-white/10 shadow-2xl animate-fadeIn" onClick={(e) => e.stopPropagation()}>
              <div className="flex-1 min-h-0 overflow-y-auto px-6 pt-5 pb-3">
                <button type="button" onClick={() => setResultOpen(false)} aria-label="Close" className="absolute top-3 right-3 p-1.5 rounded-lg text-[#8E8E93] hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"><X className="w-4 h-4" /></button>
                {appliedSuccessMessage && <div className="mb-3 text-[13px] text-emerald-600 dark:text-emerald-400 flex items-center gap-2"><CheckCircle2 className="w-4 h-4 shrink-0" />{appliedSuccessMessage}</div>}
                <p className="text-[14px] leading-relaxed pr-8 text-[#1C1C1E] dark:text-[#F5F5F7]">{res.plan.summary || 'Plan ready.'}</p>

                {!res.validation.isValid && (
                  <div className="mt-3 text-[12px] text-amber-600 dark:text-amber-400">
                    <div className="font-semibold">Some changes conflict with rules and are disabled:</div>
                    {res.validation.failures.map((f, i) => <div key={i}>{f}</div>)}
                  </div>
                )}

                {res.plan.problems_found && res.plan.problems_found.length > 0 && (
                  <details className="mt-3 text-[12px] text-[#6E6E73] dark:text-[#A1A1A6]" open={res.plan.problems_found.length <= 2}>
                    <summary className="cursor-pointer select-none text-amber-600 dark:text-amber-400">{res.plan.kind === 'insight' ? 'Findings' : 'To check'} ({res.plan.problems_found.length})</summary>
                    <ul className="mt-1.5 space-y-1 pl-4 list-disc">{res.plan.problems_found.map((p, i) => <li key={i}>{p.detail}</li>)}</ul>
                  </details>
                )}

                {chs.length === 0 ? (
                  <div className="mt-4 text-[13px] text-[#8E8E93]">{res.plan.kind === 'insight' ? 'Overview only. Nothing to apply.' : 'No changes proposed.'}</div>
                ) : (
                  <div className="mt-4">
                    <div className="flex items-baseline pb-1 border-b-[1.5px] border-black/20 dark:border-white/20">
                      <span className="text-[13px] font-bold">Changes ({chs.length})</span>
                      <span className="ml-auto text-[12px] text-[#8E8E93] flex gap-3">
                        <button type="button" className="hover:underline cursor-pointer" onClick={() => setMany(chs.map((_, i) => i), true)}>All</button>
                        <button type="button" className="hover:underline cursor-pointer" onClick={() => setSelectedChangeIndices(new Set())}>None</button>
                      </span>
                    </div>
                    {groups.map((g) => {
                      const c = cat(g.id);
                      const open = isOpenG(g.id, g.items.length);
                      const nSel = g.items.filter((i) => selectedChangeIndices.has(i)).length;
                      return (
                        <div key={g.id || 'other'}>
                          <div className="flex items-center gap-2 py-2 border-b border-black/[0.06] dark:border-white/10">
                            <input type="checkbox" checked={nSel === g.items.length && nSel > 0} ref={(el) => { if (el) el.indeterminate = nSel > 0 && nSel < g.items.length; }} onChange={(e) => setMany(g.items, e.target.checked)} className="w-3.5 h-3.5 cursor-pointer" />
                            <button type="button" className="flex items-center gap-2 flex-1 min-w-0 text-left cursor-pointer" onClick={() => setOpenGroups((o) => ({ ...o, [g.id]: !open }))}>
                              <span className="w-2 h-2 rounded-full shrink-0" style={{ background: c?.color || '#8E8E93' }} />
                              <span className="text-[13px] font-bold truncate">{c?.icon && c?.isNew ? c.icon + ' ' : ''}{c?.name || 'Other'}</span>{c?.isNew && <span className="text-[11px] text-[#0A84FF]">new project</span>}
                              <span className="text-[12px] text-[#8E8E93]">{g.items.length}</span>
                              <span className="ml-auto text-[#8E8E93] text-[11px]">{open ? '▾' : '▸'}</span>
                            </button>
                          </div>
                          {open && g.items.map((i) => {
                            const ch = chs[i]; const ws = warn(i);
                            const title = ch.fields?.title || tasks.find((t) => t.id === ch.item_id)?.title || ch.item_id || 'Item';
                            return (
                              <div key={i} className="pl-5 border-b border-black/[0.05] dark:border-white/5">
                                <label className="flex items-baseline gap-3 py-1.5 cursor-pointer">
                                  <input type="checkbox" checked={selectedChangeIndices.has(i)} disabled={ws.length > 0 || appliedIdx.has(i)} onChange={() => toggleSelectChange(i)} className="w-3.5 h-3.5 cursor-pointer disabled:cursor-not-allowed self-center" />
                                  <span className="flex-1 min-w-0 text-[13px] truncate" title={title}>{ch.op === 'project' ? <span className="text-[#0A84FF]">Create project “{title}”</span> : <>{ch.op !== 'add' && <span className="text-[#8E8E93] mr-1.5">{ch.op}</span>}{title}</>}</span>
                                  <span className="text-[12px] text-[#8E8E93] whitespace-nowrap tabular-nums">{appliedIdx.has(i) ? 'applied' : ch.op === 'project' ? '' : ch.op === 'log' || ch.op === 'count' ? (ch.fields?.minutes ? `${Math.floor(Number(ch.fields.minutes) / 60)}h${Number(ch.fields.minutes) % 60 ? ' ' + (Number(ch.fields.minutes) % 60) + 'm' : ''}` : '') : dayLabel(ch.fields?.dueDate, ch.fields?.dueTime, ch.fields?.duration)}</span>
                                </label>
                                {ws.map((w, k) => <div key={k} className="pl-7 pb-1 text-[11px] text-red-500">{w}</div>)}
                              </div>
                            );
                          })}
                        </div>
                      );
                    })}
                  </div>
                )}

                {((res.plan.assumptions?.length || 0) > 0 || (res.plan.risks_and_uncertainties?.length || 0) > 0) && (
                  <details className="mt-4 text-[12px] text-[#6E6E73] dark:text-[#A1A1A6]">
                    <summary className="cursor-pointer select-none">Notes ({(res.plan.assumptions?.length || 0) + (res.plan.risks_and_uncertainties?.length || 0)})</summary>
                    <ul className="mt-1.5 space-y-1 pl-4 list-disc">
                      {[...(res.plan.assumptions || []), ...(res.plan.risks_and_uncertainties || [])].map((x, i) => <li key={i}>{x}</li>)}
                    </ul>
                  </details>
                )}

                {res.plan.questions && res.plan.questions.length > 0 && (
                  <div className="mt-4 text-[13px]">
                    <div className="font-bold text-[#0A84FF]">Needs an answer</div>
                    {res.plan.questions.map((q, i) => <div key={i} className="py-1 text-[#6E6E73] dark:text-[#A1A1A6]">{q}</div>)}
                  </div>
                )}
              </div>

              {chs.length > 0 && (
                <div className="shrink-0 px-6 py-3 border-t border-black/10 dark:border-white/10 flex items-center justify-between gap-4">
                  <span className="text-[12px] text-[#6E6E73] dark:text-[#A1A1A6]"><strong className="text-[#1C1C1E] dark:text-[#F5F5F7]">{selectedChangeIndices.size}</strong> of {chs.length} selected</span>
                  <button type="button" onClick={handleApplySelected} disabled={selectedChangeIndices.size === 0 || isApplying} className="flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0A84FF] text-white text-[13px] font-semibold hover:bg-[#0071E3] transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed">
                    {isApplying ? (<><div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" /><span>Applying...</span></>) : (<><Check className="w-4 h-4" /><span>Apply</span></>)}
                  </button>
                </div>
              )}
            </div>
          </div>
          );
        })()}

        {footer}

        <ImportPanel
          open={importOpen}
          onClose={() => setImportOpen(false)}
          files={importFiles}
          hint={importHint}
          pastedText={importText}
          runId={importRun}
          onCreated={(runId, count) => {
            setLastRunId(runId);
            setIcsMessage(`Created ${count} ${count === 1 ? 'item' : 'items'} in your calendar.`);
            refreshLogs();
          }}
        />
      </div>
    </div>
  );
};
