/**
 * Natural-language task capture: "Review DCF model Friday 2h #MBA high priority after Build comps"
 * → a draft task the user checks in a preview before it is saved.
 *
 * Pipeline (each step can only make the draft safer, never break saving):
 *   1. AI extraction   – the model returns fields that match a strict JSON schema (tool call for Claude,
 *                        responseJsonSchema for Gemini). It copies the date phrase as written; it does not do date maths.
 *   2. Rules fallback  – if there is no key, the call fails or the answer does not fit the schema,
 *                        a regex parser extracts the same fields.
 *   3. Validation      – one pure function checks every field against the real app state
 *                        (dates exist, project exists, duration sane, "after X" is a real open task).
 *                        Anything that fails is dropped; the title alone is always enough to save.
 * Projects come only from #tags that match an existing project; an unknown #tag stays in the title.
 */
import { GoogleGenAI } from '@google/genai';
import { CLAUDE_MODEL, friendlyClaudeError, isClaudeKey } from './llm';
import { getAgentApiKey, getClaudeBackupKey } from './apiKey';
import { AGENT_MODEL_NAME } from './planner';
import { DATE_PHRASE_RE, isValidYMD, resolveDatePhrase, todayIn, weekdayOf } from '../lib/relativeDate';
import type { Category, EnergyType, Priority, Task } from '../types';

export interface CaptureDraft {
  title: string;
  dueDate?: string; // YYYY-MM-DD
  dueTime?: string; // HH:mm
  duration?: number; // minutes
  categoryId?: string;
  priority?: Priority;
  dependencies: string[]; // task ids
  unmatchedDeps: string[]; // "after X" phrases with no matching open task (shown, not saved)
  energyType?: EnergyType;
  source: 'ai' | 'rules';
}

/** What the extractor (AI or rules) returns before validation. Everything may be missing or wrong. */
export interface RawExtraction {
  title?: unknown;
  datePhrase?: unknown;
  dueDate?: unknown;
  dueTime?: unknown;
  durationMin?: unknown;
  priority?: unknown;
  dependsOn?: unknown;
  energyType?: unknown;
}

export interface CaptureContext {
  today: string; // YYYY-MM-DD in the user's time zone
  categories: Pick<Category, 'id' | 'name' | 'type'>[];
  openTasks: Pick<Task, 'id' | 'title'>[];
}

// ---------------------------------------------------------------- schema
export const CAPTURE_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string', description: 'The task itself, without the date, time, duration, priority, #tags and "after …" parts.' },
    datePhrase: { type: ['string', 'null'], description: 'The due-date words exactly as written, e.g. "Friday", "next Monday", "in 3 days", "20 Dec". null if none.' },
    dueTime: { type: ['string', 'null'], description: 'Time of day as HH:mm (24h), only if a clock time is written. null otherwise.' },
    durationMin: { type: ['integer', 'null'], description: 'Estimated duration in minutes, only if written ("2h" = 120, "45 min" = 45). null otherwise.' },
    priority: { type: ['string', 'null'], enum: ['low', 'medium', 'high', null], description: 'Only if written ("high priority", "urgent" = high). null otherwise.' },
    dependsOn: { type: 'array', items: { type: 'string' }, description: 'Tasks that must be done first ("after X", "once X is done"), as written.' },
    energyType: { type: 'string', enum: ['deep', 'shallow', 'light'], description: 'deep = hard thinking (models, writing, studying, coding); shallow = admin, email, small fixes; light = errands, sport, calls.' },
  },
  required: ['title', 'datePhrase', 'dueTime', 'durationMin', 'priority', 'dependsOn', 'energyType'],
  additionalProperties: false,
} as const;

const SYSTEM = `You extract one task from a short line a student types into his planner. Fill the schema.
Rules: copy the date words exactly as written into datePhrase, do not convert them to a date. Do not invent values: use null when something is not written (energyType is the only field you always choose).
Leave #tags out of the title. Keep the title short and in the user's words.`;

// ---------------------------------------------------------------- AI call
/** The model call is injected so tests can replace it with a fake. */
export type Extractor = (text: string, ctx: CaptureContext) => Promise<RawExtraction>;

const claudeExtract = async (key: string, user: string): Promise<RawExtraction> => {
  // Forcing a tool call makes Claude answer with arguments that follow the input_schema.
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': key.trim(),
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    },
    body: JSON.stringify({
      model: CLAUDE_MODEL,
      max_tokens: 400,
      temperature: 0,
      system: SYSTEM,
      tools: [{ name: 'task', description: 'The parsed task', input_schema: CAPTURE_SCHEMA }],
      tool_choice: { type: 'tool', name: 'task' },
      messages: [{ role: 'user', content: user }],
    }),
  });
  const body = await res.text();
  if (!res.ok) throw new Error(friendlyClaudeError(res.status, body));
  const block = (JSON.parse(body)?.content || []).find((b: any) => b?.type === 'tool_use');
  if (!block?.input) throw new Error('No structured answer');
  return block.input;
};

