import { isVacationDay } from './vacation';
/** Mind points, level, streak and badges. Computed from what is already stored on this device. */
const read = (k: string): any[] => {
  try {
    const v = JSON.parse(localStorage.getItem(k) || '[]');
    return Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : [];
  } catch {
    return [];
  }
};
const day = (s?: string): string => (s ? String(s).slice(0, 10) : '');

/** pink → green, passing through warm tones (no purple) */
export const MIND_STOPS = ['#EC4899', '#F0566F', '#F4744F', '#F5A03B', '#D4C23F', '#8FCB4A', '#30D158'];
/** Everything except the section headers is plain pink */
export const MIND_PINK = MIND_STOPS[0];
export const MIND_GRADIENT = MIND_PINK;

export interface Badge {
  id: string;
  label: string;
  hint: string;
  earned: boolean;
}

export interface MindGame {
  xp: number;
  level: number;
  levelPct: number; // progress within the level, 0-100
  toNext: number;
  streak: number;
  activeToday: boolean;
  badges: Badge[];
  todayXp: number;
}

const XP = { checkin: 20, burns: 30, chain: 25, reviewed: 10, das: 30, note: 5, task: 10 };
const LEVEL_XP = 100;

export function computeMindGame(todayIso: string, wellbeingDoneDates: string[]): MindGame {
  const checkins = read('focusflow_mental_checkins_v1');
  const burns = read('tempo_burns_checklist_v1');
  const notes = read('tempo_mind_notes_v1');
  const chains = read('tempo_mind_arrows_v1');
  const das = read('tempo_mind_das_v1');

  const perDay = new Map<string, number>();
  const add = (d: string, n: number) => d && perDay.set(d, (perDay.get(d) || 0) + n);
  checkins.forEach((x) => add(day(x.date), XP.checkin));
  burns.forEach((x) => add(day(x.date), XP.burns));
  notes.forEach((x) => add(day(x.createdAt), XP.note));
  chains.forEach((x) => add(day(x.date), XP.chain + (x.review ? XP.reviewed : 0)));
  das.forEach((x) => add(day(x.date), XP.das));
  wellbeingDoneDates.forEach((d) => add(day(d), XP.task));

  const xp = Array.from(perDay.values()).reduce((a, b) => a + b, 0);
  const level = Math.floor(xp / LEVEL_XP) + 1;
  const into = xp % LEVEL_XP;

  // streak: consecutive days with activity, ending today (or yesterday if nothing yet today)
  const dayBefore = (iso: string) => {
    const d = new Date(iso + 'T12:00:00');
    d.setDate(d.getDate() - 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const activeToday = perDay.has(todayIso);
  let cur = activeToday ? todayIso : dayBefore(todayIso);
  let streak = 0;
  for (let guard = 0; guard < 4000; guard++) {
    if (perDay.has(cur)) streak++;
    else if (!isVacationDay(cur)) break; // vacation pauses the streak
    cur = dayBefore(cur);
  }

  const badges: Badge[] = [
    { id: 'first', label: 'First step', hint: 'Do anything in Mind', earned: xp > 0 },
    { id: 's3', label: '3-day streak', hint: 'Three days in a row', earned: streak >= 3 },
    { id: 's7', label: '7-day streak', hint: 'A full week', earned: streak >= 7 },
    { id: 'detective', label: 'Thought detective', hint: '5 thought chains', earned: chains.length >= 5 },
    { id: 'reviewed', label: 'Second opinion', hint: 'Have a chain checked by the agent', earned: chains.some((c) => c.review) },
    { id: 'das', label: 'Self-aware', hint: 'Complete the attitudes test', earned: das.length >= 1 },
    { id: 'tracker', label: 'Trend watcher', hint: '3 check-ins to see a trend', earned: checkins.length >= 3 },
  ];

  return { xp, level, levelPct: into, toNext: LEVEL_XP - into, streak, activeToday, badges, todayXp: perDay.get(todayIso) || 0 };
}
