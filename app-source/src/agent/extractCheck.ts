/**
 * Deterministic checks on extracted items, run in code before anything is shown.
 */

export interface ExtractedItem {
  id: string;
  course: string;
  title: string;
  type: 'deadline' | 'exam' | 'session' | 'reading' | 'other' | string;
  date: string | null;
  time: string | null;
  date_text: string;
  source_quote: string;
  page: number | null;
  estimated_effort_hours: number | null;
  kind?: 'event' | 'deadline' | 'reminder' | string;
  duration_minutes?: number | null;
  location?: string;
  work_type?: 'group' | 'individual' | null | string;
  work_type_stated?: boolean;
  weight_percent?: number | null;
  confidence: 'high' | 'medium' | 'low' | string;
}

export interface AmbiguousItem {
  detail: string;
  source_quote: string;
  page: number | null;
}

export interface ExtractionOutput {
  document: string;
  items: ExtractedItem[];
  ambiguous: AmbiguousItem[];
}

export type ItemStatus = 'verified' | 'unverified' | 'weekday_mismatch' | 'past' | 'from_image' | 'undated' | 'calendar';

export interface CheckedItem extends ExtractedItem {
  statuses: ItemStatus[]; // empty list never happens; 'verified' is added when no problem found
  fileName: string;
}

/** Letters and digits only, so table separators (|), bullets and spacing never break a quote match. */
const norm = (s: string) => (s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

export type ItemKind = 'event' | 'deadline' | 'reminder';
/** Use the model's kind when valid, otherwise derive it from the type. */
export function resolveKind(kind: any, type: string): ItemKind {
  if (kind === 'event' || kind === 'deadline' || kind === 'reminder') return kind;
  if (type === 'deadline' || type === 'exam') return 'deadline';
  if (type === 'session') return 'event';
  return 'reminder';
}

/** Maps model output (including older labels) to event | deadline | reminder */
export function normaliseKind(t: any): 'event' | 'deadline' | 'reminder' {
  const v = String(t || '').toLowerCase();
  if (v === 'deadline' || v === 'exam') return 'deadline';
  if (v === 'event' || v === 'session') return 'event';
  return 'reminder';
}

const TAG_RE = /<x=\d+>/g;
/** Pieces of a quote that the PDF reader marked with column positions */
const quotePieces = (quote: string) => String(quote || '').split(TAG_RE).map((x) => x.trim()).filter(Boolean);
/** One readable string for display: the longest piece (the item's own cell) */
export const cleanQuote = (quote: string): string => {
  const pieces = quotePieces(quote);
  return pieces.sort((a, b) => b.length - a.length)[0] || '';
};

const tokens = (s: string) => (s || '').toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
/** Words appear in the text in the same order, with at most `maxGap` other words between neighbours.
 *  Covers cells that wrap across table rows, where other columns sit between the lines. */
function orderedWords(quote: string, text: string, maxGap = 12): boolean {
  const q = tokens(quote);
  const t = tokens(text);
  if (q.length < 3) return false;
  for (let start = 0; start < t.length; start++) {
    if (t[start] !== q[0]) continue;
    let pos = start;
    let ok = true;
    for (let i = 1; i < q.length; i++) {
      let found = -1;
      for (let j = pos + 1; j <= pos + 1 + maxGap && j < t.length; j++) {
        if (t[j] === q[i]) {
          found = j;
          break;
        }
      }
      if (found < 0) {
        ok = false;
        break;
      }
      pos = found;
    }
    if (ok) return true;
  }
  return false;
}

export function quoteInText(quote: string, fullText: string): boolean {
  const pieces = quotePieces(quote).filter((p) => norm(p).length >= 4);
  if (pieces.length === 0) return false;
  const hay = norm(fullText);
  if (pieces.every((p) => hay.includes(norm(p)))) return true;
  return pieces.every((p) => hay.includes(norm(p)) || orderedWords(p, fullText));
}

const WEEKDAYS: Record<string, number> = {
  sunday: 0, sun: 0, monday: 1, mon: 1, tuesday: 2, tue: 2, tues: 2,
  wednesday: 3, wed: 3, thursday: 4, thu: 4, thur: 4, thurs: 4,
  friday: 5, fri: 5, saturday: 6, sat: 6,
};

/** Returns the weekday (0-6) named in the text, or null. */
export function findWeekday(text: string): number | null {
  const m = (text || '').toLowerCase().match(/\b(sunday|monday|tuesday|wednesday|thursday|friday|saturday|sun|mon|tues|tue|wed|thurs|thur|thu|fri|sat)\b/);
  return m ? WEEKDAYS[m[1]] : null;
}

export function weekdayOf(dateStr: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr || '');
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (isNaN(d.getTime())) return null;
  return d.getDay();
}

