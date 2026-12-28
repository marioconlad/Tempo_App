import { busyForAgent } from '../lib/appleCalendar';
import { GoogleGenAI } from '@google/genai';
import { AGENT_SYSTEM_PROMPT } from './agentPrompt';
import { AppSnapshot } from './snapshot';
import { energyToday } from '../lib/moodScale';
import {
  AgentPlanOutput,
  PlanValidationResult,
  validatePlan,
  PlanOptions,
} from './validator';
import { appendAgentLog, AgentLogEntry } from './log';
import { claudeText, isClaudeKey, Turn } from './llm';
import { getClaudeBackupKey } from './apiKey';

/**
 * Fast, low-cost Gemini Flash-class model.
 * Maintained in this single constant so it can easily be changed or updated.
 */
export const AGENT_MODEL_NAME = 'gemini-3.8-flash';

/** Used in order when the primary model errors (e.g. 503 overloaded). */
export const AGENT_MODEL_FALLBACKS = ['gemini-3.6-flash', 'gemini-3.5-flash-lite'];
export const modelForErrorCount = (n: number) =>
  n <= 0 ? AGENT_MODEL_NAME : AGENT_MODEL_FALLBACKS[Math.min(n, AGENT_MODEL_FALLBACKS.length) - 1];

/** True for a Gemini 429 that says the daily free-tier quota of this model is used up. */
export const isDailyQuota = (err: any): boolean => {
  const m = String(err?.message || err || '');
  return /RESOURCE_EXHAUSTED|"code":\s*429|\b429\b/.test(m) && /PerDay|per day/i.test(m);
};

/** Short, readable error text instead of the raw Google JSON. */
const friendlyGeminiErrorBase = (err: any): string => {
  const m = String(err?.message || err || '');
  if (/^(Claude|Could not reach Claude|An API key)/.test(m)) return m;
  if (isDailyQuota(err)) {
    return 'Gemini daily free quota is used up (20 requests per model per day). It resets after about a day. To continue now: add another API key from a different Google AI Studio project in Settings, or enable billing.';
  }
  if (/RESOURCE_EXHAUSTED|\b429\b/.test(m)) return 'Gemini is rate limiting requests. Wait a minute and try again.';
  if (/\b503\b|UNAVAILABLE|overloaded/i.test(m)) return 'Gemini is overloaded right now. Try again in a minute.';
  return m;
};

export const friendlyGeminiError = (err: any): string => {
  const msg = friendlyGeminiErrorBase(err);
  const geminiProblem = /^Gemini/.test(msg);
  // Tell the user why Claude did not take over
  return geminiProblem && !getClaudeBackupKey()
    ? msg + ' No Claude backup key is saved. Add one in Settings (second field) or paste a Claude key as the main key, and the agent switches to Claude.'
    : msg;
};

export interface PlannerRunResult {
  runId: string;
  plan: AgentPlanOutput;
  validation: PlanValidationResult;
  attempts: number;
  logEntry: AgentLogEntry;
}

function cleanJsonText(raw: string): string {
  let cleaned = (raw || '').trim();
  if (cleaned.startsWith('```')) {
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
  }
  return cleaned;
}

/**
 * Generates an agent plan, executes up to 3 validation-and-retry attempts,
 * and records the audit log without exposing snapshot data or API key.
 */
