import { SPORT_RE } from '../lib/sportWords';
import { AppSnapshot, SnapshotTask } from './snapshot';
import { BacklogItem } from './backlog';

export type AgentOp = 'add' | 'move' | 'update' | 'delete' | 'log' | 'count' | 'project';

export interface ProposedFields {
  title?: string;
  categoryId?: string;
  itemType?: 'reminder' | 'goal';
  dueDate?: string; // YYYY-MM-DD
  dueTime?: string; // HH:MM
  duration?: number; // minutes
  totalMinutes?: number;
  units?: { id: string; minutes: number; done?: boolean; logId?: string; date?: string }[];
  priority?: string;
  status?: string;
  /** op 'add': text kept in the task's notes, and push reminder switch */
  notes?: string;
  reminder?: boolean;
  /** op 'project': colour and emoji of a new course project */
  color?: string;
  icon?: string;
  /** op 'log': minutes spent, on date */
  minutes?: number;
  date?: string;
}

export interface ProposedChange {
  op: AgentOp;
  item_id: string | null;
  fields: ProposedFields;
  reason: string;
  source: string;
}

export interface ProposedScheduleItem {
  item_id: string;
  title: string;
  start: string;
  end: string;
}

export interface ProposedProblem {
  type: 'overdue' | 'deadline_at_risk' | 'overbooked' | 'habit_missed' | 'other' | string;
  item_id?: string;
  detail: string;
}

export interface AgentPlanOutput {
  summary: string;
  schedule_today: ProposedScheduleItem[];
  problems_found: ProposedProblem[];
  changes: ProposedChange[];
  assumptions: string[];
  risks_and_uncertainties: string[];
  questions: string[];
  /** 'insight' = read-only overview computed in code, nothing to apply */
  kind?: 'insight';
}

export interface ChangeValidation {
  valid: boolean;
  errors: string[];
}

export interface PlanValidationResult {
  isValid: boolean;
  failures: string[];
  changeValidations: ChangeValidation[];
}

export const ALLOWED_FIELD_KEYS: (keyof ProposedFields)[] = [
  'title',
  'categoryId',
  'itemType',
  'dueDate',
  'dueTime',
  'duration',
  'totalMinutes',
  'units',
  'priority',
  'status',
];

/**
 * Converts "HH:MM" string to minutes from midnight (0 - 1440)
 */
export function timeToMinutes(timeStr: string): number {
  if (!timeStr || !timeStr.includes(':')) return -1;
  const [h, m] = timeStr.split(':').map((s) => parseInt(s, 10));
  if (isNaN(h) || isNaN(m)) return -1;
  return h * 60 + m;
}

/**
 * Checks if a date string YYYY-MM-DD falls on Monday - Friday
 */
export function isWeekday(dateStr: string): boolean {
  if (!dateStr || !dateStr.includes('-')) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  const day = date.getDay(); // 0 is Sunday, 1 is Monday ... 6 is Saturday
  return day >= 1 && day <= 5;
}

interface SimulatedEvent {
  id: string;
  title: string;
  date: string;
  startMinutes: number;
  endMinutes: number;
  duration: number;
  changeIndex?: number; // undefined if existing task
}

/**
 * Validates a plan proposal against strict deterministic rules:
 * 1. No two events overlap on the same date.
 * 2. No change sets a deadline later than its original date (unless request has 'postpone' or 'move the deadline').
 * 3. No delete operation unless request contains 'delete' or 'remove'.
 * 4. No proposed event overlaps protected time:
 *    - Sleep: 22:00 - 06:30
 *    - Weekday sport: 06:30 - 08:30 (Mon-Fri)
 * 5. Every item_id exists in snapshot, every fields key is allowed, no wellbeing task touched.
 */