export function isValidIsoDate(dateStr: string | null): boolean {
  if (!dateStr) return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!m) return false;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return d.getFullYear() === Number(m[1]) && d.getMonth() === Number(m[2]) - 1 && d.getDate() === Number(m[3]);
}

export function normaliseTime(t: string | null): string | null {
  if (!t) return null;
  const m = /^(\d{1,2}):(\d{2})/.exec(t.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const mi = Number(m[2]);
  if (h > 23 || mi > 59) return null;
  return `${String(h).padStart(2, '0')}:${String(mi).padStart(2, '0')}`;
}

/**
 * Check every extracted item. Items with no valid date are moved to the ambiguous list
 * and cannot be created.
 */
export function checkExtraction(
  output: ExtractionOutput,
  fileName: string,
  fullText: string,
  todayIso: string
): { items: CheckedItem[]; ambiguous: AmbiguousItem[]; unverifiedCount: number } {
  const items: CheckedItem[] = [];
  const ambiguous: AmbiguousItem[] = Array.isArray(output.ambiguous) ? [...output.ambiguous] : [];
  let unverifiedCount = 0;

  (Array.isArray(output.items) ? output.items : []).forEach((raw, idx) => {
    if (!raw || typeof raw !== 'object') return;

    const date = isValidIsoDate(raw.date) ? raw.date : null;
    if (!date) {
      ambiguous.push({
        detail: `No usable date: ${raw.title || 'untitled'} (${raw.date_text || 'no date text'})`,
        source_quote: String(raw.source_quote || ''),
        page: raw.page ?? null,
      });
      return;
    }

    const statuses: ItemStatus[] = [];

    if (!quoteInText(String(raw.source_quote || ''), fullText)) {
      statuses.push('unverified');
      unverifiedCount++;
    }

    // weekday in the date text must match the real calendar weekday
    const named = findWeekday(String(raw.date_text || '') + ' ' + String(raw.source_quote || '').slice(0, 120));
    const real = weekdayOf(date);
    if (named !== null && real !== null && named !== real) {
      statuses.push('weekday_mismatch');
    }

    if (date < todayIso) statuses.push('past');

    if (statuses.length === 0) statuses.push('verified');

    items.push({
      id: raw.id || `i${idx + 1}`,
      course: String(raw.course || ''),
      title: String(raw.title || '').slice(0, 200),
      type: normaliseKind(raw.type),
      date,
      time: normaliseTime(raw.time),
      date_text: quotePieces(String(raw.date_text || '')).join(' '),
      source_quote: cleanQuote(String(raw.source_quote || '')).slice(0, 200),
      page: typeof raw.page === 'number' ? raw.page : null,
      estimated_effort_hours:
        typeof raw.estimated_effort_hours === 'number' ? raw.estimated_effort_hours : null,
      confidence: String(raw.confidence || 'low'),
      kind: resolveKind(raw.kind, String(raw.type || 'other')),
      work_type: raw.work_type === 'group' || raw.work_type === 'individual' ? raw.work_type : null,
      work_type_stated: raw.work_type_stated === true,
      weight_percent: typeof raw.weight_percent === 'number' ? raw.weight_percent : null,
      statuses,
      fileName,
    });
  });

  return { items, ambiguous, unverifiedCount };
}

/** Rows are ticked by default only when verified and not past. */
export function defaultSelected(item: CheckedItem): boolean {
  return item.statuses.length === 1 && item.statuses[0] === 'verified';
}
