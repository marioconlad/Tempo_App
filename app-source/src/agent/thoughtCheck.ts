import { GoogleGenAI } from '@google/genai';
import { claudeText, isClaudeKey } from './llm';
import { getAgentApiKey, getClaudeBackupKey } from './apiKey';
import { AGENT_MODEL_NAME, friendlyGeminiError } from './planner';

export interface StepReview {
  status: 'follows' | 'jump' | 'distortion';
  distortion?: string;
  note: string;
}
export interface ChainReview {
  steps: StepReview[];
  coreReached: boolean;
  coreBelief: string;
  balanced: string;
  summary: string;
  /** The chain rewritten as a clean downward arrow, ending in the core belief */
  revised: string[];
}

const SYSTEM = `You review a "downward arrow" chain from cognitive behavioural therapy. The first step is an automatic thought. Each next step is the person's answer to "if that were true, what would it mean to me?". The last step should be a core belief about self, others or the world.
For each step decide:
- "follows": it is a plausible, honest consequence of the step before it.
- "jump": it does not follow from the step before it, or skips a step, or changes topic.
- "distortion": it follows emotionally but uses one of these thinking errors: all-or-nothing thinking, overgeneralization, mental filter, disqualifying the positive, jumping to conclusions (mind reading / fortune telling), magnification or minimization, emotional reasoning, should statements, labeling, personalization.
Also decide whether the last step is a core belief (a broad, lasting statement about the self, others or the world) or still a situational thought. If it is not, say what the next question should be in "summary".
Write a short, balanced alternative to the core belief or last step in "balanced" (one sentence, realistic, not cheerful).
Be direct, plain and brief. Notes are one short sentence each, in the language the person used. This is a thinking exercise, not a diagnosis. Do not give medical advice.
"revised" is the same chain rewritten as a clean downward arrow, in the person's own voice, first person: keep their words where they already work, fix jumps by adding or reordering a step, state what they actually feel instead of a distorted wording, and end with the core belief. 3 to 7 short steps.
Return JSON only:
{"steps":[{"status":"follows|jump|distortion","distortion":"name or empty","note":"..."}],"coreReached":true,"coreBelief":"the belief in one sentence","balanced":"...","summary":"two sentences at most","revised":["step 1","step 2"]}
"steps" must have exactly one entry per step, in order.`;

const clean = (t: string): string => {
  const s = (t || '').trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  const a = s.indexOf('{');
  const b = s.lastIndexOf('}');
  return a >= 0 && b > a ? s.slice(a, b + 1) : s;
};

export async function reviewChain(steps: string[]): Promise<ChainReview> {
  const key = getAgentApiKey();
  if (!key) throw new Error('Add an API key (Gemini or Claude) in Settings first.');
  const body = steps.map((s, i) => `${i + 1}. ${s}`).join('\n');
  const turns = [{ role: 'user' as const, content: `Chain:\n${body}` }];
  const backup = isClaudeKey(key) ? '' : getClaudeBackupKey();
  let text = '';
  if (isClaudeKey(key)) {
    text = await claudeText(key, SYSTEM, turns, { maxTokens: 2200 });
  } else {
    try {
      const ai = new GoogleGenAI({ apiKey: key, httpOptions: { baseUrl: 'https://generativelanguage.googleapis.com' } });
      const r = await ai.models.generateContent({
        model: AGENT_MODEL_NAME,
        contents: turns[0].content,
        config: { systemInstruction: SYSTEM, responseMimeType: 'application/json' },
      });
      text = r.text || '';
    } catch (e: any) {
      if (!backup) throw new Error(friendlyGeminiError(e));
      text = await claudeText(backup, SYSTEM, turns, { maxTokens: 2200 });
    }
  }
  let p: any;
  try {
    p = JSON.parse(clean(text));
  } catch {
    throw new Error('The answer was unreadable. Try again.');
  }
  const arr: any[] = Array.isArray(p?.steps) ? p.steps : [];
  return {
    steps: steps.map((_, i) => {
      const x = arr[i] || {};
      const st = x.status === 'jump' || x.status === 'distortion' ? x.status : 'follows';
      return { status: st, distortion: String(x.distortion || ''), note: String(x.note || '') };
    }),
    coreReached: !!p?.coreReached,
    coreBelief: String(p?.coreBelief || ''),
    balanced: String(p?.balanced || ''),
    summary: String(p?.summary || ''),
    revised: Array.isArray(p?.revised) ? p.revised.map((x: any) => String(x).trim()).filter(Boolean).slice(0, 8) : [],
  };
}
