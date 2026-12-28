/**
 * Tests for natural-language capture: date resolver, rules parser, validation and the AI → rules fallback.
 * Run: npx tsx scripts/test-capture.ts
 */
import { addDays, resolveDatePhrase, todayIn } from '../src/lib/relativeDate';
import { parseCapture, rulesExtract, validateDraft, type CaptureContext, type RawExtraction } from '../src/agent/parseTask';

let pass = 0;
let fail = 0;
const eq = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? pass++ : fail++;
  if (!ok) console.log(`✗ ${name}\n    got  ${JSON.stringify(got)}\n    want ${JSON.stringify(want)}`);
};

// ---------------------------------------------------------------- dates (today = Wed 16 Dec 2026)
const T = '2026-12-16';
const dates: [string, string | null][] = [
  ['today', T], ['tonight', T], ['tomorrow', '2026-12-17'], ['day after tomorrow', '2026-12-18'],
  ['friday', '2026-12-18'], ['Fri', '2026-12-18'], ['this friday', '2026-12-18'], ['on Friday', '2026-12-18'],
  ['wednesday', T], ['next wednesday', '2026-12-23'], ['next monday', '2026-12-21'], ['next friday', '2026-12-25'],
  ['monday', '2026-12-21'], ['next week', '2026-12-21'], ['this weekend', '2026-12-19'], ['end of week', '2026-12-18'],
  ['end of month', '2026-12-31'], ['in 3 days', '2026-12-19'], ['in a week', '2026-12-23'], ['in two weeks', '2026-12-30'],
  ['3 days from now', '2026-12-19'], ['20 dec', '2026-12-20'], ['Dec 20', '2026-12-20'], ['20th December', '2026-12-20'],
  ['10 jan', '2027-01-10'], ['1 dec', '2027-12-01'], ['20.12', '2026-12-20'], ['5/1', '2027-01-05'], ['20.12.2027', '2027-12-20'],
  ['2027-02-03', '2027-02-03'], ['31 feb', null], ['2026-02-30', null], ['someday', null], ['', null],
];
dates.forEach(([p, want]) => eq(`date "${p}"`, resolveDatePhrase(p, T), want));
// month and year ends, leap year
eq('end of month Feb 2028 (leap)', resolveDatePhrase('end of month', '2028-02-10'), '2028-02-29');
eq('tomorrow on 31 Dec', resolveDatePhrase('tomorrow', '2026-12-31'), '2027-01-01');
eq('next monday said on a Monday', resolveDatePhrase('next monday', '2026-12-21'), '2026-12-28');
eq('weekend said on Sunday', resolveDatePhrase('this weekend', '2026-12-20'), '2026-12-20');
// daylight saving: clocks change in Europe on 28 Mar 2027 and 31 Oct 2027
eq('across spring DST', addDays('2027-03-27', 2), '2027-03-29');
eq('across autumn DST', addDays('2027-10-30', 2), '2027-11-01');
// time zone: 23:30 UTC on 15 Dec is already 16 Dec in Berlin, still 15 Dec in New York
eq('today in Berlin after midnight', todayIn(new Date('2026-12-15T23:30:00Z'), 'Europe/Berlin'), '2026-12-16');
eq('today in New York same instant', todayIn(new Date('2026-12-15T23:30:00Z'), 'America/New_York'), '2026-12-15');
eq('Berlin summer time', todayIn(new Date('2027-07-01T22:30:00Z'), 'Europe/Berlin'), '2027-07-02');

// ---------------------------------------------------------------- context
const ctx: CaptureContext = {
  today: T,
  categories: [
    { id: 'cat_MBA', name: 'MBA', type: 'custom' },
    { id: 'cat_BIDA', name: 'BIDA', type: 'BIDA' },
    { id: 'cat_SPORT', name: 'SPORT', type: 'SPORT' },
  ],
  openTasks: [
    { id: 't1', title: 'Build comps table' },
    { id: 't2', title: 'Read case Tesla' },
    { id: 't3', title: 'Email professor about exam' },
  ],
};
const rules = (s: string) => validateDraft(rulesExtract(s), s, ctx, 'rules');
const pick = (d: ReturnType<typeof rules>) => ({ title: d.title, dueDate: d.dueDate, dueTime: d.dueTime, duration: d.duration, categoryId: d.categoryId, priority: d.priority, dependencies: d.dependencies, unmatched: d.unmatchedDeps });

