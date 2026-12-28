/**
 * Evaluation of the deterministic agent paths on synthetic data (no API key, no model call).
 * Run: npx tsx scripts/eval-code-paths.ts
 * Each run builds a random but plausible task list, runs a path, and counts rule violations.
 */
import { pickSpareTime, deadlineFirst, examPlan, checkIn, riskCheck, parseMinutes } from '../src/agent/insights';
import { findDuplicates, numberingOf, compareNumbering, addDaysIso } from '../src/agent/backlog';

let seed = 42;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];
const TODAY = '2026-11-03';
const cats: any[] = [
  { id: 'ent', name: 'Entrepreneurship' },
  { id: 'eps', name: 'Entrepreneurial Strategy' },
  { id: 'bida', name: 'BIDA' },
  { id: 'sport', name: 'Sport' },
  { id: 'men', name: 'MEN' },
];
let nid = 0;
function dataset(): any[] {
  const out: any[] = [];
  ['ent', 'eps', 'bida', 'sport'].forEach((c) => {
    const n = 8 + Math.floor(rnd() * 25);
    for (let i = 1; i <= n; i++) {
      const wk = 6 + Math.floor(i / 8);
      const r = rnd();
      out.push({
        id: 't' + nid++,
        categoryId: c,
        title: c === 'bida' ? `Task ${i}` : `${wk}.${(i % 9) + 1} ${pick(['Introduction', 'Market', 'Case', 'Review', 'Tools'])}`,
        itemType: 'reminder',
        dueDate: r < 0.35 ? undefined : addDaysIso(TODAY, Math.floor(rnd() * 30) - 8),
        completed: rnd() < 0.15,
        createdAt: '2026-10-01',
      });
    }
  });
  const c = pick(['ent', 'eps', 'bida']);
  out.push({ id: 't' + nid++, categoryId: c, title: 'Deadline: Memo', itemType: 'reminder', dueDate: addDaysIso(TODAY, 5 + Math.floor(rnd() * 8)), createdAt: '2026-10-01' });
  out.push({ id: 't' + nid++, categoryId: 'men', title: 'Mood check', itemType: 'reminder', createdAt: '2026-10-01' });
  return out;
}
const byId = (tasks: any[]) => new Map(tasks.map((t) => [t.id, t]));

const rows: { name: string; runs: number; bad: number; note: string }[] = [];
const RUNS = 200;

// 1. Spare-time pick
{
  let bad = 0;
  for (let r = 0; r < RUNS; r++) {
    const tasks = dataset();
    const lim = 1 + Math.floor(rnd() * 6);
    const res = pickSpareTime(`I have a spare hour, pick max ${lim} tasks from ${pick(['EPS', 'ENT', 'EPS and ENT', 'BIDA'])}`, tasks, cats, TODAY);
    const m = byId(tasks);
    const ids = res.changes.map((c) => c.item_id!);
    const v =
      ids.length > lim ||
      ids.some((id) => m.get(id).completed || ['sport', 'men'].includes(m.get(id).categoryId)) ||
      res.changes.some((c) => c.fields.dueDate !== TODAY || (c.fields as any).dueTime) ||
      new Set(ids).size !== ids.length;
    if (v) bad++;
  }
  rows.push({ name: 'Spare-time pick', runs: RUNS, bad, note: 'max N, no done/sport/Mind, date = today, no times, no duplicates' });
}

// 2. Deadline-first
{
  let bad = 0;
  for (let r = 0; r < RUNS; r++) {
    const tasks = dataset();
    const res = deadlineFirst('Plan my week working backwards from deadlines', tasks, cats, TODAY);
    const m = byId(tasks);
    const dl = tasks.filter((t) => /^Deadline/.test(t.title))[0];
    const v = res.changes.some((c) => {
      const t = m.get(c.item_id!);
      return /^Deadline/.test(t.title) || t.completed || c.fields.dueDate! < TODAY || c.fields.dueDate! >= dl.dueDate || (t.dueDate && t.dueDate >= TODAY);
    });
    // numbering order inside a category must not go backwards
    const per = new Map<string, { n: number[]; d: string }[]>();
    res.changes.forEach((c) => {
      const t = m.get(c.item_id!);
      const n = numberingOf(t.title);
      if (n) per.set(t.categoryId, [...(per.get(t.categoryId) || []), { n, d: c.fields.dueDate! }]);
    });
    let order = false;
    per.forEach((list) => {
      for (let i = 1; i < list.length; i++) if (compareNumbering(list[i].n, list[i - 1].n) > 0 && list[i].d < list[i - 1].d) order = true;
    });
    if (v || order) bad++;
  }
  rows.push({ name: 'Deadline-first', runs: RUNS, bad, note: 'before the deadline, never past/done/deadline items, numbering order kept' });
}

// 3. Exam plan
{
  let bad = 0;
  for (let r = 0; r < RUNS; r++) {
    const tasks = dataset();
    const exam = addDaysIso(TODAY, 5 + Math.floor(rnd() * 40));
    const res = examPlan(`I have an exam for BIDA on ${exam}, plan it`, tasks, cats, TODAY);
    const m = byId(tasks);
    if (res.changes.some((c) => m.get(c.item_id!).categoryId !== 'bida' || c.fields.dueDate! < TODAY || c.fields.dueDate! >= exam)) bad++;
  }
  rows.push({ name: 'Exam plan', runs: RUNS, bad, note: 'only that project, between today and the day before the exam' });
}

