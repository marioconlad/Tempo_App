import { GoogleGenAI } from '@google/genai';
import { claudeText, isClaudeKey } from './llm';
import { getAgentApiKey, getClaudeBackupKey } from './apiKey';
import { AGENT_MODEL_NAME, friendlyGeminiError } from './planner';
import { Hit, ProjectPage, loadPages, pageOutline, searchPages, terms } from '../lib/projectStore';
import { Task, Category } from '../types';

export interface AskContext {
  tasks: Task[];
  categories: Category[];
}

/** Keyword search over tasks (title, notes, link). Done items rank lower. */
export function searchTasks(query: string, tasks: Task[], categories: Category[], limit = 12): Hit[] {
  const ts = terms(query);
  if (!ts.length) return [];
  const name = new Map(categories.map((c) => [c.id, c.name] as [string, string]));
  const out: Hit[] = [];
  for (const t of tasks) {
    const title = (t.title || '').toLowerCase();
    const body = `${t.description || ''} ${t.link || ''}`.toLowerCase();
    const cat = (name.get(t.categoryId) || '').toLowerCase();
    let score = 0;
    for (const w of ts) {
      if (title.includes(w)) score += 4;
      else if (body.includes(w)) score += 2;
      else if (cat === w) score += 1;
    }
    if (!score) continue;
    if (t.completed) score -= 1;
    const when = t.dueDate ? `due ${t.dueDate}${t.dueTime ? ' ' + t.dueTime : ''}` : t.missedFrom ? `missed ${t.missedFrom}, back in backlog` : 'no date';
    out.push({
      pageId: 'cat:' + t.categoryId,
      pageTitle: name.get(t.categoryId) || 'Task',
      kind: 'task',
      itemId: t.id,
      itemTitle: t.title,
      snippet: `${t.completed ? 'Done' : 'Open'} · ${when}${t.description ? ' · ' + t.description.replace(/\s+/g, ' ').slice(0, 300) : ''}`,
      score,
    });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, limit);
}

/**
 * Answers a question from the user's project pages.
 * Retrieval is local (keyword search). Only the top snippets and page outlines go to the model.
 */
export interface ProjectAnswer {
  answer: string;
  sources: Hit[];
}

const SYSTEM = `You answer questions about the user's own project pages (notes, checklists, documents) and tasks in a planner app. Today is ${new Date().toISOString().slice(0, 10)}.
Use ONLY the numbered excerpts and page outlines given. If they do not contain the answer, say so plainly in one sentence and suggest which page or document might hold it.
Be short and direct: a few sentences or a short bulleted list. Plain English. No preamble.
Return JSON: {"answer": string, "used": number[]} where "used" lists the excerpt numbers you relied on.`;

/** True when a prompt is a question about project content rather than a planning request. */
export function isProjectQuestion(prompt: string, pages: ProjectPage[]): boolean {
  const p = prompt.toLowerCase();
  if (/\b(add|create|schedule|move|reschedule|delete|remove|plan my|remind me)\b/.test(p)) return false;
  const mentionsStore = /\b(projects?|pages?|notes?|docs?|documents?|files?|folders?|slides?|readings?|pdf|tasks?|todos?|deadlines?|backlog)\b/.test(p);
  const asks = /^(what|which|who|where|when|how|why|find|search|look up|show|summari[sz]e|list|is there|do i have|did i)\b/.test(p.trim()) || /\?\s*$/.test(p);
  const namesPage = pages.some((pg) => pg.title.length > 2 && new RegExp(`\\b${pg.title.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(p));
  return asks && (mentionsStore || namesPage);
}

const clean = (t: string) => {
  const s = (t || '').trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  const a = s.indexOf('{');
  const b = s.lastIndexOf('}');
  return a >= 0 && b > a ? s.slice(a, b + 1) : s;
};

export async function askProjects(question: string, ctx?: AskContext): Promise<ProjectAnswer> {
  const pages = loadPages();
  const taskHits = ctx ? searchTasks(question, ctx.tasks, ctx.categories, 8) : [];
  if (!pages.length && !taskHits.length) return { answer: 'Nothing in your notes or tasks matches that.', sources: [] };
  const hits = [...(await searchPages(question, pages, 8)), ...taskHits].sort((a, b) => b.score - a.score).slice(0, 12);
  const lower = question.toLowerCase();
  const named = pages.filter((pg) => pg.title.length > 2 && lower.includes(pg.title.toLowerCase()));
  const outlines = (named.length ? named : pages.slice(0, 15)).map(pageOutline).join('\n\n');
  if (!hits.length && !named.length) return { answer: 'Nothing in your notes or tasks matches that. Try other words.', sources: [] };

  const key = getAgentApiKey();
  if (!key) {
    // No key: return the matches themselves.
    return { answer: hits.length ? 'Best matches (no API key set, so no summary):' : 'No matching text found.', sources: hits.slice(0, 6) };
  }
  const excerpts = hits.map((h, i) => `[${i + 1}] ${h.pageTitle} › ${h.itemTitle} (${h.kind})\n${h.snippet.slice(0, 900)}`).join('\n\n');
  const user = `Question: ${question}\n\nPage outlines:\n${outlines}\n\nExcerpts:\n${excerpts || '(none)'}`;
  const turns = [{ role: 'user' as const, content: user }];
  let text = '';
  if (isClaudeKey(key)) text = await claudeText(key, SYSTEM, turns, { maxTokens: 1200 });
  else {
    try {
      const ai = new GoogleGenAI({ apiKey: key, httpOptions: { baseUrl: 'https://generativelanguage.googleapis.com' } });
      const r = await ai.models.generateContent({ model: AGENT_MODEL_NAME, contents: user, config: { systemInstruction: SYSTEM, responseMimeType: 'application/json' } });
      text = r.text || '';
    } catch (e: any) {
      const backup = getClaudeBackupKey();
      if (!backup) throw new Error(friendlyGeminiError(e));
      text = await claudeText(backup, SYSTEM, turns, { maxTokens: 1200 });
    }
  }
  let p: any;
  try {
    p = JSON.parse(clean(text));
  } catch {
    return { answer: text.slice(0, 1200) || 'The answer was unreadable. Try again.', sources: hits.slice(0, 3) };
  }
  const used: number[] = Array.isArray(p?.used) ? p.used.map(Number).filter((n: number) => n >= 1 && n <= hits.length) : [];
  const seen = new Set<string>();
  const sources = used
    .map((n) => hits[n - 1])
    .filter((h) => {
      const k = h.pageId + (h.itemId || h.kind);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  return { answer: String(p?.answer || '').trim() || 'No answer.', sources };
}
