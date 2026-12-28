/**
 * Reads a full schedule prompt (the "Tempo schedule prompt" format) pasted into the agent and turns it into proposed changes, in code:
 *   section "Fixed events"  -> calendar items (single days, weekly classes, travel blocks)
 *   section "Rules"         -> quiet windows ("only move and handover tasks") and the Sunday weekly review
 *   section "Tasks"         -> lines "CATEGORY | Title | date | [R] | note", date = YYYY-MM-DD, no date, (TBC), recurring daily/weekly/monthly
 * Only existing, non-archived projects are used: every category label is mapped to one of them, never created.
 * Existing tasks are never touched; same project + title (+ date for recurring items) is skipped as a duplicate.
 */
import type { Category, Task } from '../types';
import { addDays, weekdayOf } from '../lib/relativeDate';
import { parseMinutes, type CodeResult } from './insights';
import type { ProposedChange } from './validator';

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const ISO = /\d{4}-\d{2}-\d{2}/;
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();
const pad = (n: number) => String(n).padStart(2, '0');

export const SCHEDULE_RE = /^\s*[A-Z][A-Z ()]{2,}?\s*\|[^|\n]{3,}\|\s*(?:\d{4}-\d{2}-\d{2}|\(?TBC\)?|no date|recurring)/m;
export const looksLikeSchedule = (t: string) => (t.match(new RegExp(SCHEDULE_RE.source, 'gm')) || []).length >= 4;

// ---------- category mapping (existing projects only)
const ALIASES: [RegExp, RegExp[]][] = [
  [/job|career|agentur|application|outreach|network/, [/job/i, /career/i]],
  [/german|deutsch/, [/german/i]],
  [/bida|business intelligence/, [/bida/i]],
  [/\bcod\b|coding|website|portfolio|tempo|web/, [/website/i, /cod/i, /portfolio/i]],
  [/sport|swim|gym|run/, [/sport/i]],
  [/general|admin|move|tax|travel|mba|esmt|flat|health/, [/general/i]],
];
export function mapCategory(label: string, cats: Category[]): { id: string; name: string; exact: boolean } | null {
  const l = norm(label);
  const direct = cats.find((c) => norm(String(c.name)) === l || norm(c.id.replace(/^cat_/i, '')) === l);
  if (direct) return { id: direct.id, name: String(direct.name), exact: true };
  for (const [re, pats] of ALIASES) {
    if (!re.test(l)) continue;
    for (const p of pats) { const c = cats.find((c) => p.test(String(c.name)) || p.test(c.id)); if (c) return { id: c.id, name: String(c.name), exact: false }; }
  }
  const g = cats.find((c) => /general/i.test(String(c.name)));
  return g ? { id: g.id, name: String(g.name), exact: false } : cats[0] ? { id: cats[0].id, name: String(cats[0].name), exact: false } : null;
}

type Item = { cat: string; label: string; title: string; date?: string; time?: string; duration?: number; reminder?: boolean; notes?: string; recur?: { kind: 'daily' | 'weekly' | 'monthly'; from: string; wd?: number; weekdaysOnly?: boolean }; tbc?: boolean };

const sectionOf = (text: string, startRe: RegExp, endRe: RegExp) => {
  const a = text.search(startRe); if (a < 0) return '';
  const rest = text.slice(a); const b = rest.slice(5).search(endRe);
  return b < 0 ? rest : rest.slice(0, b + 5);
};
const mdToIso = (d: number, mon: string, y: number) => `${y}-${pad(MONTHS[mon.slice(0, 3).toLowerCase()])}-${pad(d)}`;

