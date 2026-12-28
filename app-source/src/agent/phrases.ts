/**
 * Plain-language planning phrases, handled in code (exact, instant, no model call):
 *   "I plan to study 2h per day every day this week on SQL"
 *   "swim Mon, Wed, Fri for 1h" / "run Tuesday and Thursday 7pm 45 min for 4 weeks"
 *   "plan 3 sessions of 1.5h on SQL this week"
 *   "move SQL fundamentals to tomorrow" / "mark SQL fundamentals done"
 *   "block Friday afternoon" / "what do I have today?"
 * Everything returns a normal CodeResult, so it lands on the usual review card with Apply and Undo.
 */
import type { Category, Task } from '../types';
import { addDays, resolveDatePhrase, weekdayOf } from '../lib/relativeDate';
import { namedCategoryIds } from './backlog';
import { parseMinutes, type CodeResult } from './insights';
import type { ProposedChange } from './validator';

const WD: Record<string, number> = { sun: 0, sunday: 0, mon: 1, monday: 1, tue: 2, tues: 2, tuesday: 2, wed: 3, wednesday: 3, thu: 4, thur: 4, thurs: 4, thursday: 4, fri: 5, friday: 5, sat: 6, saturday: 6 };
const WD_RE = '(?:sun(?:day)?|mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:r(?:s(?:day)?)?)?|fri(?:day)?|sat(?:urday)?)';
const VERBS = 'study|swim|run|read|practice|practise|train|write|code|meditate|work out|workout|work|learn|revise|review|gym|cycle|walk|stretch|journal|prepare|prep';
const NAMES = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const fmt = (m: number) => (m % 60 === 0 ? `${m / 60}h` : m < 60 ? `${m} min` : `${Math.floor(m / 60)}h ${m % 60}min`);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const empty = (summary: string): CodeResult => ({ summary, problems: [], changes: [], assumptions: [], insight: true });
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9. ]+/g, ' ').replace(/\s+/g, ' ').trim();
const dayName = (d: string) => `${NAMES[weekdayOf(d) || 7]} ${Number(d.slice(8))}/${Number(d.slice(5, 7))}`;

/** days from `from` to the Sunday of that week (inclusive) */
const toSunday = (from: string) => { const out: string[] = []; for (let d = from, i = 0; i < 7; i++, d = addDays(d, 1)) { out.push(d); if (weekdayOf(d) === 0) break; } return out; };
const mondayAfter = (today: string) => addDays(today, ((8 - weekdayOf(today)) % 7) || 7);

function pickTopic(text: string): string {
  const m = /\b(?:on|for|about|in)\s+(.+?)\s*(?:$|\b(?:every|each|per|this week|next week|today|tomorrow|daily)\b)/i.exec(text.replace(/\b\d+(?:[.,]\d+)?\s*(?:h|hrs?|hours?|min(?:ute)?s?)\b/gi, ' '));
  return m ? m[1].replace(/\b(the|my|a)\s+/i, '').trim() : '';
}

function resolveCategory(categories: Category[], tasks: Task[], text: string, topic: string): string | undefined {
  const named = namedCategoryIds(categories, text).filter((id) => !/(^|_)MEN$/i.test(id));
  if (named[0]) return named[0];
  const tn = norm(topic);
  if (tn.length >= 3) {
    const hit = tasks.find((t) => !t.completed && norm(t.title).includes(tn)) || tasks.find((t) => !t.completed && tn.includes(norm(t.title)) && norm(t.title).length >= 4);
    if (hit) return hit.categoryId;
    const c = categories.find((c) => norm(String(c.name)).includes(tn) || tn.includes(norm(String(c.name))));
    if (c) return c.id;
  }
  return undefined;
}

function titleFor(text: string, topic: string): string {
  const v = new RegExp(`\\b(${VERBS})\\b`, 'i').exec(text);
  const verb = v ? cap(v[1].toLowerCase()) : '';
  const t = topic.replace(/\s+/g, ' ');
  if (verb && t) return `${verb}: ${t}`;
  return verb || cap(t) || 'Session';
}

