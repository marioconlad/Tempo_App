/**
 * Tests for the daily mix planner (src/agent/spreadPlan.ts). Run: npx tsx scripts/test-spread.ts
 */
import { planSpread, windowDaysFrom, SPREAD_RE } from '../src/agent/spreadPlan';
import type { Task, Category } from '../src/types';

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, info?: unknown) => {
  cond ? pass++ : fail++;
  if (!cond) console.log('✗', name, info ?? '');
};
const T = (id: string, categoryId: string, title: string, extra: Partial<Task> = {}): Task =>
  ({ id, userId: 'local', categoryId, title, itemType: 'reminder', status: 'todo', priority: 'medium', completed: false, createdAt: '', ...extra }) as Task;
const cats = [
  { id: 'cat_BIDA', name: 'BIDA' }, { id: 'cat_JOB', name: 'Job Seek' }, { id: 'cat_WEB', name: 'Website' },
  { id: 'cat_ENT', name: 'ENT' }, { id: 'cat_SPORT', name: 'SPORT' },
] as Category[];
const bidaMin: Record<number, number> = { 9: 90, 10: 120, 11: 120, 12: 360, 13: 390 };
const tasks: Task[] = [
  ...Object.entries(bidaMin).map(([n, m], i) => T('b' + n, 'cat_BIDA', `${n}. Module ${n}`, { duration: m, dueDate: '2026-12-17', dueTime: '09:30', dependencies: i ? ['b' + (Number(n) - 1)] : [] })),
  T('j1', 'cat_JOB', 'Ask employer for Arbeitszeugnis', { duration: 20, dueDate: '2026-12-17' }),
  T('j2', 'cat_JOB', 'Write motivation statement', { duration: 90 }),
  T('j3', 'cat_JOB', 'Agentur fur Arbeit meeting', { duration: 60, dueDate: '2026-12-23', dueTime: '10:00', locked: true }),
  T('w1', 'cat_WEB', 'Website: install Quarto', { duration: 60 }),
  T('w2', 'cat_WEB', 'Website: publish skeleton', { duration: 45, dependencies: ['w1'] }),
  T('e1', 'cat_ENT', '6.1 Introduction'),
  T('e2', 'cat_ENT', '6.2 Knowing the market'),
  T('s1', 'cat_SPORT', 'Swim', { duration: 60 }),
  T('d1', 'cat_WEB', 'Deadline: portfolio online', { priority: 'high', dueDate: '2026-12-18', duration: 600 }),
];
const { plan, placed } = planSpread({ tasks, categories: cats, today: '2026-12-17', days: 7, dailyMinutes: 120, skipCategoryIds: ['cat_SPORT'] });
const byDay = new Map<string, typeof placed>();
placed.forEach((p) => byDay.set(p.date, [...(byDay.get(p.date) || []), p]));
console.log('\nPlan (2 h a day):');
[...byDay.keys()].sort().forEach((d) => console.log(' ', d, byDay.get(d)!.map((p) => `${p.task.title}${p.n > 1 ? ` ${p.k}/${p.n}` : ''} (${p.minutes}m)`).join(' | ')));
console.log(' ', plan.summary);

byDay.forEach((ps, d) => {
  const cats = ps.map((p) => p.task.categoryId);
  ok(`one item per project on ${d}`, new Set(cats).size === cats.length, cats);
  const mins = ps.reduce((n, p) => n + p.minutes, 0);
  ok(`within 2 h on ${d} (or one big piece)`, mins <= 120 || ps.length === 1, mins);
});
ok('sport never planned', !placed.some((p) => p.task.categoryId === 'cat_SPORT'));
ok('locked meeting not moved', !plan.changes.some((c) => c.item_id === 'j3'));
ok('several projects on day 1', (byDay.get('2026-12-17') || []).length >= 3, byDay.get('2026-12-17')?.length);
const parts12 = placed.filter((p) => p.task.id === 'b12');
ok('6 h module split into 1 h parts', placed.every((p) => p.task.id !== 'b12' || p.n === 6), parts12.map((p) => p.n));
ok('module parts on different days', new Set(parts12.map((p) => p.date)).size === parts12.length);
const dayOf = (id: string, last = true) => {
  const xs = placed.filter((p) => p.task.id === id).map((p) => p.date).sort();
  return last ? xs[xs.length - 1] : xs[0];
};
ok('BIDA modules in order (10 after 9)', !dayOf('b10', false) || dayOf('b9')! < dayOf('b10', false)!);
ok('website step 2 after step 1', !dayOf('w2', false) || dayOf('w1')! < dayOf('w2', false)!);
ok('deadline at risk is reported', plan.problems_found.some((p) => p.item_id === 'd1'));
ok('split adds new part items', plan.changes.some((c) => c.op === 'add' && /· pt\.2\/\d$/.test(c.fields.title || '')));
ok('part 1 renames the original', plan.changes.some((c) => c.item_id === 'b12' && /· pt\.1\/6$/.test(c.fields.title || '')) || !placed.some((p) => p.task.id === 'b12'));
ok('times are cleared (date-only plan)', plan.changes.filter((c) => c.op === 'update' && c.fields.dueDate).every((c) => c.fields.dueTime === ''));
ok('request words', SPREAD_RE.test('distribute the tasks from upcoming projects regularly') && windowDaysFrom('next 5 days') === 5 && windowDaysFrom('over the next week') === 7);

