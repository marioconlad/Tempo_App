/**
 * "My day starts at 10 today": today's open timed tasks that are planned earlier move to start at 10,
 * in their planned order, keeping their length. Later tasks only move if the shift runs into them
 * (they are pushed, never pulled earlier). Locked tasks and calendar events stay where they are;
 * moved tasks jump over them. Done in code, shown as a normal proposal to review.
 */
import type { Task } from '../types';
import type { AgentPlanOutput, ProposedChange } from './validator';

export const DAY_START_RE =
  /\b(?:my\s+)?day\s+(?:starts?|begins?|starting|beginning)\s+(?:at\s+|from\s+)?(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?|\b(?:i\s+)?(?:start|begin|starting)(?:\s+my\s+day)?\s+(?:today\s+)?at\s+(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?\s*(?:today)?\b/i;

/** Minutes after midnight from the request, or null. "10" → 600, "9:30" → 570, "2pm" → 840. */
export const dayStartFrom = (request: string): number | null => {
  const m = request.match(DAY_START_RE);
  if (!m) return null;
  let h = Number(m[1] ?? m[4]);
  const min = Number(m[2] ?? m[5] ?? 0);
  const ap = (m[3] ?? m[6] ?? '').toLowerCase();
  if (ap === 'pm' && h < 12) h += 12;
  if (ap === 'am' && h === 12) h = 0;
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
};

const toMin = (t: string) => {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + (m || 0);
};
const hhmm = (n: number) => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;

export function planDayStart(
  tasks: Task[],
  today: string,
  startMin: number,
  busy: { start: number; end: number; title: string }[] // minutes after midnight, today
): AgentPlanOutput {
  const timedToday = tasks.filter((t) => !t.completed && t.dueDate === today && t.dueTime && t.itemType !== 'habit');
  const fixed = [
    ...busy,
    ...timedToday.filter((t) => t.locked).map((t) => ({ start: toMin(t.dueTime!), end: toMin(t.dueTime!) + (t.duration || 60), title: t.title })),
  ].sort((a, b) => a.start - b.start);
  const movable = timedToday.filter((t) => !t.locked).sort((a, b) => a.dueTime!.localeCompare(b.dueTime!));

  const changes: ProposedChange[] = [];
  const problems: AgentPlanOutput['problems_found'] = [];
  let cursor = startMin;
  movable.forEach((t) => {
    const dur = t.duration || 60;
    let s = Math.max(cursor, toMin(t.dueTime!));
    // jump over fixed blocks it would overlap
    for (const f of fixed) if (s < f.end && s + dur > f.start) s = f.end;
    cursor = s + dur;
    if (s !== toMin(t.dueTime!)) {
      changes.push({ op: 'update', item_id: t.id, fields: { dueTime: hhmm(s) }, reason: `${t.dueTime} → ${hhmm(s)} (${dur} min)`, source: 'request' });
    }
    if (s + dur > 22 * 60) problems.push({ type: 'overbooked', item_id: t.id, detail: `"${t.title}" now ends at ${hhmm(s + dur)}, after 22:00.` });
  });

  const untimed = tasks.filter((t) => !t.completed && t.dueDate === today && !t.dueTime && t.itemType !== 'habit').length;
  return {
    summary: changes.length
      ? `Your day starts at ${hhmm(startMin)}: ${changes.length} open ${changes.length === 1 ? 'task moves' : 'tasks move'} later, in the same order and length.`
      : `Nothing planned before ${hhmm(startMin)} today is still open, so nothing moves.`,
    schedule_today: [],
    problems_found: problems,
    changes,
    assumptions: [
      'Only today\'s open tasks with a time move. Tasks already later keep their time unless the shift runs into them.',
      ...(fixed.length ? [`Calendar events and locked tasks stay put: ${fixed.map((f) => `${f.title} ${hhmm(f.start)}`).slice(0, 4).join(', ')}.`] : []),
      ...(untimed ? [`${untimed} task${untimed === 1 ? '' : 's'} for today without a time ${untimed === 1 ? 'stays' : 'stay'} as ${untimed === 1 ? 'it is' : 'they are'}.`] : []),
    ],
    risks_and_uncertainties: [],
    questions: [],
  };
}
