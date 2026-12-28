import { useEffect, useState } from 'react';
import type { CalEvent } from './appleCalendar';

/**
 * Links Apple Calendar events to Tempo projects. Two ways:
 *   1. a #tag in the event's title or notes that matches a project name (e.g. "#ENT"), set in Apple Calendar
 *   2. picking a project on the event in Tempo's calendar (kept here, on this Mac only)
 * A pick in Tempo wins over a tag. Recurring events share one id, so a pick applies to the whole series.
 * "none" means the user unlinked an event that a tag would otherwise link.
 */
const KEY = 'tempo_event_projects_v1';
const EVT = 'tempo-event-projects';
type LinkMap = Record<string, string>; // event id → category id, or 'none'

export const loadLinks = (): LinkMap => {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '{}');
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
};
export const setEventProject = (eventId: string, categoryId: string | null) => {
  const m = { ...loadLinks() };
  if (categoryId === null) delete m[eventId];
  else m[eventId] = categoryId;
  try {
    localStorage.setItem(KEY, JSON.stringify(m));
  } catch {
    /* ignore */
  }
  window.dispatchEvent(new Event(EVT));
};

export function useEventLinks(): LinkMap {
  const [m, setM] = useState(loadLinks);
  useEffect(() => {
    const f = () => setM(loadLinks());
    window.addEventListener(EVT, f);
    window.addEventListener('storage', f);
    return () => {
      window.removeEventListener(EVT, f);
      window.removeEventListener('storage', f);
    };
  }, []);
  return m;
}

/** The project an event belongs to, from a pick in Tempo or a #tag in Apple Calendar. */
export const projectOfEvent = (
  e: Pick<CalEvent, 'id' | 'title' | 'notes'>,
  categories: { id: string; name: string; type?: string }[],
  links: LinkMap
): string | undefined => {
  const pick = links[e.id];
  if (pick === 'none') return undefined;
  if (pick && categories.some((c) => c.id === pick)) return pick;
  const tags = `${e.title || ''} ${e.notes || ''}`.match(/#[\p{L}\p{N}_-]+/gu) || [];
  for (const tag of tags) {
    const k = tag.slice(1).toLowerCase();
    const c = categories.find((x) => x.name.toLowerCase() === k || (x.type || '').toLowerCase() === k);
    if (c) return c.id;
  }
  return undefined;
};

/** Title without the project #tags, for display. */
export const cleanEventTitle = (title: string, categories: { name: string; type?: string }[]) =>
  title
    .replace(/#[\p{L}\p{N}_-]+/gu, (tag) => {
      const k = tag.slice(1).toLowerCase();
      return categories.some((c) => c.name.toLowerCase() === k || (c.type || '').toLowerCase() === k) ? '' : tag;
    })
    .replace(/\s+/g, ' ')
    .trim();

export interface MeetingTime {
  id: string; // event id + start
  date: string; // YYYY-MM-DD (local)
  categoryId: string;
  title: string;
  minutes: number;
}
const ymd = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
/**
 * Time spent in meetings linked to a project, per day. Only the part that has already happened counts
 * (a meeting tomorrow adds nothing yet). All-day events and Tempo's own synced tasks are skipped,
 * and an event that runs past midnight is split over the two days.
 */
export function meetingTime(
  events: CalEvent[],
  categories: { id: string; name: string; type?: string }[],
  links: LinkMap,
  now: number = Date.now()
): MeetingTime[] {
  const out: MeetingTime[] = [];
  events.forEach((e) => {
    if (e.allDay || e.tempo || e.start >= now) return;
    const cat = projectOfEvent(e, categories, links);
    if (!cat) return;
    let s = e.start;
    const end = Math.min(e.end, now);
    while (s < end) {
      const d = new Date(s);
      const midnight = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime();
      const stop = Math.min(end, midnight);
      const minutes = Math.round((stop - s) / 60000);
      if (minutes > 0) out.push({ id: e.id + ':' + e.start, date: ymd(s), categoryId: cat, title: cleanEventTitle(e.title, categories), minutes });
      s = stop;
    }
  });
  return out;
}