const MON: Record<string, number> = { jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12 };
const pad2 = (n: number) => String(n).padStart(2, '0');
const isoOf = (y: number, m: number, d: number) => `${y}-${pad2(m)}-${pad2(d)}`;
/** first Mon-Fri of a month (1 Jan is a holiday, so it is skipped) */
function firstWorkday(y: number, m: number): string {
  for (let d = 1; d <= 7; d++) { const iso = isoOf(y, m, d); const wd = weekdayOf(iso); if (wd >= 1 && wd <= 5 && !(m === 1 && d === 1)) return iso; }
  return isoOf(y, m, 1);
}
function lastWorkday(y: number, m: number): string {
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  for (let d = last; d >= 1; d--) { const iso = isoOf(y, m, d); const wd = weekdayOf(iso); if (wd >= 1 && wd <= 5) return iso; }
  return isoOf(y, m, last);
}
/** Dates the way people say them: "January", "early January", "mid March", "end of February", "next month", "after the holidays" + everything resolveDatePhrase knows. */
export function resolveWhen(phrase: string, today: string): { date: string; how?: string } | null {
  const p = phrase.toLowerCase().replace(/[.,!?]+$/, '').replace(/\s+/g, ' ').trim().replace(/^(in|to|for|until|till|by|on)\s+/, '').replace(/^the\s+/, '');
  const ty = Number(today.slice(0, 4)); const tm = Number(today.slice(5, 7));
  const yearFor = (m: number) => (m < tm || (m === tm && today > lastWorkday(ty, m)) ? ty + 1 : ty);
  let m = /^(?:(early|beginning of|start of|mid|middle of|late|end of|the end of)\s+)?(?:(next)\s+)?([a-z]+)$/.exec(p);
  if (m && MON[m[3]]) {
    const mo = MON[m[3]]; const y = m[2] ? ty + (mo <= tm ? 1 : 0) : yearFor(mo);
    const w = m[1] || '';
    if (/^(late|end)/.test(w)) return { date: lastWorkday(y, mo), how: 'last working day' };
    if (/^mid/.test(w)) { let d = isoOf(y, mo, 15); while (weekdayOf(d) === 0 || weekdayOf(d) === 6) d = addDays(d, 1); return { date: d, how: 'mid-month' }; }
    return { date: firstWorkday(y, mo), how: 'first working day' };
  }
  if (p === 'next month') { const mo = tm === 12 ? 1 : tm + 1; return { date: firstWorkday(tm === 12 ? ty + 1 : ty, mo), how: 'first working day' }; }
  if (/^(after (?:the )?(?:holidays|new year|christmas)|new year|the new year|next year)$/.test(p)) return { date: firstWorkday(tm === 1 ? ty : ty + 1, 1), how: 'first working day of January' };
  const d = resolveDatePhrase(p, today);
  return d ? { date: d } : null;
}

const STOP = new Set(['the', 'a', 'an', 'to', 'of', 'and', 'my', 'task', 'item', 'for']);
function findTask(tasks: Task[], phrase: string): { task?: Task; many: number } {
  const q = norm(phrase);
  if (!q) return { many: 0 };
  const open = tasks.filter((t) => t.itemType !== 'habit');
  const exact = open.filter((t) => norm(t.title) === q);
  let part = exact.length ? exact : open.filter((t) => norm(t.title).includes(q) || (q.length > 5 && q.includes(norm(t.title)) && norm(t.title).length > 3));
  let found = part;
  if (!found.length) {
    const toks = q.split(' ').filter((w) => w.length > 1 && !STOP.has(w));
    if (toks.length) {
      const scored = open.map((t) => { const n = norm(t.title); const hit = toks.filter((w) => n.includes(w)).length; return { t, hit }; }).filter((x) => x.hit >= Math.max(1, Math.ceil(toks.length * 0.75)));
      const best = Math.max(0, ...scored.map((x) => x.hit));
      found = scored.filter((x) => x.hit === best).map((x) => x.t);
    }
  }
  const ranked = [...found].sort((a, b) => Number(!!a.completed) - Number(!!b.completed) || (a.dueDate || '9').localeCompare(b.dueDate || '9'));
  return { task: ranked[0], many: ranked.length };
}

