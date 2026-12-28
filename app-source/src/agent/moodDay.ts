import { GoogleGenAI } from '@google/genai';
import { claudeText, isClaudeKey } from './llm';
import { getAgentApiKey, getClaudeBackupKey } from './apiKey';
import { AGENT_MODEL_NAME } from './planner';
import type { Category, Task } from '../types';

export interface DayShape {
  line: string;
  steps: string[];
}
interface Open {
  title: string;
  category: string;
  priority?: string;
  minutes?: number;
  due?: string;
}

const SYSTEM = `You help a student and full-time worker shape his day from one number: how he rates his mood and energy right now, 1 (very low) to 10 (very high).
Match the load to the energy:
- 1–3: protect the day. Movement first (a walk outside, a swim, light sport), one small easy task at most, and an early stop. No hard thinking work.
- 4–6: steady. One medium task from the list, broken into a first small step, plus a short break or walk.
- 7–8: good. Do the most important task first, while the energy lasts.
- 9–10: peak. Go for the hardest, heaviest thing on the list (a big project, deep study) in a long focused block.
Use the real task titles given when you name work. Do not invent tasks. Keep it plain, direct, no cheerleading, no emojis.
Return JSON only: {"line":"one short sentence that frames the day","steps":["2 or 3 short concrete steps, in order"]}`;

const clean = (t: string): string => {
  const s = (t || '').trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  const a = s.indexOf('{');
  const b = s.lastIndexOf('}');
  return a >= 0 && b > a ? s.slice(a, b + 1) : s;
};

const PR: Record<string, number> = { high: 3, medium: 2, low: 1 };
export const openTasks = (tasks: Task[], categories: Category[], today: string): Open[] => {
  const cat = new Map(categories.map((c) => [c.id, c.name]));
  return tasks
    .filter((t) => !t.completed && t.itemType !== 'habit' && (!t.dueDate || t.dueDate <= today))
    .sort((a, b) => (b.dueDate === today ? 1 : 0) - (a.dueDate === today ? 1 : 0) || (PR[b.priority || ''] || 0) - (PR[a.priority || ''] || 0) || (b.duration || 0) - (a.duration || 0))
    .slice(0, 25)
    .map((t) => ({ title: t.title, category: cat.get(t.categoryId) || '', priority: t.priority, minutes: t.duration, due: t.dueDate }));
};

/** Works with no key: simple rules on the same list. */
export const localShape = (v: number, open: Open[]): DayShape => {
  const sport = open.find((t) => /sport|swim|gym|run|walk/i.test(t.category + ' ' + t.title));
  const hardest = [...open].sort((a, b) => (PR[b.priority || ''] || 0) - (PR[a.priority || ''] || 0) || (b.minutes || 0) - (a.minutes || 0))[0];
  const easiest = [...open].sort((a, b) => (a.minutes || 30) - (b.minutes || 30))[0];
  if (v <= 3)
    return {
      line: 'Low energy. Keep today light.',
      steps: [sport ? `Start with ${sport.title}.` : 'Go for a walk outside, 20 minutes.', easiest ? `If it feels okay after, one small thing: ${easiest.title}.` : 'Do one small thing, then stop.', 'Stop early tonight.'],
    };
  if (v <= 6)
    return {
      line: 'Steady energy. One solid task is enough.',
      steps: [easiest ? `Start with ${easiest.title}, just the first step.` : 'Pick one task and do the first step.', hardest && hardest !== easiest ? `Then ${hardest.title} if you still have room.` : 'Take a short walk at midday.', 'Move a bit before the evening.'],
    };
  if (v <= 8)
    return {
      line: 'Good energy. Use the morning for what matters most.',
      steps: [hardest ? `Do ${hardest.title} first.` : 'Do your most important task first.', 'Batch the small stuff after lunch.', sport ? `Keep ${sport.title} in the plan.` : 'Fit in some sport.'],
    };
  return {
    line: 'Full energy. Go for the hard thing.',
    steps: [hardest ? `Block 2–3 hours for ${hardest.title}.` : 'Block 2–3 hours for your hardest project.', 'Phone away, one thing only.', 'Sport after, to land the day.'],
  };
};

export async function shapeDay(v: number, open: Open[], when: string): Promise<DayShape> {
  const key = getAgentApiKey();
  if (!key) return localShape(v, open);
  const content = `time now: ${when}\nrating: ${v}/10\nopen tasks (today and overdue first):\n${open.map((t) => `- ${t.title}${t.category ? ` [${t.category}]` : ''}${t.priority ? `, ${t.priority}` : ''}${t.minutes ? `, ${t.minutes} min` : ''}`).join('\n') || '(none)'}`;
  const turns = [{ role: 'user' as const, content }];
  try {
    let text = '';
    if (isClaudeKey(key)) text = await claudeText(key, SYSTEM, turns, { maxTokens: 500 });
    else {
      try {
        const ai = new GoogleGenAI({ apiKey: key, httpOptions: { baseUrl: 'https://generativelanguage.googleapis.com' } });
        const r = await ai.models.generateContent({ model: AGENT_MODEL_NAME, contents: content, config: { systemInstruction: SYSTEM, responseMimeType: 'application/json' } });
        text = r.text || '';
      } catch (e) {
        const backup = getClaudeBackupKey();
        if (!backup) throw e;
        text = await claudeText(backup, SYSTEM, turns, { maxTokens: 500 });
      }
    }
    const p = JSON.parse(clean(text));
    const steps = Array.isArray(p?.steps) ? p.steps.map((x: any) => String(x).trim()).filter(Boolean).slice(0, 4) : [];
    if (!p?.line || !steps.length) return localShape(v, open);
    return { line: String(p.line), steps };
  } catch {
    return localShape(v, open);
  }
}