export interface PlanOptions {
  /** Category ids in the order they must be scheduled within the week, e.g. [EPS, ENT]: all of the first before any of the next */
  sessionCategoryOrder?: string[];
  /** The week being planned in this run; items without their own session window must land inside it */
  targetWindow?: { from: string; to: string };
  /** Max minutes of NEW study blocks per day (week_plan requests). */
  dailyLimitMinutes?: number;
  /** YYYY-MM-DD dates with no study allowed. */
  daysOff?: string[];
  /** Backlog in the order it must be picked (per category). */
  backlogOrder?: BacklogItem[];
  /** Category ids that should get most of the backlog slots (e.g. ENT, EPS). */
  priorityCategoryIds?: string[];
  /** Categories where at most one backlog item may be scheduled per day (sport). */
  sportCategoryIds?: string[];
  /** Categories where at most one backlog item may be scheduled per calendar week (e.g. BIDA). */
  weeklyOneCategoryIds?: string[];
  /** The request names explicit dates ("move X to Wednesday"). Moving later is allowed; per-day cap, week window, category order and completeness are not enforced. */
  explicitMove?: boolean;
  /** Weekday and date reference sent to the model with explicit moves */
  dateHints?: string;
  /** The request itself asks for sport (swim, gym, core training…): sport items may be created or moved. */
  sportRequested?: boolean;
  /** Open items of each category the request names, in the order they are worked ("the BIDA task" = the first). */
  namedCategoryItems?: { category: string; categoryId: string; items: { item_id: string; title: string; dueDate?: string }[] }[];
  /** Category id of the Mind page, when the request ties new items to Mind. */
  mindCategoryId?: string;
}

/** Words that make a request or an item about sport. */
export const SPORT_WORDS_RE = SPORT_RE;

