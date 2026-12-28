/**
 * Turns a date phrase ("tomorrow", "next Monday", "in 3 days", "20 Dec") into a calendar date.
 *
 * Why this is plain code and not the AI: language models are unreliable at calendar arithmetic
 * (which weekday is the 18th, month ends, year change). The AI only finds the phrase in the text;
 * this module does the date maths, deterministically and under test (scripts/test-capture.ts).
 *
 * All arithmetic is done on calendar dates ('YYYY-MM-DD') using UTC midnights, so daylight-saving
 * changes can never shift a day. Only "what is today" depends on the time zone.
 *
 * Conventions:
 *   "friday"        → the next Friday, today included (said on a Friday it means today)
 *   "this friday"   → same as "friday"
 *   "next friday"   → the Friday of next week (weeks start on Monday)
 *   "next week"     → Monday of next week
 *   "this weekend"  → the coming Saturday (today if it is Saturday or Sunday)
 *   "end of week"   → the coming Friday; "end of month" → last day of this month
 *   "20 dec", "dec 20", "20.12", "20/12" → day first (European); a date already passed this year means next year
 */

export const userTimeZone = (): string => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Berlin';
  } catch {
    return 'Europe/Berlin';
  }
};

/** Today's date in the user's time zone (00:30 in Berlin is already tomorrow, even if UTC is not). */
export const todayIn = (now: Date = new Date(), timeZone: string = userTimeZone()): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);

const toUTC = (ymd: string) => {
  const [y, m, d] = ymd.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
};
const fromUTC = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const addDays = (ymd: string, n: number): string => fromUTC(toUTC(ymd) + n * 86400000);
/** 0 = Sunday … 6 = Saturday */
export const weekdayOf = (ymd: string): number => new Date(toUTC(ymd)).getUTCDay();
export const isValidYMD = (s: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  return fromUTC(toUTC(s)) === s; // rejects 2026-02-30
};

const WEEKDAYS: Record<string, number> = {
  sunday: 0, sun: 0, monday: 1, mon: 1, tuesday: 2, tue: 2, tues: 2, wednesday: 3, wed: 3,
  thursday: 4, thu: 4, thur: 4, thurs: 4, friday: 5, fri: 5, saturday: 6, sat: 6,
};
const MONTHS: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5, jun: 6, june: 6,
  jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
};
const NUM_WORDS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };

/** Days from today to the next given weekday, today included (0–6). */
const daysUntil = (today: string, wd: number) => (wd - weekdayOf(today) + 7) % 7;
/** Monday of the week after the one containing today. */
const nextMonday = (today: string) => addDays(today, 7 - ((weekdayOf(today) + 6) % 7));

const dayMonth = (today: string, day: number, month: number, year?: number): string | null => {
  let y = year ?? Number(today.slice(0, 4));
  if (year !== undefined && year < 100) y = 2000 + year;
  const ymd = `${y}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  if (!isValidYMD(ymd)) return null;
  if (year === undefined && ymd < today) return dayMonth(today, day, month, y + 1); // already passed → next year
  return ymd;
};

/** Returns 'YYYY-MM-DD', or null when the phrase is not a date this module understands. */
export function resolveDatePhrase(phrase: string, today: string): string | null {
  let p = (phrase || '').toLowerCase().trim().replace(/[,.!?]+$/, '').replace(/\s+/g, ' ');
  p = p.replace(/^(on|by|due|before|until|for)\s+/, '').replace(/^the\s+/, '');
  if (!p) return null;

  if (isValidYMD(p)) return p;
  if (p === 'today' || p === 'tonight' || p === 'this evening' || p === 'this morning' || p === 'this afternoon') return today;
  if (p === 'tomorrow' || p === 'tmr' || p === 'tmrw' || p === 'tomorrow morning' || p === 'tomorrow evening') return addDays(today, 1);
  if (p === 'day after tomorrow' || p === 'the day after tomorrow' || p === 'overmorrow') return addDays(today, 2);
  if (p === 'next week') return nextMonday(today);
  if (p === 'this weekend' || p === 'weekend' || p === 'the weekend') {
    const wd = weekdayOf(today);
    return wd === 6 || wd === 0 ? today : addDays(today, daysUntil(today, 6));
  }
  if (p === 'end of week' || p === 'end of the week' || p === 'eow') return addDays(today, daysUntil(today, 5));
  if (p === 'end of month' || p === 'end of the month' || p === 'eom') {
    const [y, m] = today.split('-').map(Number);
    return fromUTC(Date.UTC(y, m, 0)); // day 0 of next month = last day of this month
  }

  // in 3 days / in a week / in two weeks / 3 days from now
  let m = p.match(/^(?:in\s+)?(\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten)\s+(day|days|week|weeks|wk|wks)(?:\s+from\s+(?:now|today))?$/);
  if (m && (p.startsWith('in ') || p.includes('from'))) {
    const n = /^\d+$/.test(m[1]) ? Number(m[1]) : NUM_WORDS[m[1]];
    return addDays(today, m[2].startsWith('w') ? n * 7 : n);
  }

  // friday / this friday / next friday
  m = p.match(/^(this|next|coming|this coming)?\s*([a-z]+)$/);
  if (m && WEEKDAYS[m[2]] !== undefined) {
    const wd = WEEKDAYS[m[2]];
    if (m[1] === 'next') return addDays(nextMonday(today), (wd + 6) % 7); // that weekday in next week
    return addDays(today, daysUntil(today, wd));
  }

  // 20 dec / 20th december 2026
  m = p.match(/^(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?([a-z]+)\.?(?:\s+(\d{2,4}))?$/);
  if (m && MONTHS[m[2]]) return dayMonth(today, Number(m[1]), MONTHS[m[2]], m[3] ? Number(m[3]) : undefined);
  // dec 20 / december 20th, 2026
  m = p.match(/^([a-z]+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{2,4}))?$/);
  if (m && MONTHS[m[1]]) return dayMonth(today, Number(m[2]), MONTHS[m[1]], m[3] ? Number(m[3]) : undefined);
  // 20.12 / 20/12 / 20.12.2026 (day first)
  m = p.match(/^(\d{1,2})[./](\d{1,2})(?:[./](\d{2,4}))?$/);
  if (m) return dayMonth(today, Number(m[1]), Number(m[2]), m[3] ? Number(m[3]) : undefined);

  return null;
}

/** Every phrase shape resolveDatePhrase understands, for finding one inside free text (rules fallback). */
// 'sun' and 'sat' are left out here: in free text they are usually ordinary words
const WD = Object.keys(WEEKDAYS).filter((k) => k !== 'sun' && k !== 'sat').sort((a, b) => b.length - a.length).join('|');
const MO = Object.keys(MONTHS).sort((a, b) => b.length - a.length).join('|');
export const DATE_PHRASE_RE = new RegExp(
  '\\b(?:(?:on|by|due|before|until)\\s+)?(?:' +
    [
      '\\d{4}-\\d{2}-\\d{2}',
      '(?:the\\s+)?day after tomorrow',
      'today|tonight|tomorrow|tmrw|tmr',
      'next week|this weekend|end of (?:the )?(?:week|month)|eow|eom',
      'in\\s+(?:\\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten)\\s+(?:days?|weeks?)',
      `(?:(?:this|next|coming)\\s+)?(?:${WD})`,
      `\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?(?:${MO})\\.?(?:\\s+\\d{4})?`,
      `(?:${MO})\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s+\\d{4})?`,
      '\\d{1,2}[./]\\d{1,2}(?:[./]\\d{2,4})?',
    ].join('|') +
    ')\\b',
  'i'
);