// 4. Time check-in parsing
{
  const cases: [string, number][] = [
    ['I spent 8h on 6.3 for EPS', 480], ['I spent 8 hours on EPS', 480], ['worked 45 min on BIDA', 45], ['I studied 1h30 for ENT', 90],
    ['I spent 1.5 hours on EPS', 90], ['logged 2h on BIDA', 120], ['I spent an hour on EPS', 60], ['I spent half an hour on BIDA', 30],
    ['I put in 3 hrs on ENT', 180], ['I spent 2 hours and 15 minutes on EPS', 135], ['clocked 90 minutes on BIDA', 90], ['I spent 0,5h on EPS', 30],
    ['I spent 10m on BIDA', 10], ['I studied for 4h yesterday for EPS', 240], ['I spent a couple of hours on ENT', 120],
  ];
  let bad = 0;
  cases.forEach(([q, want]) => parseMinutes(q) !== want && bad++);
  // routing: task match by number and by category
  const tasks = [{ id: 'a', categoryId: 'eps', title: '6.3 Customer Segments', itemType: 'reminder', createdAt: '' }, { id: 'b', categoryId: 'ent', title: '6.3 Pricing', itemType: 'reminder', createdAt: '' }];
  const r1 = checkIn('I spent 8h on 6.3 for EPS', tasks as any, cats, TODAY);
  const r2 = checkIn('I spent 8h on 6.3', tasks as any, cats, TODAY);
  const r3 = checkIn('I spent 30h on EPS', tasks as any, cats, TODAY);
  if (r1.changes[0]?.item_id !== 'a') bad++;
  if (r2.changes.length !== 0) bad++; // ambiguous across two projects must not guess
  if (r3.changes.length !== 0) bad++; // over 16h in one entry is rejected
  rows.push({ name: 'Time check-in', runs: cases.length + 3, bad, note: 'duration parsing, item match, ambiguity and 16h guard' });
}

// 5. Duplicate finder
{
  let bad = 0;
  for (let r = 0; r < RUNS; r++) {
    const tasks = dataset().filter((t) => t.categoryId !== 'sport');
    const seeded = new Set<string>();
    const originals = tasks.filter((t) => numberingOf(t.title)).slice(0, 5);
    const copies = originals.map((t) => ({ ...t, id: 'dup' + nid++, createdAt: '2026-10-02' }));
    const all = [...tasks, ...copies];
    const groups = findDuplicates(all, cats, 'check duplicates');
    const removed = new Set(groups.flatMap((g) => g.remove.map((x) => x.id)));
    copies.forEach((c) => !removed.has(c.id) && seeded.add(c.id)); // missed
    // a flagged item that is not a copy of anything is a false positive
    const falsePos = [...removed].filter((id) => !id.startsWith('dup') && !originals.some((o) => o.id === id) && !tasks.some((t) => t.id === id && tasks.filter((u) => u.categoryId === t.categoryId && u.title === t.title).length > 1));
    if (seeded.size || falsePos.length) bad++;
  }
  rows.push({ name: 'Duplicate finder', runs: RUNS, bad, note: 'all seeded copies found, no unrelated item flagged' });
}

// 6. Risk check sanity: more open work never lowers the risk
{
  let bad = 0;
  for (let r = 0; r < RUNS; r++) {
    const tasks = dataset();
    const a = riskCheck('will I make my deadlines', tasks, cats, TODAY);
    const dl = tasks.find((t) => /^Deadline/.test(t.title))!;
    const more = [...tasks, ...Array.from({ length: 10 }, () => ({ id: 'x' + nid++, categoryId: dl.categoryId, title: 'Extra', itemType: 'reminder', createdAt: '' }))];
    const b = riskCheck('will I make my deadlines', more, cats, TODAY);
    const lvl = (res: typeof a) => res.problems.find((p) => p.item_id === dl.id)?.type;
    const rank = (x?: string) => (x === 'high risk' ? 2 : x === 'medium risk' ? 1 : 0);
    if (rank(lvl(b)) < rank(lvl(a))) bad++;
  }
  rows.push({ name: 'Risk check', runs: RUNS, bad, note: 'adding open work never lowers a deadline\'s risk level' });
}

console.log('\nPath'.padEnd(20) + 'Runs'.padStart(6) + 'Violations'.padStart(12) + '  Rules checked');
rows.forEach((r) => console.log(r.name.padEnd(19) + String(r.runs).padStart(6) + String(r.bad).padStart(12) + '  ' + r.note));
const total = rows.reduce((n, r) => n + r.runs, 0);
const bad = rows.reduce((n, r) => n + r.bad, 0);
console.log(`\nTotal: ${total} runs, ${bad} with a violation (${((bad / total) * 100).toFixed(1)}%)`);
process.exit(bad ? 1 : 0);