const geminiExtract = async (key: string, user: string): Promise<RawExtraction> => {
  const ai = new GoogleGenAI({ apiKey: key, httpOptions: { baseUrl: 'https://generativelanguage.googleapis.com' } });
  const r = await ai.models.generateContent({
    model: AGENT_MODEL_NAME,
    contents: user,
    config: { systemInstruction: SYSTEM, temperature: 0, responseMimeType: 'application/json', responseJsonSchema: CAPTURE_SCHEMA },
  });
  return JSON.parse(r.text || '');
};

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const aiExtract: Extractor = async (text, ctx) => {
  const key = getAgentApiKey();
  if (!key) throw new Error('No API key');
  const user = `today: ${ctx.today} (${DAY_NAMES[weekdayOf(ctx.today)]})\nopen tasks (for "after …"): ${ctx.openTasks.slice(0, 60).map((t) => t.title).join(' | ') || 'none'}\nline: ${text}`;
  if (isClaudeKey(key)) return claudeExtract(key, user);
  try {
    return await geminiExtract(key, user);
  } catch (e) {
    const backup = getClaudeBackupKey();
    if (!backup) throw e;
    return claudeExtract(backup, user);
  }
};

// ---------------------------------------------------------------- rules fallback
const DURATION_RE = /\b(\d+(?:[.,]\d+)?)\s*(h|hr|hrs|hour|hours|m|min|mins|minute|minutes)\b/i;
const PRIORITY_RE = /\b(high|medium|low)\s+priority\b|\bpriority\s*[:=]?\s*(high|medium|low)\b|\b(urgent|asap)\b|(?:^|\s)!(high|med|medium|low)\b/i;
const TIME_RE = /\bat\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b|\b(\d{1,2}):(\d{2})\b|\b(\d{1,2})\s*(am|pm)\b/i;
const AFTER_RE = /\b(?:after|once)\s+(.+)$/i;

export const guessEnergy = (title: string): EnergyType => {
  const t = title.toLowerCase();
  if (/\b(gym|swim|swimming|run|walk|groceries|shop|call|errand|laundry|clean|pick up|sport|yoga)\b/.test(t)) return 'light';
  if (/\b(model|dcf|lbo|valuation|write|essay|draft|study|learn|code|coding|build|analy[sz]e|analysis|research|exam|thesis|case|read|design|plan)\b/.test(t)) return 'deep';
  return 'shallow';
};

