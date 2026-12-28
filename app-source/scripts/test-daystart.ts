/** Tests for "my day starts at 10 today" (src/agent/dayStart.ts). Run: npx tsx scripts/test-daystart.ts */
import { dayStartFrom, planDayStart } from '../src/agent/dayStart';
import type { Task } from '../src/types';
let pass = 0, fail = 0;
const ok = (n: string, c: boolean, i?: unknown) => { c ? pass++ : fail++; if (!c) console.log('✗', n, i ?? ''); };
const D = '2026-12-17';
const T = (id: string, time: string | undefined, dur: number, extra: Partial<Task> = {}): Task =>
  ({ id, userId: 'l', categoryId: 'c', title: id, itemType: 'reminder', status: 'todo', priority: 'medium', completed: false, createdAt: '', dueDate: D, dueTime: time, duration: dur, ...extra }) as Task;

ok('my day starts at 10 today', dayStartFrom('my day starts at 10 today') === 600);
ok('day starts at 9:30', dayStartFrom('day starts at 9:30') === 570);
ok('I start at 2pm today', dayStartFrom('I start at 2pm today') === 840);
ok('start my day at 11', dayStartFrom('start my day at 11') === 660);
ok('unrelated', dayStartFrom('move BIDA to today') === null);

const tasks = [
  T('a', '08:00', 60), T('b', '09:30', 90), T('c', '12:00', 60), T('d', '15:00', 60),
  T('done', '08:30', 30, { completed: true }), T('lock', '11:00', 30, { locked: true, title: 'Call' }),
  T('untimed', undefined, 60), T('other', '08:00', 60, { dueDate: '2026-12-18' }),
];
const p = planDayStart(tasks, D, 600, [{ start: 13 * 60 + 30, end: 14 * 60 + 30, title: 'Office hour' }]);
const at = (id: string) => p.changes.find((c) => c.item_id === id)?.fields.dueTime;
console.log(p.changes.map((c) => `${c.item_id}: ${c.reason}`).join('\n'));
ok('first task moves to 10:00', at('a') === '10:00', at('a'));
ok('second jumps the locked call (11:00–11:30)', at('b') === '11:30', at('b'));
ok('12:00 task pushed after b ends (13:00) ... then over the office hour → 14:30', at('c') === '14:30', at('c'));
ok('15:00 task pushed to 15:30', at('d') === '15:30', at('d'));
ok('done, locked, untimed and tomorrow untouched', !['done', 'lock', 'untimed', 'other'].some((id) => at(id)));
const q = planDayStart([T('x', '16:00', 60)], D, 600, []);
ok('later tasks are not pulled earlier', q.changes.length === 0);
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