// ---------------------------------------------------------------- rules parser on sample lines
const samples: [string, Partial<ReturnType<typeof pick>>][] = [
  ['Review DCF model Friday 2h #MBA high priority', { title: 'Review DCF model', dueDate: '2026-12-18', duration: 120, categoryId: 'cat_MBA', priority: 'high' }],
  ['Send deck tomorrow at 9am', { title: 'Send deck', dueDate: '2026-12-17', dueTime: '09:00' }],
  ['Swim 45 min tomorrow #sport', { title: 'Swim', dueDate: '2026-12-17', duration: 45, categoryId: 'cat_SPORT' }],
  ['Write memo next Monday 1.5h after build comps', { title: 'Write memo', dueDate: '2026-12-21', duration: 90, dependencies: ['t1'] }],
  ['Prepare slides in 3 days urgent', { title: 'Prepare slides', dueDate: '2026-12-19', priority: 'high' }],
  ['Call bank 14:30', { title: 'Call bank', dueTime: undefined }], // a time without a date is not kept
  ['Call bank today 14:30', { title: 'Call bank', dueDate: T, dueTime: '14:30' }],
  ['Fix chart #random low priority', { title: 'Fix chart #random', priority: 'low', categoryId: undefined }],
  ['Exam prep 20 Dec 3h #bida', { title: 'Exam prep', dueDate: '2026-12-20', duration: 180, categoryId: 'cat_BIDA' }],
  ['Submit essay by 20.12', { title: 'Submit essay', dueDate: '2026-12-20' }],
  ['Groceries this weekend', { title: 'Groceries', dueDate: '2026-12-19' }],
  ['Draft thesis outline after Read case Tesla and Email professor', { title: 'Draft thesis outline', dependencies: ['t2', 't3'] }],
  ['Plan trip after something that does not exist', { title: 'Plan trip', dependencies: [], unmatched: ['something that does not exist'] }],
  ['Buy sun cream', { title: 'Buy sun cream', dueDate: undefined }],
  ['Budget review end of month 30m', { title: 'Budget review', dueDate: '2026-12-31', duration: 30 }],
  ['Update CV', { title: 'Update CV', dueDate: undefined, duration: undefined, priority: undefined }],
  ['Check LBO model next friday priority: medium', { title: 'Check LBO model', dueDate: '2026-12-25', priority: 'medium' }],
  ['Run 5pm tomorrow 1h', { title: 'Run', dueDate: '2026-12-17', dueTime: '17:00', duration: 60 }],
  ['Pay rent in a week !high', { title: 'Pay rent', dueDate: '2026-12-23', priority: 'high' }],
  ['Think 900h', { title: 'Think', duration: undefined }], // longer than 12 h is dropped
];
samples.forEach(([line, want]) => {
  const got = pick(rules(line));
  Object.entries(want).forEach(([k, v]) => eq(`rules "${line}" → ${k}`, (got as any)[k], v));
});

// ---------------------------------------------------------------- validation of model answers
const fake = (raw: RawExtraction) => async () => raw;
const run = async () => {
  let d = await parseCapture('Review DCF model Friday 2h #MBA high priority', ctx, fake({ title: 'Review DCF model', datePhrase: 'Friday', dueTime: null, durationMin: 120, priority: 'high', dependsOn: [], energyType: 'deep' }));
  eq('ai: good answer', pick(d), { title: 'Review DCF model', dueDate: '2026-12-18', dueTime: undefined, duration: 120, categoryId: 'cat_MBA', priority: 'high', dependencies: [], unmatched: [] });
  eq('ai: source', d.source, 'ai');
  eq('ai: energy', d.energyType, 'deep');

  d = await parseCapture('Do thing Friday', ctx, fake({ title: 'Do thing', datePhrase: 'blursday', dueDate: '2026-13-45', dueTime: '25:99', durationMin: -3, priority: 'extreme', dependsOn: ['nope'], energyType: 'cosmic' }));
  eq('ai: garbage fields dropped', pick(d), { title: 'Do thing', dueDate: undefined, dueTime: undefined, duration: undefined, categoryId: undefined, priority: undefined, dependencies: [], unmatched: ['nope'] });
  eq('ai: bad energy → guessed', d.energyType, 'shallow');

  d = await parseCapture('Fix model #ghost', ctx, fake({ title: 'Fix model', datePhrase: null, dueTime: null, durationMin: null, priority: null, dependsOn: [], energyType: 'deep' }));
  eq('ai: unknown tag stays in title', d.title, 'Fix model #ghost');

  d = await parseCapture('Do it 2026-12-24', ctx, fake({ title: 'Do it', datePhrase: 'Christmas Eve', dueDate: '2026-12-24', dueTime: null, durationMin: null, priority: null, dependsOn: [], energyType: 'shallow' }));
  eq('ai: ISO date as second chance', d.dueDate, '2026-12-24');

  d = await parseCapture('Write memo tomorrow 1h', ctx, async () => {
    throw new Error('network');
  });
  eq('fallback when the AI fails', [d.source, d.title, d.dueDate, d.duration], ['rules', 'Write memo', '2026-12-17', 60]);

  d = await parseCapture('Write memo tomorrow', ctx, fake({ nonsense: true } as any));
  eq('fallback when the answer has the wrong shape', [d.source, d.title], ['rules', 'Write memo']);

  d = await parseCapture('Shave tomorrow', ctx, () => new Promise(() => {}), 50);
  eq('a stuck AI call falls back to rules after the timeout', [d.source, d.title, d.dueDate], ['rules', 'Shave', '2026-12-17']);

  d = await parseCapture('   ', ctx, null);
  eq('empty line keeps an empty title', d.title, '');

  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail) process.exit(1);
};
run();
