/** Sport habit recognises everyday phrasings, and leaves work sentences alone. Run: npx tsx scripts/test-sport.ts */
const store: Record<string, string> = {};
(globalThis as any).localStorage = { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => (store[k] = v), removeItem: (k: string) => delete store[k] };
(globalThis as any).window = { dispatchEvent: () => true, addEventListener: () => {}, removeEventListener: () => {} };
(globalThis as any).Event = class {};
const { parseTrackerIntent, trackerBump } = await import('../src/lib/trackers');
let pass = 0, fail = 0;
const tr: any = [
  { id: 'trk_jobs', name: 'Jobs', match: 'appl(y|ied|ication)|\\bjobs?\\b|\\bpositions?\\b' },
  { id: 'trk_sport', name: 'Sport', match: 'workout|swim' },
];
const D = '2026-12-17';
const counts = [
  'I went to the gym', 'went to the gym this morning', 'hit the gym today', 'I did yoga', 'did pilates yesterday', 'played padel tonight',
  'played tennis with Marco', 'I played football', 'went for a run', 'I ran 5k', 'went running', 'jogged in the park', 'I swam', 'went swimming',
  'I cycled to work and back', 'went for a bike ride', 'had a spin class', 'did a HIIT workout', 'did core training', 'did leg day', 'I lifted today',
  'went climbing', 'bouldered with friends', 'went bouldering', 'did boxing', 'had a kickboxing class', 'went skiing', 'went for a hike', 'I hiked',
  'did some stretching', 'I worked out', 'trained this morning', 'went to crossfit', 'played basketball', 'did 2 workouts today', 'just finished my workout',
  'sono andato in palestra', 'war im Fitnessstudio',
];
for (const p of counts) {
  const r = parseTrackerIntent(p, tr, D);
  const ok = r?.kind === 'log' && r.tracker.id === 'trk_sport';
  ok ? pass++ : fail++;
  if (!ok) console.log('✗ should count:', p, JSON.stringify(r)?.slice(0, 60));
}
const r2 = parseTrackerIntent('did 2 workouts today', tr, D);
r2?.kind === 'log' && r2.n === 2 ? pass++ : (fail++, console.log('✗ 2 workouts → 2'));
const r3 = parseTrackerIntent('played padel yesterday', tr, D);
r3?.kind === 'log' && r3.date === '2026-12-16' ? pass++ : (fail++, console.log('✗ yesterday date'));
const quiet = [
  'I had a session with my BIDA tutor', 'did the core analysis for EPS', 'run the backlog for this week', 'walk me through the deck',
  'plan a gym session tomorrow', 'schedule swimming on Friday', 'create two sport events', 'move the BIDA task for today',
  'I applied to 2 jobs today',
];
for (const p of quiet) {
  const r = parseTrackerIntent(p, tr, D);
  const ok = !(r?.kind === 'log' && r.tracker.id === 'trk_sport');
  ok ? pass++ : fail++;
  if (!ok) console.log('✗ should NOT count sport:', p);
}
const b = trackerBump('yesterday I spent 1h at the gym', tr, D);
b?.tracker.id === 'trk_sport' && b.date === '2026-12-16' ? pass++ : (fail++, console.log('✗ bump gym'));
const b2 = trackerBump('played tennis for 90 min', tr, D);
b2?.tracker.id === 'trk_sport' ? pass++ : (fail++, console.log('✗ bump tennis'));
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