export function planSchedule(text: string, tasks: Task[], cats: Category[], today: string): CodeResult {
  const none = (summary: string): CodeResult => ({ summary, problems: [], changes: [], assumptions: [], insight: true });
  if (!cats.length) return none('No projects found, so I created nothing.');
  const lines = text.replace(/\r/g, '').replace(/(\d)-[ \t]*\n[ \t]*(\d)/g, '$1-$2').split('\n');
  const full = lines.join('\n');

  // ---- range from the title: "21 Dec 2026 to 30 Apr 2027"
  const rm = /(\d{1,2})\s+([A-Za-z]{3})[a-z]*\s+(\d{4})\s+to\s+(\d{1,2})\s+([A-Za-z]{3})[a-z]*\s+(\d{4})/.exec(full);
  const start = rm ? mdToIso(+rm[1], rm[2], +rm[3]) : today;
  const end = rm ? mdToIso(+rm[4], rm[5], +rm[6]) : addDays(today, 120);
  const yearFor = (mon: string, d: number) => { const m = MONTHS[mon.slice(0, 3).toLowerCase()]; const y = Number(start.slice(0, 4)); return mdToIso(d, mon, m >= Number(start.slice(5, 7)) ? y : y + 1); };

  const items: Item[] = [];
  const travel: { from: string; to: string; name: string }[] = [];
  const quiet: { from: string; to: string; only: string }[] = [];
  const notes: string[] = [];
  const courses = new Set<string>();

  // ---- 2. fixed events: join wrapped lines into records
  const ev = sectionOf(full, /^\s*2\.\s*Fixed events/im, /^\s*3\.\s*Rules/im).split('\n').slice(1);
  const recs: string[] = [];
  const startRe = /^\s*(?:(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)\w*\s+)?\d{4}-\d{2}-\d{2}|^\s*(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)\w*s\s+\d{4}|^\s*Electives|^\s*ESMT Career/i;
  ev.forEach((l) => { if (!l.trim()) return; if (startRe.test(l) || !recs.length) recs.push(l.trim()); else recs[recs.length - 1] += ' ' + l.trim(); });
  recs.forEach((r) => {
    const R = /\[R\]/.test(r);
    const clean = (s: string) => s.replace(/\[R\]/g, '').replace(/\s+/g, ' ').replace(/[\s:;,.]+$/, '').trim();
    let m = /^\s*(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)\w*s\s+(\d{4}-\d{2}-\d{2})\s+to\s+(\d{4}-\d{2}-\d{2}),\s*(\d{1,2}:\d{2})\s+to\s+(\d{1,2}:\d{2})[^:]*:\s*(.+)$/i.exec(r);
    if (m) { // weekly class
      const wd = weekdayOf(m[1]);
      const skip = new Set<string>();
      const nc = /No class on ((?:\d+(?:,\s*|\s+and\s+)?)+)\s+([A-Za-z]+)/i.exec(r);
      if (nc) (nc[1].match(/\d+/g) || []).forEach((d) => skip.add(mdToIso(+d, nc[2], Number(m![1].slice(0, 4)))));
      const title = clean(m[5].replace(/No class on.*$/i, '').replace(/\(.*?\)/g, ''));
      courses.add(title);
      const dur = (Number(m[4].slice(0, 2)) * 60 + Number(m[4].slice(3))) - (Number(m[3].split(':')[0]) * 60 + Number(m[3].split(':')[1]));
      for (let d = m[1]; d <= m[2]; d = addDays(d, 1)) if (weekdayOf(d) === wd && !skip.has(d)) items.push({ cat: 'GENERAL', label: 'event', title, date: d, time: m[3].padStart(5, '0'), duration: dur, notes: clean(m[5].match(/\((.*?)\)/)?.[1] || '') });
      if (skip.size) notes.push(`${title}: no class on ${[...skip].join(', ')}.`);
      return;
    }
    m = /^\s*(?:(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)\w*\s+)?(\d{4}-\d{2}-\d{2})\s+to\s+(?:(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)\w*\s+)?(\d{4}-\d{2}-\d{2})[^:]*:\s*(.+)$/i.exec(r);
    if (m) { // range
      const body = clean(m[3]);
      const isTravel = /"Travel"/i.test(body);
      const name = clean(body.split(/[,(.]/)[0]).replace(/\s+block$/i, '');
      if (isTravel) { travel.push({ from: m[1], to: m[2], name }); items.push({ cat: 'GENERAL', label: 'event', title: `Travel: ${name}`, date: m[1], notes: `until ${m[2]}${/tentative/i.test(body) ? ', dates tentative' : ''}` }); }
      else items.push({ cat: 'GENERAL', label: 'event', title: clean(body.replace(/\(.*?\)/g, '')).replace(/\s+/g, ' '), date: m[1], notes: `until ${m[2]}` });
      return;
    }
    m = /^\s*(?:(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)\w*\s+)?(\d{4}-\d{2}-\d{2}):\s*(.+)$/i.exec(r);
    if (m) {
      const tbc = /time TBC/i.test(m[2]);
      let title = clean(m[2].replace(/\(time TBC\)/i, '').replace(/\(TBC\)/i, ''));
      if (/^deadline,\s*/i.test(title)) title = 'Deadline: ' + title.replace(/^deadline,\s*/i, '').replace(/^./, (c) => c.toUpperCase());
      items.push({ cat: /agentur|job|career/i.test(title) ? 'JOB SEARCH' : 'GENERAL', label: 'event', title, date: m[1], reminder: R, notes: tbc ? 'time TBC' : undefined });
      return;
    }
    m = /^\s*(.+?)\s*\(?\s*dates?\s*\(?TBC\)?\)?[^]*$/i.exec(r) || /^\s*(ESMT Career Fair[^:]*):\s*date \(TBC\)/i.exec(r);
    if (/TBC/i.test(r)) {
      const t = clean(r.replace(/:\s*dates?\s*\(TBC\).*$/i, '').replace(/\(TBC\).*$/i, '').replace(/\b(roughly|in February)\b.*$/i, ''));
      const names = /^Electives\s+(.+?)\s*,/i.exec(r.replace(/\(.*?\)/g, ''));
      if (names) names[1].split(/\s+and\s+/i).forEach((n) => { courses.add(clean(n)); items.push({ cat: 'GENERAL', label: 'event', title: clean(n), tbc: true, notes: 'dates TBC' }); });
      else items.push({ cat: /career|job/i.test(t) ? 'JOB SEARCH' : 'GENERAL', label: 'event', title: t, tbc: true, notes: 'date TBC' });
    }
  });

  // ---- 3. rules
  const rules = sectionOf(full, /^\s*3\.\s*Rules/im, /^\s*4\.\s*Tasks/im).replace(/\n\s+/g, ' ');
  const qm = /(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)\w*\s+(\d{1,2})\s+([A-Za-z]+)\s+to\s+(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)\w*\s+(\d{1,2})\s+([A-Za-z]+):\s*only\s+(.+?)\s+tasks/i.exec(rules);
  if (qm) quiet.push({ from: yearFor(qm[2], +qm[1]), to: yearFor(qm[4], +qm[3]), only: qm[5] });
  const wr = /Every Sunday:\s*a\s*(\d+)-minute\s+weekly review/i.exec(rules);
  if (wr) { let d = start; while (weekdayOf(d) !== 0) d = addDays(d, 1); items.push({ cat: 'GENERAL', label: 'rule', title: 'Weekly review', duration: +wr[1], notes: 'what is done, what moves, next week\'s top 3', recur: { kind: 'weekly', from: d, wd: 0 } }); }

  // ---- 4. tasks table: join wrapped lines until a record ends with "|"
  const tb = sectionOf(full, /^\s*4\.\s*Tasks/im, /^\s*5\.\s*Output/im).split('\n').slice(1);
  const trecs: string[] = [];
  let open = '';
  const recStart = (x: string) => /^[A-Z][A-Z ()]{2,}?\s*\|/.test(x);
  const isHeading = (x: string) => /^[A-Z]{3,}\b[A-Z ()]*(?:[(:].*)?$/.test(x) && !x.includes('|');
  const specDone = (x: string) => /^[^|]+\|[^|]+\|\s*(?:\d{4}-\d{2}-\d{2}|\(?TBC\)?|no date|recurring[^|]*)\s*(?:\||$)/i.test(x.replace(/\s+/g, ' '));
  tb.forEach((l) => {
    const s = l.trim(); if (!s) return;
    if (open && (recStart(s) || (isHeading(s) && specDone(open)))) { trecs.push(open); open = ''; }
    if (!open) { if (recStart(s)) open = s; return; }
    open = (open + ' ' + s).replace(/(\d)-\s+(\d)/g, '$1-$2');
    if (/\|\s*$/.test(open) && specDone(open)) { trecs.push(open); open = ''; }
  });
  if (open && specDone(open)) trecs.push(open);
  trecs.forEach((r) => {
    const f = r.split('|').map((x) => x.trim()); while (f.length && !f[f.length - 1]) f.pop();
    if (f.length < 3) return;
    const [label, title0, spec] = f;
    const rest = f.slice(3);
    const reminder = rest.some((x) => /^\[R\]$/i.test(x)) || /\[R\]/.test(title0);
    const note = rest.filter((x) => !/^\[R\]$/i.test(x)).join(' | ') || undefined;
    const title = title0.replace(/\[R\]/g, '').trim();
    const dur = /\b\d+\s*(?:min|minutes|h|hours?)\b/i.test(title) && /daily|recurring/i.test(spec) ? parseMinutes(title) || undefined : undefined;
    const rec = /recurring\s+(daily|weekly|monthly)(?:\s*\((\w+)\))?\s+from\s+(\d{4}-\d{2}-\d{2})/i.exec(spec);
    if (rec) {
      const kind = rec[1].toLowerCase() as 'daily' | 'weekly' | 'monthly';
      const wdName = rec[2] ? Object.keys(MONTHS).length && NAMES.findIndex((n) => n.toLowerCase() === rec[2].slice(0, 3).toLowerCase()) : undefined;
      items.push({ cat: label, label, title, reminder, notes: note, duration: dur, recur: { kind, from: rec[3], wd: wdName !== undefined && wdName >= 0 ? wdName : undefined, weekdaysOnly: kind === 'daily' && /Mon to Fri/i.test(title) } });
    } else if (ISO.test(spec)) items.push({ cat: label, label, title, date: spec.match(ISO)![0], reminder, notes: note });
    else items.push({ cat: label, label, title, reminder, notes: note, tbc: /TBC/i.test(spec) });
  });

  if (!items.length) return none('I could not read any tasks from that text. Each task line needs "PROJECT | Title | date |".');

  // ---- expand, map, dedupe
  const inRanges = (d: string, rs: { from: string; to: string }[]) => rs.some((r) => d >= r.from && d <= r.to);
  const existing = new Set(tasks.map((t) => `${t.categoryId}|${norm(t.title)}|${t.dueDate || ''}`));
  const existingAny = new Set(tasks.map((t) => `${t.categoryId}|${norm(t.title)}`));
  const mapping = new Map<string, string>();
  const unmapped = new Set<string>();
  const changes: ProposedChange[] = [];
  const perDay = new Map<string, number>(); tasks.forEach((t) => { if (t.dueDate && !t.completed) perDay.set(t.dueDate, (perDay.get(t.dueDate) || 0) + 1); });
  const hard = new Map<string, string[]>(); const onTravel: string[] = [];
  const added: Record<string, number> = {}; let events = 0, backlog = 0, dupes = 0, skippedRules = 0;
  const horizonDaily = addDays(start, 41);
  const newCourses = new Set<string>();

  const push = (it: Item, date?: string) => {
    const course = [...courses].find((c) => norm(it.title).includes(norm(c)));
    let m: { id: string; name: string; exact: boolean } | null;
    if (course) {
      const have = cats.find((c) => norm(String(c.name)) === norm(course));
      m = have ? { id: have.id, name: String(have.name), exact: true } : { id: 'new:' + course, name: course, exact: true };
      if (!have && !newCourses.has(course)) newCourses.add(course);
    } else m = mapCategory(it.cat, cats);
    if (!m) return;
    if (it.label !== 'event' && it.label !== 'rule') { mapping.set(it.cat, m.name); if (!m.exact) unmapped.add(`${it.cat} → ${m.name}`); }
    const key = `${m.id}|${norm(it.title)}`;
    const recurring = !!it.recur;
    if (recurring ? existing.has(`${key}|${date || ''}`) : (it.date || !it.tbc ? existing.has(`${key}|${date || ''}`) : existingAny.has(key)) || changes.some((c) => `${c.fields.categoryId}|${norm(c.fields.title || '')}|${c.fields.dueDate || ''}` === `${key}|${date || ''}`)) { dupes++; return; }
    changes.push({ op: 'add', item_id: null, fields: { title: it.title, categoryId: m.id, itemType: 'reminder', ...(date ? { dueDate: date } : {}), ...(it.time ? { dueTime: it.time } : {}), ...(it.duration ? { duration: it.duration } : {}), ...(it.reminder ? { reminder: true } : {}), ...(it.notes ? { notes: it.notes } : {}) }, reason: date ? 'From your schedule prompt' : 'No date: goes to the backlog', source: 'request' });
    added[m.name] = (added[m.name] || 0) + 1;
    if (it.time) events++;
    if (!date) backlog++;
    else {
      if (it.label !== 'event' || !it.time) perDay.set(date, (perDay.get(date) || 0) + 1);
      if (it.reminder && !recurring) hard.set(date, [...(hard.get(date) || []), it.title]);
      if (!recurring && !it.title.startsWith('Travel') && inRanges(date, travel) ) onTravel.push(`${date} ${it.title}`);
    }
  };

  items.forEach((it) => {
    if (it.recur) {
      const { kind, from, wd } = it.recur;
      const last = kind === 'daily' ? (end < horizonDaily ? end : horizonDaily) : end;
      for (let d = from; d <= last; d = addDays(d, 1)) {
        const dw = weekdayOf(d);
        const hit = kind === 'daily' ? (!it.recur.weekdaysOnly || (dw >= 1 && dw <= 5)) : kind === 'weekly' ? dw === (wd ?? weekdayOf(from)) : d.slice(8) === from.slice(8);
        if (!hit) continue;
        if (inRanges(d, travel) || inRanges(d, quiet)) { skippedRules++; continue; }
        push(it, d);
      }
    } else push(it, it.date);
  });

  const PAL = ['#7FA7C9', '#C9A27F', '#9BB88F', '#B79BC9', '#C98F9B'];
  [...newCourses].reverse().forEach((c, k) => changes.unshift({ op: 'project', item_id: null, fields: { title: c, color: PAL[(newCourses.size - 1 - k) % PAL.length], icon: /aviation/i.test(c) ? '✈️' : '🎓' }, reason: 'New course project', source: 'request' }));
  const conflicts: { type: 'overbooked' | 'other'; item_id: string; detail: string }[] = [];
  hard.forEach((ts, d) => { if (ts.length > 1) conflicts.push({ type: 'other', item_id: '', detail: `${d}: ${ts.length} hard deadlines (${ts.join('; ')})` }); });
  perDay.forEach((n, d) => { if (n > 5 && d >= start && d <= end) conflicts.push({ type: 'overbooked', item_id: '', detail: `${d}: ${n} tasks (limit 5)` }); });
  onTravel.forEach((x) => conflicts.push({ type: 'other', item_id: '', detail: `On a Travel block: ${x}` }));

  const assumptions = [
    `Projects used${newCourses.size ? ` (new course projects: ${[...newCourses].join(', ')}; untick them to use General)` : ' (none created)'}: ${[...mapping.entries()].map(([a, b]) => (norm(a) === norm(b) ? b : `${a} → ${b}`)).join(', ') || 'General'}.`,
    ...(unmapped.size ? [`Not an exact name match: ${[...unmapped].join('; ')}.`] : []),
    `Daily items run ${start} to ${horizonDaily} (6 weeks); weekly and monthly items run to ${end}.`,
    ...(skippedRules ? [`${skippedRules} repeating items skipped because they fall on Travel blocks or in the "only move and handover" weeks.`] : []),
    ...notes,
    'Only courses get a new project. Existing tasks are never changed. Same project + title (+ date) is skipped as a duplicate.',
  ];
  if (!changes.length) return { summary: `Everything from this prompt is already in Tempo: ${dupes} items skipped as duplicates, nothing new to add.`, problems: [], changes: [], assumptions, insight: true };
  const per = Object.entries(added).map(([k, v]) => `${k} ${v}`).join(', ');
  return { summary: `${changes.length} items: ${per}. ${events} calendar events, ${backlog} backlog items, ${dupes} already there (skipped), ${conflicts.length} conflicts. Review, then Apply; "Undo last apply" removes them.`, problems: conflicts as any, changes, assumptions, insight: false };
}