export const PHRASE_RE = new RegExp(
  [
    `\\b(?:every\\s?day|each day|daily|per day|a day|everyday|weekdays?)\\b.*\\b\\d`, // used together with a duration
    `\\b\\d+\\s*(?:x|times|sessions?)\\b`,
    `\\b${WD_RE}\\b.*\\b(?:and|,|&)\\b.*\\b${WD_RE}\\b`,
    `^\\s*(?:please\\s+)?(?:move|push|reschedule|postpone)\\s+.+\\s+(?:to|until|till|for)\\s+`,
    `^\\s*(?:please\\s+)?(?:mark|set|tick|check off)\\s+.+\\s+(?:as\\s+)?(?:done|complete|completed|finished)\\s*$`,
    `^\\s*(?:i\\s+)?(?:finished|completed)\\s+.+$`,
    `^\\s*(?:please\\s+)?block\\s+`,
    `\\bwhat(?:'s| do i have| is| have i got)\\b.*\\b(?:today|tomorrow|this week|next week|on ${WD_RE})\\b`,
  ].join('|'),
  'i'
);

export function planPhrase(prompt: string, tasks: Task[], categories: Category[], today: string): CodeResult | null {
  const text = prompt.trim().replace(/[?!.]+$/, '');
  const low = text.toLowerCase();
  const mins = parseMinutes(low);
  const past = /\b(spent|did|went|worked|studied|swam|ran|yesterday)\b/i.test(low);
  if (past) return null;

  // ---- what do I have ...
  let m = /\bwhat(?:'s| do i have| is| have i got)\b.*?\b(today|tomorrow|this week|next week|on\s+\w+)\b/i.exec(low);
  if (m && /\bwhat\b/.test(low) && !/\b(done|spent|neglect|risk)\b/.test(low)) {
    const key = m[1];
    const days = key === 'this week' ? toSunday(today) : key === 'next week' ? Array.from({ length: 7 }, (_, i) => addDays(mondayAfter(today), i)) : [resolveDatePhrase(key.replace(/^on\s+/, ''), today) || today];
    const list = tasks.filter((t) => !t.completed && t.dueDate && days.includes(t.dueDate) && t.itemType !== 'habit').sort((a, b) => (a.dueDate! + (a.dueTime || '99')).localeCompare(b.dueDate! + (b.dueTime || '99')));
    if (!list.length) return empty(`Nothing planned ${key}.`);
    return empty(`${cap(key)}: ` + list.slice(0, 12).map((t) => `${days.length > 1 ? dayName(t.dueDate!) + ' ' : ''}${t.dueTime ? t.dueTime + ' ' : ''}${t.title}`).join(' · ') + (list.length > 12 ? ` · +${list.length - 12} more` : ''));
  }

  // ---- mark X done
  m = /^\s*(?:please\s+)?(?:mark|set|tick|check off)\s+(.+?)\s+(?:as\s+)?(?:done|complete|completed|finished)\s*$/i.exec(text) || /^\s*(?:i\s+)?(?:finished|completed)\s+(.+)$/i.exec(text);
  if (m) {
    const { task, many } = findTask(tasks.filter((t) => !t.completed), m[1]);
    if (!task) return empty(`I found no open task like "${m[1]}".`);
    return { summary: `Mark "${task.title}" done.${many > 1 ? ` (${many} matches, picked the earliest.)` : ''}`, problems: [], insight: false, assumptions: many > 1 ? [`${many} open tasks match "${m[1]}"`] : [],
      changes: [{ op: 'update', item_id: task.id, fields: { status: 'completed' }, reason: 'You asked to mark it done', source: 'request' }] };
  }

  // ---- move X to <date>   ("Move 'send Aina a follow-up' to January in General", "push SQL to next month", "move X to the 4th of Jan")
  m = /^\s*(?:please\s+)?(?:move|push|reschedule|postpone|shift)\s+(.+?)\s+(?:to|until|till|for|into)\s+(.+?)\s*$/i.exec(text);
  if (m) {
    let what = m[1].replace(/^["'\u2018\u201C]+|["'\u2019\u201D]+$/g, '').trim();
    let when = m[2];
    let scope = '';
    // "... in General" / "... in the Website project" at the end
    const sm = /^(.*?)\s+(?:in|within|under|from|of)\s+(?:the\s+)?([A-Za-z][\w ]*?)(?:\s+project)?$/i.exec(when);
    if (sm && namedCategoryIds(categories, sm[2]).length) { when = sm[1]; scope = sm[2]; }
    else { const sm2 = /^(.*?)\s+(?:in|within|under|from)\s+(?:the\s+)?([A-Za-z][\w ]*?)(?:\s+project)?$/i.exec(what); if (sm2 && namedCategoryIds(categories, sm2[2]).length) { what = sm2[1]; scope = sm2[2]; } }
    let tm: RegExpExecArray | null = null;
    tm = /^(.*?)\s+at\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i.exec(when);
    let timeStr: string | undefined;
    if (tm) { when = tm[1]; let h = Number(tm[2]); if (tm[4]?.toLowerCase() === 'pm' && h < 12) h += 12; if (tm[4]?.toLowerCase() === 'am' && h === 12) h = 0; timeStr = `${pad2(h)}:${tm[3] || '00'}`; }
    const w = resolveWhen(when, today);
    const catIds = scope ? namedCategoryIds(categories, scope) : [];
    const pool = tasks.filter((t) => !t.completed && (!catIds.length || catIds.includes(t.categoryId)));
    const { task, many } = findTask(pool, what);
    if (!w) return empty(`I could not read the date "${when}". Try "tomorrow", "January", "next month", "Friday" or "22 Dec".`);
    if (!task) return empty(`I found no open task like "${what}"${scope ? ` in ${scope}` : ''}.`);
    const fields: ProposedChange['fields'] = { dueDate: w.date, ...(timeStr ? { dueTime: timeStr } : {}) };
    return { summary: `Move "${task.title}" to ${dayName(w.date)}${timeStr ? ' ' + timeStr : ''}${w.how ? ` (${w.how})` : ''}.${many > 1 ? ` (${many} matches, picked the earliest.)` : ''}`, problems: [], insight: false,
      assumptions: [...(many > 1 ? [`${many} open tasks match "${what}"`] : []), ...(w.how ? [`"${when}" has no day, so I used the ${w.how}. Say "to 12 January" for another day.`] : [])],
      changes: [{ op: 'move', item_id: task.id, fields, reason: 'You asked to move it', source: 'request' }] };
  }

  // ---- block <day> <part of day>
  m = /^\s*(?:please\s+)?block\s+(?:off\s+)?(.+)$/i.exec(text);
  if (m) {
    const part = /\b(morning|afternoon|evening|all day)\b/i.exec(m[1])?.[1]?.toLowerCase();
    const dayPhrase = m[1].replace(/\b(morning|afternoon|evening|all day|the|for)\b/gi, '').replace(/\s+/g, ' ').trim();
    const date = resolveDatePhrase(dayPhrase, today);
    if (!date) return empty('Which day? Try "block Friday afternoon".');
    const slot = part === 'morning' ? { t: '08:00', d: 240 } : part === 'afternoon' ? { t: '13:00', d: 240 } : part === 'evening' ? { t: '18:00', d: 180 } : part === 'all day' ? { t: '08:00', d: 600 } : { t: '09:00', d: mins || 120 };
    return { summary: `Block ${dayName(date)} ${part || ''} (${slot.t}, ${fmt(slot.d)}).`.replace('  ', ' '), problems: [], insight: false, assumptions: [],
      changes: [{ op: 'add', item_id: null, fields: { title: 'Blocked', dueDate: date, dueTime: slot.t, duration: slot.d, itemType: 'reminder' }, reason: 'Time you asked to keep free', source: 'request' }] };
  }

  // ---- planning phrases need a duration or a session count
  const sessions = /\b(\d+|one|two|three|four|five|six|seven)\s*(?:x|times|sessions?|blocks?)\b/i.exec(low);
  const NUM: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7 };
  const nSess = sessions ? (NUM[sessions[1]] || Number(sessions[1])) : 0;
  const wdMatches = [...low.matchAll(new RegExp(`\\b(${WD_RE})\\b`, 'g'))].map((x) => WD[x[1]]).filter((x) => x !== undefined);
  const daily = /\b(every\s?day|each day|daily|per day|a day|weekdays?)\b/.test(low);
  if (!mins && !nSess) return null;
  if (!daily && !nSess && wdMatches.length === 0) return null;
  const workish = new RegExp(`\\b(${VERBS}|plan|schedule|session|sessions|i will|i'll|want to|going to)\\b`, 'i').test(low);
  if (!workish) return null;

  const topicText = text.replace(/\bsessions?\s+of\s+/i, 'of ');
  const topic = pickTopic(topicText);
  const title = titleFor(low, topic);
  const categoryId = resolveCategory(categories, tasks, text, topic);
  const dur = mins || undefined;
  const nextWeek = /\bnext week\b/.test(low);
  const weeksM = /\bfor\s+(\d+|two|three|four|five|six)\s+weeks?\b/.exec(low);
  const weeks = weeksM ? Math.min(12, NUM[weeksM[1]] || Number(weeksM[1]) || 1) : 1;
  const pool = nextWeek ? Array.from({ length: 7 }, (_, i) => addDays(mondayAfter(today), i)) : toSunday(today);
  let dates: string[] = [];
  const assumptions: string[] = [];

  if (wdMatches.length && !(daily && wdMatches.length < 2 && !/\bweekdays?\b/.test(low) && !/\band\b|,/.test(low))) {
    const set = new Set(wdMatches);
    const start = nextWeek ? mondayAfter(today) : today;
    for (let i = 0; i < 7 * weeks; i++) { const d = addDays(start, i); if (set.has(weekdayOf(d))) dates.push(d); }
  } else if (/\bweekdays?\b/.test(low)) {
    dates = pool.filter((d) => weekdayOf(d) >= 1 && weekdayOf(d) <= 5);
  } else if (daily) {
    dates = [...pool];
    if (!/\bthis week\b|\bnext week\b/.test(low)) assumptions.push('No period named, so I used the rest of this week.');
  } else if (nSess) {
    const days = pool.filter((d) => d >= today);
    const n = Math.min(nSess, 14);
    for (let i = 0; i < n; i++) dates.push(days[Math.min(days.length - 1, Math.floor(((i + 0.5) * days.length) / n))]);
    if (days.length < nSess) assumptions.push('More sessions than days left, so some days get two.');
  } else if (wdMatches.length) {
    return null;
  }
  if (!dates.length) return empty('No days left in that period. Try "next week".');

  // optional clock time: "at 7pm", "at 18:30"
  let time: string | undefined;
  const tm = /\b(?:at|@)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i.exec(low);
  if (tm) { let h = Number(tm[1]); if (tm[3] === 'pm' && h < 12) h += 12; if (tm[3] === 'am' && h === 12) h = 0; if (h < 24) time = `${String(h).padStart(2, '0')}:${tm[2] || '00'}`; }
  if (!dur) assumptions.push('No length named, so the sessions have no duration.');
  if (!categoryId) assumptions.push('No project recognised, so they go to your default project.');

  const changes: ProposedChange[] = dates.map((d, i) => ({
    op: 'add', item_id: null,
    fields: { title: nSess && dates.length > 1 ? `${title} ${i + 1}/${dates.length}` : title, ...(categoryId ? { categoryId } : {}), itemType: 'reminder', dueDate: d, ...(time ? { dueTime: time } : {}), ...(dur ? { duration: dur } : {}) },
    reason: 'Planned session from your sentence', source: 'request',
  }));
  const total = dur ? ` (${fmt(dur * dates.length)} in total)` : '';
  return { summary: `${dates.length} × ${title}${dur ? ' ' + fmt(dur) : ''}: ${dates.map(dayName).join(', ')}${total}. Apply to create them; "Undo last apply" removes them.`, problems: [], changes, assumptions, insight: false };
}