/** Regex extraction of the same fields the AI returns. Works offline, no key needed. */
export const rulesExtract = (input: string): RawExtraction => {
  let text = ` ${input} `;
  const cut = (re: RegExp) => {
    const m = text.match(re);
    if (m) text = text.replace(m[0], ' ');
    return m;
  };
  text = text.replace(/#[\p{L}\p{N}_-]+/gu, ' '); // tags are handled in validation
  const dur = cut(DURATION_RE);
  const pr = cut(PRIORITY_RE);
  const tm = cut(TIME_RE);
  const date = cut(DATE_PHRASE_RE);
  const after = cut(AFTER_RE); // last: "after X" runs to the end of what is left

  let durationMin: number | null = null;
  if (dur) {
    const n = Number(dur[1].replace(',', '.'));
    durationMin = Math.round(/^h/i.test(dur[2]) ? n * 60 : n);
  }
  let priority: string | null = null;
  if (pr) {
    const v = (pr[1] || pr[2] || pr[3] || pr[4] || '').toLowerCase();
    priority = v === 'urgent' || v === 'asap' ? 'high' : v === 'med' ? 'medium' : v;
  }
  let dueTime: string | null = null;
  if (tm) {
    let h = Number(tm[1] ?? tm[4] ?? tm[6]);
    const mi = Number(tm[2] ?? tm[5] ?? 0);
    const ap = (tm[3] || tm[7] || '').toLowerCase();
    if (ap === 'pm' && h < 12) h += 12;
    if (ap === 'am' && h === 12) h = 0;
    dueTime = `${String(h).padStart(2, '0')}:${String(mi).padStart(2, '0')}`;
  }
  const title = text.replace(/\s+/g, ' ').replace(/\s+(on|by|at|for|due)$/i, '').trim();
  return {
    title,
    datePhrase: date ? date[0].trim() : null,
    dueTime,
    durationMin,
    priority,
    dependsOn: after ? after[1].split(/\s+and\s+|,\s*/).map((s) => s.trim()).filter(Boolean) : [],
    energyType: guessEnergy(title),
  };
};

// ---------------------------------------------------------------- validation
const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** Best open task for an "after X" phrase: exact title, then containment, then word overlap ≥ 60 %. */
export const matchTask = (phrase: string, tasks: CaptureContext['openTasks']): string | null => {
  const p = norm(phrase);
  if (!p) return null;
  const exact = tasks.find((t) => norm(t.title) === p);
  if (exact) return exact.id;
  const contains = tasks.filter((t) => norm(t.title).includes(p) || p.includes(norm(t.title)));
  if (contains.length) return contains.sort((a, b) => a.title.length - b.title.length)[0].id;
  const pw = new Set(p.split(' '));
  let best: { id: string; score: number } | null = null;
  tasks.forEach((t) => {
    const tw = norm(t.title).split(' ');
    const hit = tw.filter((w) => pw.has(w)).length;
    const score = hit / Math.max(pw.size, tw.length);
    if (score >= 0.6 && (!best || score > best.score)) best = { id: t.id, score };
  });
  return best ? (best as { id: string }).id : null;
};

/** #tags in the line: those matching a project by name or type pick the project; the rest stay in the title. */
export const splitTags = (input: string, categories: CaptureContext['categories']) => {
  const tags = input.match(/#[\p{L}\p{N}_-]+/gu) || [];
  let categoryId: string | undefined;
  const unknown: string[] = [];
  tags.forEach((tag) => {
    const k = tag.slice(1).toLowerCase();
    const c = categories.find((x) => x.name.toLowerCase() === k || (x.type || '').toLowerCase() === k);
    if (c && !categoryId) categoryId = c.id;
    else if (!c) unknown.push(tag);
  });
  return { categoryId, unknown };
};

/** Checks every field; anything invalid is dropped. Pure, so it is unit-tested without the AI. */
export function validateDraft(raw: RawExtraction, input: string, ctx: CaptureContext, source: CaptureDraft['source']): CaptureDraft {
  const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  const { categoryId, unknown } = splitTags(input, ctx.categories);

  let title = str(raw.title).replace(/#[\p{L}\p{N}_-]+/gu, '').replace(/\s+/g, ' ').trim().slice(0, 200);
  if (!title) title = input.replace(/#[\p{L}\p{N}_-]+/gu, '').replace(/\s+/g, ' ').trim() || input.trim();
  if (unknown.length) title = `${title} ${unknown.join(' ')}`.trim(); // unknown tags stay in the title

  // date: our resolver on the phrase first; a model-given ISO date only as a second chance
  let dueDate: string | undefined;
  const phrase = str(raw.datePhrase);
  if (phrase) dueDate = resolveDatePhrase(phrase, ctx.today) ?? undefined;
  if (!dueDate && isValidYMD(str(raw.dueDate))) dueDate = str(raw.dueDate);

  const t = str(raw.dueTime);
  const dueTime = /^([01]\d|2[0-3]):[0-5]\d$/.test(t) ? t : /^\d:[0-5]\d$/.test(t) ? `0${t}` : undefined;

  const dm = typeof raw.durationMin === 'number' ? raw.durationMin : Number(raw.durationMin);
  const duration = Number.isFinite(dm) && dm >= 5 && dm <= 720 ? Math.round(dm) : undefined;

  const pr = str(raw.priority).toLowerCase();
  const priority = pr === 'low' || pr === 'medium' || pr === 'high' ? (pr as Priority) : undefined;

  const dependencies: string[] = [];
  const unmatchedDeps: string[] = [];
  (Array.isArray(raw.dependsOn) ? raw.dependsOn : []).forEach((d) => {
    const s = str(d);
    if (!s) return;
    const id = matchTask(s, ctx.openTasks);
    if (id && !dependencies.includes(id)) dependencies.push(id);
    else if (!id) unmatchedDeps.push(s);
  });

  const en = str(raw.energyType);
  const energyType = en === 'deep' || en === 'shallow' || en === 'light' ? (en as EnergyType) : guessEnergy(title);

  return { title, dueDate, dueTime: dueDate ? dueTime : undefined, duration, categoryId, priority, dependencies, unmatchedDeps, energyType, source };
}

/** Full pipeline. Never throws: the worst case is a draft with only the title. */
/** The AI gets this long; after that the rules answer stands (a slow or stuck call never blocks capture). */
export const AI_TIMEOUT_MS = 8000;

export async function parseCapture(input: string, ctx: CaptureContext, extract: Extractor | null = aiExtract, timeoutMs = AI_TIMEOUT_MS): Promise<CaptureDraft> {
  if (extract) {
    try {
      const raw = await Promise.race([
        extract(input, ctx),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('AI timeout')), timeoutMs)),
      ]);
      if (raw && typeof raw === 'object' && typeof raw.title === 'string') return validateDraft(raw, input, ctx, 'ai');
    } catch {
      /* fall through to rules */
    }
  }
  return validateDraft(rulesExtract(input), input, ctx, 'rules');
}

/** Instant draft from the rules alone, shown while the AI is still thinking. */
export const quickDraft = (input: string, ctx: CaptureContext): CaptureDraft => validateDraft(rulesExtract(input), input, ctx, 'rules');

export const captureContext = (tasks: Task[], categories: Category[], now = new Date()): CaptureContext => ({
  today: todayIn(now),
  categories,
  openTasks: tasks.filter((t) => !t.completed && t.itemType !== 'habit').map((t) => ({ id: t.id, title: t.title })),
});