export function validatePlan(
  plan: AgentPlanOutput,
  snapshot: AppSnapshot,
  request: string,
  options?: PlanOptions
): PlanValidationResult {
  const globalFailures: string[] = [];
  const reqLower = (request || '').toLowerCase();
  const allowPostpone = reqLower.includes('postpone') || reqLower.includes('move the deadline') || Boolean(options?.explicitMove);
  const allowDelete = reqLower.includes('delete') || reqLower.includes('remove');

  const snapshotTaskMap = new Map<string, SnapshotTask>();
  snapshot.tasks.forEach((t) => snapshotTaskMap.set(t.id, t));

  const changes = Array.isArray(plan.changes) ? plan.changes : [];
  const changeValidations: ChangeValidation[] = changes.map(() => ({
    valid: true,
    errors: [],
  }));

  const addError = (changeIndex: number | null, message: string) => {
    globalFailures.push(message);
    if (changeIndex !== null && changeValidations[changeIndex]) {
      changeValidations[changeIndex].valid = false;
      changeValidations[changeIndex].errors.push(message);
    }
  };

  // Rule 5: Check allowed field keys, item_id existence, and wellbeing isolation
  changes.forEach((change, idx) => {
    if (!change || typeof change !== 'object') {
      addError(idx, `Change #${idx + 1} is not a valid change object.`);
      return;
    }

    // Check op
    if (!['add', 'move', 'update', 'delete'].includes(change.op)) {
      addError(idx, `Change #${idx + 1} has invalid operation '${change.op}'.`);
    }

    // Rule 3: No delete operation unless request explicitly asks for it
    if (change.op === 'delete' && !allowDelete) {
      addError(
        idx,
        `Change #${idx + 1} attempted to delete item '${change.item_id}', but deletion is not permitted unless request includes 'delete' or 'remove'.`
      );
    }

    // Check item_id
    if (change.op === 'add') {
      // Must not duplicate an existing id
      if (change.item_id && snapshotTaskMap.has(change.item_id)) {
        addError(idx, `Add operation #${idx + 1} uses an existing item_id '${change.item_id}'.`);
      }
    } else {
      // move, update, delete require existing item_id
      if (!change.item_id) {
        addError(idx, `${change.op.toUpperCase()} operation #${idx + 1} is missing item_id.`);
      } else if (!snapshotTaskMap.has(change.item_id)) {
        addError(
          idx,
          `Item id '${change.item_id}' referenced in change #${idx + 1} does not exist in the snapshot.`
        );
      }
    }

    // Check field keys
    if (change.fields && typeof change.fields === 'object') {
      const keys = Object.keys(change.fields);
      for (const k of keys) {
        if (!ALLOWED_FIELD_KEYS.includes(k as keyof ProposedFields)) {
          addError(
            idx,
            `Change #${idx + 1} includes unauthorized field '${k}'. Only allowlisted fields are permitted.`
          );
        }
      }
    }

    // Rule 2: Deadline postponement check
    if (change.item_id && snapshotTaskMap.has(change.item_id)) {
      const original = snapshotTaskMap.get(change.item_id)!;
      // Course backlog items (ENT, EPS, BIDA, COD sessions) are dated tasks, not deadlines, unless marked high priority or titled "Deadline"
      const inBacklog = (options?.backlogOrder || []).some((b) => b.id === change.item_id);
      const looksLikeDeadline = (original as any).priority === 'high' || /^deadline\b/i.test(original.title || '');
      const isOriginalDeadline = Boolean(original.dueDate && !original.dueTime) && (!inBacklog || looksLikeDeadline);
      const newDueDate = change.fields?.dueDate !== undefined ? change.fields.dueDate : original.dueDate;
      const newDueTime = change.fields?.dueTime !== undefined ? change.fields.dueTime : original.dueTime;
      const isNewDeadline = Boolean(newDueDate && !newDueTime);

      if (isOriginalDeadline && isNewDeadline && original.dueDate && newDueDate) {
        if (newDueDate > original.dueDate && !allowPostpone) {
          addError(
            idx,
            `Cannot move deadline for "${original.title}" from ${original.dueDate} to later date ${newDueDate} without explicit user instruction to postpone or move the deadline.`
          );
        }
      }
    }
  });

  // Rule 4: Protected time check (sleep 22:00-06:30; weekday sport 06:30-08:30)
  changes.forEach((change, idx) => {
    if (change.op === 'delete') return;

    const original = change.item_id ? snapshotTaskMap.get(change.item_id) : undefined;
    const dueDate = change.fields?.dueDate !== undefined ? change.fields.dueDate : original?.dueDate;
    const dueTime = change.fields?.dueTime !== undefined ? change.fields.dueTime : original?.dueTime;
    const duration =
      change.fields?.duration !== undefined
        ? Number(change.fields.duration)
        : original?.duration !== undefined
        ? Number(original.duration)
        : 60;

    // Only scheduled events (dueDate + dueTime) have time slots
    if (dueDate && dueTime) {
      const startMin = timeToMinutes(dueTime);
      if (startMin < 0) {
        addError(idx, `Change #${idx + 1} has invalid time format '${dueTime}'. Must be HH:MM.`);
        return;
      }
      const dur = duration > 0 ? duration : 60;
      const endMin = startMin + dur;

      // Check Sleep: 22:00 (1320) to 06:30 (390)
      // Overlaps if start is before 06:30, or start is at/after 22:00, or event extends past 22:00
      if (startMin < 390) {
        addError(
          idx,
          `Event "${change.fields?.title || original?.title || 'Event'}" at ${dueTime} conflicts with protected sleep time (22:00 - 06:30).`
        );
      }
      if (startMin >= 1320 || endMin > 1320) {
        addError(
          idx,
          `Event "${change.fields?.title || original?.title || 'Event'}" ending at ${Math.floor(endMin / 60)}:${String(endMin % 60).padStart(2, '0')} conflicts with protected sleep time (22:00 - 06:30).`
        );
      }

      // Check Weekday Sport: 06:30 (390) to 08:30 (510) on Mon - Fri. That window is FOR sport, so sport items may use it.
      const changeCat = change.fields?.categoryId || original?.categoryId;
      const isSport =
        Boolean(changeCat && options?.sportCategoryIds?.includes(changeCat)) ||
        SPORT_WORDS_RE.test(String(change.fields?.title || original?.title || ''));
      if (isWeekday(dueDate) && !isSport) {
        const overlapsSport = Math.max(startMin, 390) < Math.min(endMin, 510);
        if (overlapsSport) {
          addError(
            idx,
            `Event "${change.fields?.title || original?.title || 'Event'}" on ${dueDate} (${dueTime}) conflicts with protected weekday sport time (06:30 - 08:30).`
          );
        }
      }
    }
  });

  // Rule 1: No two events overlap on the same date (comparing proposed with each other and existing)
  // Step A: Build full simulated calendar of scheduled events
  const simulatedEvents: SimulatedEvent[] = [];

  // 1. Existing events that are not deleted or moved
  const modifiedItemIds = new Set<string>();
  changes.forEach((c) => {
    if (c.item_id) modifiedItemIds.add(c.item_id);
  });

  snapshot.tasks.forEach((t) => {
    if (!modifiedItemIds.has(t.id) && t.dueDate && t.dueTime) {
      const startMin = timeToMinutes(t.dueTime);
      const dur = t.duration && t.duration > 0 ? t.duration : 60;
      if (startMin >= 0) {
        simulatedEvents.push({
          id: t.id,
          title: t.title,
          date: t.dueDate,
          startMinutes: startMin,
          endMinutes: startMin + dur,
          duration: dur,
        });
      }
    }
  });

  // 2. Add proposed events from changes
  changes.forEach((change, idx) => {
    if (change.op === 'delete') return;

    const original = change.item_id ? snapshotTaskMap.get(change.item_id) : undefined;
    const dueDate = change.fields?.dueDate !== undefined ? change.fields.dueDate : original?.dueDate;
    const dueTime = change.fields?.dueTime !== undefined ? change.fields.dueTime : original?.dueTime;
    const duration =
      change.fields?.duration !== undefined
        ? Number(change.fields.duration)
        : original?.duration !== undefined
        ? Number(original.duration)
        : 60;
    const title = change.fields?.title || original?.title || 'Scheduled Event';

    if (dueDate && dueTime) {
      const startMin = timeToMinutes(dueTime);
      const dur = duration > 0 ? duration : 60;
      if (startMin >= 0) {
        simulatedEvents.push({
          id: change.item_id || `new_event_${idx}`,
          title,
          date: dueDate,
          startMinutes: startMin,
          endMinutes: startMin + dur,
          duration: dur,
          changeIndex: idx,
        });
      }
    }
  });

  // 3. Check pairwise overlaps by date
  const eventsByDate = new Map<string, SimulatedEvent[]>();
  simulatedEvents.forEach((ev) => {
    const list = eventsByDate.get(ev.date) || [];
    list.push(ev);
    eventsByDate.set(ev.date, list);
  });

  eventsByDate.forEach((dayEvents, date) => {
    for (let i = 0; i < dayEvents.length; i++) {
      for (let j = i + 1; j < dayEvents.length; j++) {
        const evA = dayEvents[i];
        const evB = dayEvents[j];

        // If same logical item, skip
        if (evA.id === evB.id) continue;

        // Check overlap: startA < endB && startB < endA
        const overlaps = evA.startMinutes < evB.endMinutes && evB.startMinutes < evA.endMinutes;
        if (overlaps) {
          const timeA = `${Math.floor(evA.startMinutes / 60)}:${String(evA.startMinutes % 60).padStart(2, '0')}-${Math.floor(evA.endMinutes / 60)}:${String(evA.endMinutes % 60).padStart(2, '0')}`;
          const timeB = `${Math.floor(evB.startMinutes / 60)}:${String(evB.startMinutes % 60).padStart(2, '0')}-${Math.floor(evB.endMinutes / 60)}:${String(evB.endMinutes % 60).padStart(2, '0')}`;
          const msg = `Schedule conflict on ${date}: "${evA.title}" (${timeA}) overlaps with "${evB.title}" (${timeB}).`;

          if (evA.changeIndex !== undefined) addError(evA.changeIndex, msg);
          if (evB.changeIndex !== undefined) addError(evB.changeIndex, msg);
          if (evA.changeIndex === undefined && evB.changeIndex === undefined) {
            globalFailures.push(msg);
          }
        }
      }
    }
  });

  // Rule 6 (week plan): new blocks per day must not exceed the daily limit, and none on days off
  if (options && (options.dailyLimitMinutes || (options.daysOff && options.daysOff.length))) {
    const perDay = new Map<string, { minutes: number; idxs: number[] }>();
    changes.forEach((change, idx) => {
      if (change.op !== 'add') return;
      const date = change.fields?.dueDate;
      if (!date) return;
      const dur = Number(change.fields?.duration) > 0 ? Number(change.fields.duration) : 60;
      const cur = perDay.get(date) || { minutes: 0, idxs: [] };
      cur.minutes += dur;
      cur.idxs.push(idx);
      perDay.set(date, cur);
    });
    perDay.forEach((v, date) => {
      if (options.daysOff?.includes(date)) {
        v.idxs.forEach((i) => addError(i, `Study block on ${date}, which is a day off.`));
      }
      if (options.dailyLimitMinutes && v.minutes > options.dailyLimitMinutes) {
        const msg = `New study blocks on ${date} total ${v.minutes} min, over the daily limit of ${options.dailyLimitMinutes} min.`;
        v.idxs.forEach((i) => addError(i, msg));
      }
    });
  }

  // Replan: items the model left on their current (still valid) date are not in `changes`; count them as scheduled
  const keptByBacklog: { b: BacklogItem; date: string }[] = [];
  if (options?.backlogOrder && options.backlogOrder.length) {
    const touched = new Set(changes.filter((c) => c.item_id && c.fields?.dueDate).map((c) => c.item_id));
    const todayK = snapshot.today?.date || '';
    options.backlogOrder.forEach((b) => {
      const d = b.currentDate;
      if (!d || touched.has(b.id) || d < todayK) return;
      if (options.daysOff?.includes(d)) return;
      if (b.window && (d < b.window.from || d > b.window.to)) return;
      if (!b.window && options.targetWindow && (d < options.targetWindow.from || d > options.targetWindow.to)) return;
      keptByBacklog.push({ b, date: d });
    });
  }

  // Rule 7 (backlog): items must be picked in order within each category, and scheduled in that order
  if (options?.backlogOrder && options.backlogOrder.length) {
    const byId = new Map(options.backlogOrder.map((b) => [b.id, b]));
    const scheduled = new Map<string, { idx: number; key: string }>();
    changes.forEach((c, idx) => {
      if ((c.op === 'update' || c.op === 'move') && c.item_id && byId.has(c.item_id) && c.fields?.dueDate) {
        scheduled.set(c.item_id, { idx, key: `${c.fields.dueDate} ${c.fields.dueTime || '00:00'}` });
      }
    });
    keptByBacklog.forEach((k) => scheduled.set(k.b.id, { idx: -1, key: `${k.date} 00:00` }));
    const err7 = (i: number, msg: string) => (i >= 0 ? addError(i, msg) : globalFailures.push(msg));
    const cats = new Set(options.backlogOrder.map((b) => b.categoryId));
    cats.forEach((cat) => {
      const items = options.backlogOrder!.filter((b) => b.categoryId === cat).sort((a, b) => a.seq - b.seq);
      let skipped: BacklogItem | null = null;
      let lastKey = '';
      let lastTitle = '';
      items.forEach((b) => {
        const sc = scheduled.get(b.id);
        if (!sc) {
          if (!skipped) skipped = b;
          return;
        }
        if (skipped) {
          err7(sc.idx, `"${b.title}" was scheduled before "${skipped.title}", which comes earlier in the backlog order. Pick backlog items in order.`);
        }
        if (lastKey && sc.key < lastKey) {
          err7(sc.idx, `"${b.title}" is scheduled before "${lastTitle}", which comes earlier in the backlog order.`);
        }
        if (sc.key > lastKey) {
          lastKey = sc.key;
          lastTitle = b.title;
        }
      });
    });
  }

  // Rule 9 (backlog completeness, bulk size, sport): session items all scheduled; sport <=1/day
  if (options?.backlogOrder && options.backlogOrder.length) {
    const todayIso = snapshot.today?.date || '';
    const nowTime = snapshot.today?.time || '';
    const byId = new Map(options.backlogOrder.map((b) => [b.id, b]));
    const perDayCat = new Map<string, number>();
    const scheduledIds = new Set<string>();
    keptByBacklog.forEach((k) => {
      if (k.b.window) {
        const kk = `${k.date}|${k.b.categoryId}`;
        perDayCat.set(kk, (perDayCat.get(kk) || 0) + 1);
      }
      if (options.weeklyOneCategoryIds?.includes(k.b.categoryId)) {
        const [yy, mm, dd] = k.date.split('-').map(Number);
        const dt = new Date(Date.UTC(yy, mm - 1, dd));
        dt.setUTCDate(dt.getUTCDate() - ((dt.getUTCDay() + 6) % 7));
        const wk = `weekly|${k.b.categoryId}|${dt.toISOString().slice(0, 10)}`;
        perDayCat.set(wk, (perDayCat.get(wk) || 0) + 1);
      }
    });
    changes.forEach((c, idx) => {
      if (!c.item_id || !c.fields?.dueDate) return;
      const b = byId.get(c.item_id);
      if (!b) return;
      scheduledIds.add(b.id);
      const d = c.fields.dueDate;
      if (todayIso && d === todayIso && nowTime && c.fields.dueTime && c.fields.dueTime < nowTime) {
        addError(idx, `"${b.title}" is scheduled today at ${c.fields.dueTime}, which has already passed.`);
      }
      if (b.window) {
        const k = `${d}|${b.categoryId}`;
        const n = (perDayCat.get(k) || 0) + 1;
        perDayCat.set(k, n);
      }
      if (options.weeklyOneCategoryIds?.includes(b.categoryId)) {
        const [yy, mm, dd] = d.split('-').map(Number);
        const dt = new Date(Date.UTC(yy, mm - 1, dd));
        const dow = (dt.getUTCDay() + 6) % 7; // Monday = 0
        dt.setUTCDate(dt.getUTCDate() - dow);
        const k = `weekly|${b.categoryId}|${dt.toISOString().slice(0, 10)}`;
        const n = (perDayCat.get(k) || 0) + 1;
        perDayCat.set(k, n);
        if (n > 1) addError(idx, `"${b.title}" is a second item of this category in the week of ${dt.toISOString().slice(0, 10)}; only one per week is allowed.`);
      }
      if (options.sportCategoryIds?.includes(b.categoryId)) {
        const k = `sport|${d}`;
        const n = (perDayCat.get(k) || 0) + 1;
        perDayCat.set(k, n);
        if (n > 1) addError(idx, `More than one sport item on ${d}.`);
      }
    });
    keptByBacklog.forEach((k) => scheduledIds.add(k.b.id));
    options.backlogOrder.forEach((b) => {
      if (b.window && b.window.to >= todayIso && !scheduledIds.has(b.id) && !options.explicitMove) {
        globalFailures.push(`Session item "${b.title}" was not scheduled in its week (${b.window.from} to ${b.window.to}).`);
      }
    });
  }

  // Explicit move requests must produce changes
  if (options?.explicitMove && changes.length === 0) {
    globalFailures.push('The request names explicit target dates and authorises the move. Return the changes: put each matching item from backlog_in_order on the date named in the request. Do not refuse and do not ask whether to postpone.');
  }

  // Rule 10: the agent never creates or changes sport items on its own (the user plans sport by hand),
  // unless the request itself asks for sport ("create a swimming session", "move my run")
  if (options?.sportCategoryIds?.length && !options.sportRequested) {
    changes.forEach((c, idx) => {
      const orig = c.item_id ? snapshotTaskMap.get(c.item_id) : undefined;
      const cat = c.fields?.categoryId || orig?.categoryId;
      if (cat && options.sportCategoryIds!.includes(cat)) {
        addError(idx, 'Sport items are planned by hand; the agent must not create or change them.');
      }
    });
  }

  // Rule 8 (backlog windows): items with a session window must land inside it; nothing in the past
  if (options?.backlogOrder && options.backlogOrder.length) {
    const todayIso = snapshot.today?.date || '';
    const byId = new Map(options.backlogOrder.map((b) => [b.id, b]));
    changes.forEach((c, idx) => {
      if (!c.item_id || !c.fields?.dueDate) return;
      const b = byId.get(c.item_id);
      if (!b) return;
      const d = c.fields.dueDate;
      if (todayIso && d < todayIso) {
        addError(idx, `"${b.title}" is scheduled on ${d}, which is in the past.`);
      }
      if (b.window && b.window.to >= todayIso && (d < b.window.from || d > b.window.to) && !options.explicitMove) {
        addError(idx, `"${b.title}" belongs to the week ${b.window.from} to ${b.window.to} but is scheduled on ${d}.`);
      }
      if (options.daysOff?.includes(d)) {
        addError(idx, `"${b.title}" is scheduled on ${d}, a day you are out.`);
      }
      if (!b.window && options.targetWindow && !options.explicitMove && (d < options.targetWindow.from || d > options.targetWindow.to)) {
        addError(idx, `"${b.title}" must be scheduled in the week ${options.targetWindow.from} to ${options.targetWindow.to}, not on ${d}.`);
      }
    });

    // Rule 11: session categories in the requested order (e.g. all EPS days before any ENT day)
    const order = options.sessionCategoryOrder || [];
    if (order.length > 1 && !options.explicitMove) {
      const dates = new Map<string, { min: string; max: string; idxs: number[] }>();
      changes.forEach((c, idx) => {
        if (!c.item_id || !c.fields?.dueDate) return;
        const b = byId.get(c.item_id);
        if (!b || !order.includes(b.categoryId)) return;
        const cur = dates.get(b.categoryId) || { min: c.fields.dueDate, max: c.fields.dueDate, idxs: [] };
        if (c.fields.dueDate < cur.min) cur.min = c.fields.dueDate;
        if (c.fields.dueDate > cur.max) cur.max = c.fields.dueDate;
        cur.idxs.push(idx);
        dates.set(b.categoryId, cur);
      });
      for (let i = 0; i < order.length - 1; i++) {
        const first = dates.get(order[i]);
        for (let j = i + 1; j < order.length; j++) {
          const later = dates.get(order[j]);
          if (first && later && first.max >= later.min) {
            const msg = `Order rule: all items of the first category must be on earlier days than the next (last ${first.max}, next starts ${later.min}). Put EPS in the first part of the week and ENT in the second part.`;
            later.idxs.forEach((x) => addError(x, msg));
          }
        }
      }
    }
  }

  return {
    isValid: globalFailures.length === 0,
    failures: Array.from(new Set(globalFailures)),
    changeValidations,
  };
}
