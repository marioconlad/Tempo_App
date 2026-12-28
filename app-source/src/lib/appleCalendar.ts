import { useEffect, useState } from 'react';
import { Task, Category } from '../types';
import { formatLocalDate } from './streak';
import { isEventTask } from './display';

/**
 * Two-way link with Apple Calendar (macOS app only).
 * - Your calendars → Tempo: events are read (all accounts in Calendar.app) and shown next to the plan; the agent plans around them.
 * - Tempo → Calendar: dated one-off items live in a separate "Tempo" calendar.
 * - Moving or renaming a Tempo event in Calendar updates the item in Tempo. An event you add to the Tempo calendar becomes a Tempo item.
 * Tempo never changes events in your other calendars.
 */
export interface CalEvent {
  id: string;
  title: string;
  start: number;
  end: number;
  allDay: boolean;
  calendar: string;
  calendarId: string;
  color: string;
  location?: string;
  notes?: string;
  recurring?: boolean;
  tempo?: boolean;
}

interface Settings {
  enabled: boolean;
  lastSync?: string;
  lastError?: string;
  status?: number; // 0 not asked, 2 denied, 3 full access, 4 write only
}
interface Link {
  eventId: string;
  sig: string;
}

const KEY = 'tempo_calendar_v1';
const LINKS = 'tempo_cal_links_v1';
const CACHE = 'tempo_cal_events_v1';
const EVT = 'tempo-calendar-changed';
const NOTE_MARK = 'tempo:';

const api = (): ((req: any) => Promise<any>) | null => (typeof window !== 'undefined' && (window as any).electronAPI?.calendar) || null;
export const calendarAvailable = () => !!api() && /Mac/i.test(navigator.platform || navigator.userAgent);

const read = <T,>(k: string, d: T): T => {
  try {
    const v = JSON.parse(localStorage.getItem(k) || 'null');
    return v ?? d;
  } catch {
    return d;
  }
};
const write = (k: string, v: any) => {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {
    /* ignore */
  }
};
const notify = () => window.dispatchEvent(new Event(EVT));

export const loadCalSettings = (): Settings => read<Settings>(KEY, { enabled: false });
const saveSettings = (p: Partial<Settings>) => {
  write(KEY, { ...loadCalSettings(), ...p });
  notify();
};
export const loadCalEvents = (): CalEvent[] => read<{ events: CalEvent[] }>(CACHE, { events: [] }).events || [];

/** Events from your own calendars (not the Tempo calendar), for one day (YYYY-MM-DD). */
export const eventsOn = (date: string, events: CalEvent[] = loadCalEvents()): CalEvent[] => {
  const d0 = new Date(date + 'T00:00:00').getTime();
  const d1 = d0 + 86400000;
  return events.filter((e) => !e.tempo && e.start < d1 && e.end > d0).sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.start - b.start);
};

export function useCalendar() {
  const [s, setS] = useState(() => ({ settings: loadCalSettings(), events: loadCalEvents() }));
  useEffect(() => {
    const f = () => setS({ settings: loadCalSettings(), events: loadCalEvents() });
    window.addEventListener(EVT, f);
    window.addEventListener('storage', f);
    return () => {
      window.removeEventListener(EVT, f);
      window.removeEventListener('storage', f);
    };
  }, []);
  return s;
}

const hm = (ms: number) => {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};
const at = (date: string, time?: string) => new Date(`${date}T${time || '00:00'}:00`).getTime();

/** What a Tempo item looks like in the calendar. */
const taskShape = (t: Task) => {
  const allDay = !t.dueTime;
  const start = at(t.dueDate!, t.dueTime);
  const end = allDay ? start + 86400000 : start + (t.duration || 60) * 60000;
  return { title: t.title, allDay, start, end };
};
const sigOf = (x: { title: string; allDay: boolean; start: number; end: number }) => {
  const date = formatLocalDate(new Date(x.start));
  return x.allDay ? `${x.title}|${date}` : `${x.title}|${date}|${hm(x.start)}|${Math.round((x.end - x.start) / 60000)}`;
};

/** Items that belong in the Tempo calendar. */
const syncable = (t: Task, from: string, to: string, privateCats: Set<string>) =>
  !t.completed &&
  !!t.dueDate &&
  t.dueDate >= from &&
  t.dueDate <= to &&
  t.itemType !== 'habit' &&
  !(t.repeatDays && t.repeatDays.length) &&
  !t.wellbeing &&
  !privateCats.has(t.categoryId) &&
  !isEventTask(t); // imported calendar events are already in your calendar

