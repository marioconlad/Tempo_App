import { useEffect, useState } from 'react';
import { formatLocalDate } from './streak';

/** Mood / energy check-ins on a 1–10 scale. One random question each time the app opens. */
export interface MoodNow {
  at: string; // ISO time
  v: number;
  q?: string; // the question that was asked
  tags?: string[]; // Mind tag ids (local only, never sent to the AI)
}
export interface MoodAdvice {
  date: string;
  at: string; // the check-in it answers
  v: number;
  line: string;
  steps: string[];
}
export interface MoodState {
  now: MoodNow[];
  day: Record<string, number>; // older single daily values
  advice?: MoodAdvice;
}
const KEY = 'tempo_mood_scale_v1';
const EVT = 'tempo-mood-scale';
const ASKED = 'tempo_mood_asked_session';
const AGAIN_AFTER_MS = 4 * 3600 * 1000;

export const QUESTIONS = [
  'What is your mood now?',
  'How are you feeling today?',
  'How much energy do you have right now?',
  'How charged are you feeling?',
  'How clear is your head right now?',
  'How ready are you for today?',
  'How light or heavy does today feel?',
  'How rested do you feel?',
  'How motivated are you right now?',
  'How calm do you feel right now?',
  'How is your energy at this moment?',
  'How much do you feel like taking on today?',
];

export const loadMood = (): MoodState => {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || 'null');
    return {
      now: Array.isArray(v?.now) ? v.now : [],
      day: v?.day && typeof v.day === 'object' ? v.day : {},
      advice: v?.advice && typeof v.advice === 'object' ? v.advice : undefined,
    };
  } catch {
    return { now: [], day: {} };
  }
};
const save = (s: MoodState) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* ignore */
  }
  window.dispatchEvent(new Event(EVT));
};

/** Ask once per app launch, and again if the last answer is older than a few hours. */
export const shouldAsk = (s: MoodState): boolean => {
  let asked = false;
  try {
    asked = sessionStorage.getItem(ASKED) === '1';
  } catch {
    /* ignore */
  }
  const last = s.now[s.now.length - 1];
  const old = !last || Date.now() - new Date(last.at).getTime() > AGAIN_AFTER_MS;
  return !asked || old;
};
const markAsked = () => {
  try {
    sessionStorage.setItem(ASKED, '1');
  } catch {
    /* ignore */
  }
};

let sessionQ = '';
/** The same question across Plan and Mind for this launch; a different one from last time. */
export const questionForSession = (): string => {
  if (sessionQ) return sessionQ;
  const last = loadMood().now.slice(-1)[0]?.q;
  const pool = QUESTIONS.filter((q) => q !== last);
  sessionQ = pool[Math.floor(Math.random() * pool.length)];
  return sessionQ;
};

export const logMood = (v: number, q: string): string => {
  const s = loadMood();
  const at = new Date().toISOString();
  markAsked();
  sessionQ = '';
  save({ ...s, now: [...s.now, { at, v, q }].slice(-3000) });
  return at;
};
export const setMoodEntryTags = (at: string, tags: string[]) => {
  const s = loadMood();
  save({ ...s, now: s.now.map((m) => (m.at === at ? { ...m, tags } : m)) });
};
export const removeMoodEntry = (at: string) => {
  const s = loadMood();
  save({ ...s, now: s.now.filter((m) => m.at !== at), advice: s.advice?.at === at ? undefined : s.advice });
};
export const setAdvice = (a: MoodAdvice) => {
  const s = loadMood();
  save({ ...s, advice: a });
};
export const askAgain = () => {
  try {
    sessionStorage.removeItem(ASKED);
  } catch {
    /* ignore */
  }
  sessionQ = '';
  window.dispatchEvent(new Event(EVT));
};

export const moodNowOn = (s: MoodState, date: string) => s.now.filter((m) => formatLocalDate(new Date(m.at)) === date);
/** The day's value: average of its check-ins, or the older single value. */
export const dayValue = (s: MoodState, date: string): number | null => {
  const xs = moodNowOn(s, date);
  if (xs.length) return Math.round((xs.reduce((a, m) => a + m.v, 0) / xs.length) * 10) / 10;
  return s.day[date] ?? null;
};
/** Latest rating today, for the planner. */
export const energyToday = (): number | null => {
  const s = loadMood();
  const xs = moodNowOn(s, formatLocalDate(new Date()));
  return xs.length ? xs[xs.length - 1].v : null;
};

export function useMood(): MoodState {
  const [s, setS] = useState(loadMood);
  useEffect(() => {
    const f = () => setS(loadMood());
    window.addEventListener(EVT, f);
    window.addEventListener('storage', f);
    return () => {
      window.removeEventListener(EVT, f);
      window.removeEventListener('storage', f);
    };
  }, []);
  return s;
}

/** Blue (1) → teal → green (10). alpha for the soft, transparent look. */
export const moodColor = (v: number, alpha = 1) => {
  const t = (Math.min(10, Math.max(1, v)) - 1) / 9;
  const hue = Math.round(215 - t * 85); // 215 blue … 130 green
  return `hsla(${hue}, 72%, ${52 - t * 6}%, ${alpha})`;
};