export async function generateAgentPlan(
  request: string,
  snapshot: AppSnapshot,
  apiKey: string,
  options?: PlanOptions
): Promise<PlannerRunResult> {
  const trimmedKey = (apiKey || '').trim();
  if (!trimmedKey) {
    throw new Error('An API key (Gemini or Claude) is required. Please set it in Settings.');
  }
  const primaryClaude = isClaudeKey(trimmedKey);
  const claudeBackup = primaryClaude ? '' : getClaudeBackupKey();
  let usedBackup = false;

  // Call Google directly (the user's own key, client-side). Explicit base URL so no proxy is used.
  const ai = primaryClaude
    ? null
    : new GoogleGenAI({
        apiKey: trimmedKey,
        httpOptions: { baseUrl: 'https://generativelanguage.googleapis.com' },
      });
  const runId = 'run_' + Date.now();

  const energy = energyToday();
  const userInitialPrompt = `today: ${JSON.stringify(snapshot.today, null, 2)}
${energy != null ? `energy_now: ${energy}/10 (the student's own rating today; fit the load to it: low → movement and light tasks first, high → hardest work first)\n` : ''}request: ${request}
${
  options?.explicitMove
    ? `explicit_move: true\ndate_reference: ${options.dateHints || ''}\nThe request names the target dates itself. Treat each named date as the exact dueDate for the items it describes, even if that is later than the current date. Do not ask for confirmation and do not return an empty changes list.\n`
    : ''
}${
  options?.backlogOrder?.length
    ? `priority_categories: ${JSON.stringify(options.priorityCategoryIds || [])}\nsport_categories: ${JSON.stringify(options.sportCategoryIds || [])}\nweekly_one_categories: ${JSON.stringify(options.weeklyOneCategoryIds || [])}\ndays_off: ${JSON.stringify(options.daysOff || [])}\ntarget_week: ${options.targetWindow ? JSON.stringify(options.targetWindow) : 'null'}\nsession_category_order: ${JSON.stringify(options.sessionCategoryOrder || [])}\nbacklog_in_order (unscheduled items, already sorted; seq 1 is picked first within each category):\n${JSON.stringify(
        options.backlogOrder.map((b) => ({
          item_id: b.id,
          categoryId: b.categoryId,
          seq: b.seq,
          title: b.title,
          ...(b.currentDate ? { current_date: b.currentDate } : {}),
          ...(b.window ? { must_be_between: [b.window.from, b.window.to] } : {}),
        })),
        null,
        2
      )}\n`
    : ''
}${
  options?.namedCategoryItems?.length
    ? `named_categories (open items of the projects the request names, in the order they are worked; "the <PROJECT> task" without a title means the FIRST item listed):\n${JSON.stringify(options.namedCategoryItems)}\n`
    : ''
}${
  options?.sportRequested
    ? `sport_requested: true (the request asks for sport items: create or move them as asked. Sport category id: ${JSON.stringify(options.sportCategoryIds?.[0] || null)}. Weekday 06:30-08:30 is the sport window: put sport there when no time is named and it is free; otherwise pick a free slot.)\n`
    : ''
}${
  options?.mindCategoryId
    ? `mind_category_id: ${JSON.stringify(options.mindCategoryId)} (for new non-sport items the request ties to Mind; sport items still go in the sport category)\n`
    : ''
}calendar_busy:
${JSON.stringify(busyForAgent(21))}
snapshot:
${JSON.stringify(
  {
    tasks: snapshot.tasks,
    categories: snapshot.categories,
    habitLogs: snapshot.habitLogs,
  },
  null,
  2
)}`;

  let lastPlan: AgentPlanOutput | null = null;
  let lastValidation: PlanValidationResult | null = null;
  let attemptsCount = 0;
  let errorCount = 0;
  const recordedFailures: string[] = [];

  // Up to 3 attempts with failure feedback
  for (let attempt = 1; attempt <= 3; attempt++) {
    attemptsCount = attempt;

    let promptContents: any;
    if (attempt === 1) {
      promptContents = userInitialPrompt;
    } else {
      promptContents = [
        { role: 'user', parts: [{ text: userInitialPrompt }] },
        { role: 'model', parts: [{ text: JSON.stringify(lastPlan) }] },
        {
          role: 'user',
          parts: [
            {
              text: `Your proposal had validation failures:\n${lastValidation?.failures
                .map((f) => `- ${f}`)
                .join(
                  '\n'
                )}\n\nPlease resolve all conflicts and return a corrected conflict-free plan following all rules. Return valid JSON only.`,
            },
          ],
        },
      ];
    }

    try {
      const turns: Turn[] =
        attempt === 1
          ? [{ role: 'user', content: userInitialPrompt }]
          : [
              { role: 'user', content: userInitialPrompt },
              { role: 'assistant', content: JSON.stringify(lastPlan) },
              {
                role: 'user',
                content: `Your proposal had validation failures:\n${lastValidation?.failures
                  .map((f) => `- ${f}`)
                  .join('\n')}\n\nPlease resolve all conflicts and return a corrected conflict-free plan following all rules. Return valid JSON only.`,
              },
            ];

      let text = '';
      if (primaryClaude) {
        text = await claudeText(trimmedKey, AGENT_SYSTEM_PROMPT, turns, { temperature: 0.2 });
      } else {
        try {
          const response = await ai!.models.generateContent({
            model: modelForErrorCount(errorCount),
            contents: promptContents,
            config: {
              systemInstruction: AGENT_SYSTEM_PROMPT,
              responseMimeType: 'application/json',
              temperature: 0.2,
            },
          });
          text = response.text || '';
        } catch (gemErr: any) {
          // Gemini is overloaded, out of quota or failing: answer with Claude if a backup key is saved
          if (!claudeBackup) throw gemErr;
          text = await claudeText(claudeBackup, AGENT_SYSTEM_PROMPT, turns, { temperature: 0.2 });
          usedBackup = true;
        }
      }
      const cleaned = cleanJsonText(text);

      let parsed: any;
      try {
        parsed = JSON.parse(cleaned);
      } catch (err: any) {
        throw new Error(
          `Model output was not valid JSON: ${err.message || 'Parse error'}. Output: ${text.slice(0, 150)}...`
        );
      }

      // Normalize plan shape
      const plan: AgentPlanOutput = {
        summary: String(parsed.summary || ''),
        schedule_today: Array.isArray(parsed.schedule_today) ? parsed.schedule_today : [],
        problems_found: Array.isArray(parsed.problems_found) ? parsed.problems_found : [],
        changes: Array.isArray(parsed.changes)
          ? parsed.changes.map((c: any) => ({
              ...c,
              // The model sometimes sends null/"" for fields it does not change; drop them so they never overwrite real values
              fields: Object.fromEntries(
                Object.entries(c?.fields || {}).filter(([, v]) => v !== null && v !== undefined && v !== '')
              ),
            }))
          : [],
        assumptions: Array.isArray(parsed.assumptions) ? parsed.assumptions : [],
        risks_and_uncertainties: Array.isArray(parsed.risks_and_uncertainties)
          ? parsed.risks_and_uncertainties
          : [],
        questions: Array.isArray(parsed.questions) ? parsed.questions : [],
      };

      // Course and backlog items are date-only: strip any clock time or duration the model added, and clear old times.
      // Skipped when the request itself names a clock time.
      const namesClock = /\b\d{1,2}[:.]\d{2}\b|\b(at|um)\s+\d{1,2}\s?(am|pm|h|uhr)?\b/i.test(request);
      if (!namesClock) {
        const dateOnlyCats = new Set([...(options?.priorityCategoryIds || []), ...(options?.weeklyOneCategoryIds || [])]);
        const backlogIds = new Set((options?.backlogOrder || []).map((b) => b.id));
        plan.changes.forEach((c: any) => {
          if (!c?.item_id || !c.fields?.dueDate) return;
          const cat = snapshot.tasks.find((t: any) => t.id === c.item_id)?.categoryId;
          if (backlogIds.has(c.item_id) || (cat && dateOnlyCats.has(cat))) {
            delete c.fields.duration;
            c.fields.dueTime = '';
          }
        });
        plan.schedule_today = [];
      }

      // Drop changes that leave an item on the date it already has (replan keeps valid dates)
      plan.changes = plan.changes.filter((c: any) => {
        if (c.op === 'add' || !c.item_id) return true;
        const orig = snapshot.tasks.find((t: any) => t.id === c.item_id);
        const keys = Object.keys(c.fields || {});
        if (!orig || keys.length === 0) return true;
        const same = keys.every((k) => {
          const nv = (c.fields as any)[k];
          const ov = (orig as any)[k];
          return (nv ?? '') === (ov ?? '');
        });
        return !same;
      });

      // Run validator in code
      const validation = validatePlan(plan, snapshot, request, options);
      lastPlan = plan;
      lastValidation = validation;

      if (!validation.isValid) {
        recordedFailures.push(...validation.failures);
      } else {
        // Passed validation completely!
        break;
      }
    } catch (err: any) {
      errorCount++;
      // Daily quota of this model is gone: move to the next model at once, without using up a validation attempt
      if (isDailyQuota(err)) {
        if (errorCount > AGENT_MODEL_FALLBACKS.length) throw new Error(friendlyGeminiError(err));
        attempt--;
        continue;
      }
      if (attempt === 3) {
        throw new Error(friendlyGeminiError(err));
      }
      // On network/transient error (503/429 overload), back off then retry
      await new Promise((r) => setTimeout(r, attempt === 1 ? 2500 : 6000));
    }
  }

  if (!lastPlan || !lastValidation) {
    throw new Error('Failed to generate a plan from the agent.');
  }

  // Create audit log entry without snapshot or API key
  const logEntry = appendAgentLog({
    timestamp: new Date().toISOString(),
    request,
    kind: request.startsWith('week_plan') ? 'week_plan' : 'plan',
    attempts: attemptsCount,
    validationFailures: Array.from(new Set(recordedFailures)),
    proposedCount: lastPlan.changes.length,
    appliedCount: 0,
    rejectedIds: [],
    ...(primaryClaude
      ? { notes: ['answered by Claude'] }
      : usedBackup
      ? { notes: ['Gemini was unavailable, answered by Claude (backup key)'] }
      : {}),
  });

  return {
    runId,
    plan: lastPlan,
    validation: lastValidation,
    attempts: attemptsCount,
    logEntry,
  };
}