export interface SyncDeps {
  tasks: Task[];
  categories: Category[];
  updateTask: (id: string, updates: Partial<Task>, desc?: string) => Promise<void> | void;
  addTask: (t: any) => Promise<any> | any;
}

let running = false;

export async function connectCalendar(): Promise<Settings> {
  const call = api();
  if (!call) return { enabled: false, lastError: 'Only in the Mac app.' };
  const r = await call({ op: 'request' });
  if (r?.status === 3) {
    saveSettings({ enabled: true, status: 3, lastError: undefined });
  } else {
    saveSettings({
      enabled: false,
      status: r?.status,
      lastError:
        r?.status === 2 || r?.status === 1
          ? 'Access is off. Turn on Tempo in System Settings › Privacy & Security › Calendars, then connect again.'
          : r?.status === 4
          ? 'Tempo only has "add events" access. Choose "Full access" in System Settings › Privacy & Security › Calendars.'
          : r?.error || 'Calendar did not answer.',
    });
  }
  return loadCalSettings();
}

/**
 * Move one event (one occurrence, for repeating events) to a new time, or give it a new length, after a drag in the day view.
 * The cached copy moves at once so the block stays where it was dropped; the next sync confirms it.
 */
export async function moveCalendarEvent(ev: Pick<CalEvent, 'id' | 'start' | 'end'>, newStart: number, newDurMs?: number): Promise<string | null> {
  const call = api();
  if (!call) return 'Only in the Mac app.';
  const dur = newDurMs && newDurMs > 0 ? newDurMs : ev.end - ev.start; // a stretched edge changes the length
  const cache = read<{ events: CalEvent[] }>(CACHE, { events: [] });
  write(CACHE, { ...cache, events: (cache.events || []).map((e) => (e.id === ev.id && e.start === ev.start ? { ...e, start: newStart, end: newStart + dur } : e)) });
  notify();
  const r = await call({ op: 'move', eventId: ev.id, oldStart: ev.start, start: newStart, end: newStart + dur });
  if (r?.ok) return null;
  // put it back
  write(CACHE, cache);
  notify();
  return r?.error || 'Calendar did not answer.';
}

export function disconnectCalendar() {
  saveSettings({ enabled: false });
}