// already-split parts are not split again
const again = planSpread({ tasks: [T('x', 'cat_BIDA', '12. Module · 2/6', { duration: 60 })], categories: cats, today: '2026-12-17', days: 3, dailyMinutes: 120 });
ok('parts are not split again', again.placed.length === 1 && again.placed[0].n === 1);

// ---------------------------------------------------------------- "reorganize BIDA in ascending order, max 2h per task"
import { partMinutesFrom, SPLIT_RE } from '../src/agent/spreadPlan';
const req = 'reorganize BIDA tasks in ascending order: look at duration, if tasks are particularly lengthy, break them into multiple days (pt.1 / pt.2 /pt.3) max 2h per task';
ok('split words found', SPLIT_RE.test(req));
ok('max 2h read as 120 min', partMinutesFrom(req) === 120, partMinutesFrom(req));
const bida: Task[] = [
  T('m13', 'cat_BIDA', '13. Regression Analysis', { duration: 390, dueDate: '2026-12-18' }),
  T('m9', 'cat_BIDA', '9. SQL Fundamentals', { duration: 90, dueDate: '2026-12-28' }),
  T('m12', 'cat_BIDA', '12. Data Analysis With Python', { duration: 360 }),
  T('m10', 'cat_BIDA', '10. SQL Case Study', { duration: 120, dueDate: '2027-01-20' }),
  T('m11', 'cat_BIDA', '11. Getting Started with Python', { duration: 120 }),
  T('ex', 'cat_BIDA', 'BIDA final exam', { duration: 180, dueDate: '2026-12-29', priority: 'high' }),
  T('o1', 'cat_WEB', 'Website: other project', { duration: 60 }),
];
const r = planSpread({ tasks: bida, categories: cats, today: '2026-12-17', days: 7, dailyMinutes: 120, onlyCategoryIds: ['cat_BIDA'], partMinutes: 120, numberOrder: 'asc', allDates: true });
const seq = r.placed.map((p) => `${p.date} ${p.task.title.split('.')[0]}${p.n > 1 ? ` pt.${p.k}/${p.n}` : ''} ${p.minutes}m`);
console.log('\nReorganize BIDA, max 2h, ascending:\n ', seq.join('\n  '));
ok('ascending by module number', r.placed.map((p) => moduleNoT(p.task.title)).every((n, i, a) => i === 0 || a[i - 1] <= n));
ok('no piece over 2 h', r.placed.every((p) => p.minutes <= 120));
ok('one piece per day', new Set(r.placed.map((p) => p.date)).size === r.placed.length);
ok('6.5 h module in 4 parts', r.placed.filter((p) => p.task.id === 'm13').length === 4);
ok('items dated far away are included', r.placed.some((p) => p.task.id === 'm10'));
ok('other projects untouched', !r.placed.some((p) => p.task.categoryId !== 'cat_BIDA'));
ok('exam keeps its date', !r.plan.changes.some((c) => c.item_id === 'ex'));
ok('no exam warning when the work ends before it (26 Dec < 29 Dec)', !r.plan.problems_found.some((p) => p.item_id === 'ex'));
const late = planSpread({ tasks: bida, categories: cats, today: '2026-12-22', days: 7, dailyMinutes: 120, onlyCategoryIds: ['cat_BIDA'], partMinutes: 120, numberOrder: 'asc', allDates: true });
ok('exam warning when the work runs past it', late.plan.problems_found.some((p) => p.item_id === 'ex'));
ok('parts named pt.k/n', r.plan.changes.some((c) => /· pt\.2\/4$/.test(c.fields.title || '')));
function moduleNoT(t: string) { return Number((t.match(/^\s*(\d+)/) || [])[1] ?? 9999); }

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