/** One full sync. Safe to call often: it only writes what changed. */
export async function syncCalendar(deps: SyncDeps): Promise<void> {
  const call = api();
  const s = loadCalSettings();
  if (!call || !s.enabled || running) return;
  running = true;
  try {
    const now = new Date();
    const fromD = new Date(now);
    fromD.setDate(fromD.getDate() - 14);
    fromD.setHours(0, 0, 0, 0);
    const toD = new Date(now);
    toD.setDate(toD.getDate() + 90);
    toD.setHours(23, 59, 59, 0);
    const from = formatLocalDate(fromD);
    const to = formatLocalDate(toD);

    const res = await call({ op: 'list', from: fromD.getTime(), to: toD.getTime() });
    if (res?.error) {
      saveSettings({ lastError: res.error === 'no-access' ? 'Calendar access was removed. Connect again.' : res.error, status: res.status ?? s.status, ...(res.error === 'no-access' ? { enabled: false } : {}) });
      return;
    }
    const events: CalEvent[] = Array.isArray(res?.events) ? res.events : [];
    write(CACHE, { fetchedAt: Date.now(), events });

    const links: Record<string, Link> = read(LINKS, {});
    const tempoEvents = new Map(events.filter((e) => e.tempo).map((e) => [e.id, e] as [string, CalEvent]));
    const privateCats = new Set(deps.categories.filter((c) => /^(cat_)?men$/i.test(c.id) || /^men$/i.test(c.name)).map((c) => c.id));
    const taskById = new Map(deps.tasks.map((t) => [t.id, t] as [string, Task]));

    const upserts: any[] = [];
    const removes: string[] = [];
    const linkedEventIds = new Set<string>();

    for (const t of deps.tasks) {
      if (!syncable(t, from, to, privateCats)) continue;
      const shape = taskShape(t);
      const tSig = sigOf(shape);
      const link = links[t.id];
      const ev = link ? tempoEvents.get(link.eventId) : undefined;
      if (link) linkedEventIds.add(link.eventId);
      if (link && ev) {
        const eSig = sigOf(ev);
        if (tSig !== link.sig) {
          // changed in Tempo → push
          if (eSig !== tSig) upserts.push({ taskId: t.id, eventId: link.eventId, ...shape, notes: NOTE_MARK + t.id });
          else links[t.id] = { eventId: link.eventId, sig: tSig };
        } else if (eSig !== link.sig) {
          // changed in Calendar → pull
          const date = formatLocalDate(new Date(ev.start));
          const updates: Partial<Task> = { title: ev.title || t.title, dueDate: date };
          if (ev.allDay) {
            updates.dueTime = undefined;
          } else {
            updates.dueTime = hm(ev.start);
            updates.duration = Math.max(5, Math.round((ev.end - ev.start) / 60000));
          }
          await deps.updateTask(t.id, updates, `Changed in Calendar: "${t.title}"`);
          links[t.id] = { eventId: link.eventId, sig: eSig };
        }
      } else {
        // new, or its event was removed in Calendar: (re)create it
        upserts.push({ taskId: t.id, ...shape, notes: NOTE_MARK + t.id });
      }
    }

    // Linked items that no longer belong in the calendar (done, undated, deleted, private)
    for (const [taskId, link] of Object.entries(links)) {
      const t = taskById.get(taskId);
      if (t && syncable(t, from, to, privateCats)) continue;
      const outOfWindow = t && t.dueDate && !t.completed && (t.dueDate < from || t.dueDate > to);
      if (outOfWindow) continue; // keep far-away items linked
      removes.push(link.eventId);
      delete links[taskId];
    }

    // Events you added to the Tempo calendar yourself → new Tempo items
    const known = new Set(Object.values(links).map((l) => l.eventId));
    const fallbackCat = deps.categories.find((c) => /general/i.test(c.name)) || deps.categories.find((c) => !privateCats.has(c.id));
    for (const ev of tempoEvents.values()) {
      if (known.has(ev.id) || linkedEventIds.has(ev.id)) continue;
      const mark = (ev.notes || '').match(/tempo:([\w-]+)/);
      if (mark) {
        const t = taskById.get(mark[1]);
        if (t && syncable(t, from, to, privateCats)) links[t.id] = { eventId: ev.id, sig: sigOf(ev) };
        else removes.push(ev.id); // its item was deleted or finished in Tempo
        continue;
      }
      if (!fallbackCat || ev.recurring) continue;
      const cat = deps.categories.find((c) => !privateCats.has(c.id) && new RegExp(`\\b${c.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(ev.title)) || fallbackCat;
      const date = formatLocalDate(new Date(ev.start));
      const created = await deps.addTask({
        title: ev.title || 'Untitled',
        categoryId: cat.id,
        itemType: 'reminder',
        status: 'todo',
        dueDate: date,
        ...(ev.allDay ? {} : { dueTime: hm(ev.start), duration: Math.max(5, Math.round((ev.end - ev.start) / 60000)) }),
        description: ev.location ? `At ${ev.location}` : undefined,
      });
      const id = created && typeof created === 'object' ? created.id : typeof created === 'string' ? created : undefined;
      if (id) {
        links[id] = { eventId: ev.id, sig: sigOf(ev) };
        upserts.push({ taskId: id, eventId: ev.id, title: ev.title, allDay: ev.allDay, start: ev.start, end: ev.end, notes: NOTE_MARK + id });
      }
    }

    if (upserts.length) {
      const r = await call({ op: 'upsert', items: upserts });
      for (const x of r?.results || []) {
        if (!x.ok || !x.eventId) continue;
        const u = upserts.find((y) => y.taskId === x.taskId);
        if (u) links[x.taskId] = { eventId: x.eventId, sig: sigOf(u) };
      }
      if (r?.error) saveSettings({ lastError: r.error });
    }
    if (removes.length) await call({ op: 'remove', eventIds: Array.from(new Set(removes)) });

    write(LINKS, links);
    saveSettings({ lastSync: new Date().toISOString(), lastError: undefined, status: 3 });
  } catch (e: any) {
    saveSettings({ lastError: e?.message || String(e) });
  } finally {
    running = false;
  }
}

/** Busy blocks for the agent: your own calendar events in the next days. */
export function busyForAgent(days = 21) {
  const now = Date.now();
  const until = now + days * 86400000;
  return loadCalEvents()
    .filter((e) => !e.tempo && e.end > now - 86400000 && e.start < until)
    .slice(0, 200)
    .map((e) => ({
      title: e.title,
      date: formatLocalDate(new Date(e.start)),
      ...(e.allDay ? { allDay: true } : { start: hm(e.start), end: hm(e.end) }),
      calendar: e.calendar,
    }));
}
