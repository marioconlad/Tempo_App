/**
 * Claude (Anthropic API) client for the agent. Used when:
 *  - the main key in Settings is a Claude key (starts with sk-ant-), or
 *  - a Claude key is saved as the backup key and Gemini fails (overloaded, quota, error).
 * Called directly from the app with the user's own key. Nothing goes through a server of ours.
 */
export const CLAUDE_MODEL = 'claude-sonnet-5-5';

export const isClaudeKey = (k: string): boolean => /^sk-ant-/i.test((k || '').trim());

export interface Turn {
  role: 'user' | 'assistant';
  content: string | any[];
}

/** Keep only the JSON object if the model wrapped it in text or code fences. */
function jsonSlice(raw: string): string {
  const t = (raw || '').trim();
  const a = t.indexOf('{');
  const b = t.lastIndexOf('}');
  return a >= 0 && b > a ? t.slice(a, b + 1) : t;
}

export const friendlyClaudeError = (status: number, body: string): string => {
  if (status === 401) return 'Claude rejected the API key. Check the key in Settings.';
  if (/credit balance/i.test(body)) return 'Claude: the credit balance is too low. Add credit at console.anthropic.com (Billing).';
  if (status === 429) return 'Claude is rate limiting requests. Wait a minute and try again.';
  if (status === 529 || status === 503) return 'Claude is overloaded right now. Try again in a minute.';
  if (status === 404) return `Claude model "${CLAUDE_MODEL}" was not found for this key.`;
  return `Claude error ${status}: ${body.slice(0, 200)}`;
};

export async function claudeText(
  apiKey: string,
  system: string,
  turns: Turn[],
  opts: { temperature?: number; maxTokens?: number } = {}
): Promise<string> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 150000);
  let res: Response;
  try {
    res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      signal: ctrl.signal,
      headers: {
        'content-type': 'application/json',
        'x-api-key': apiKey.trim(),
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({
        model: CLAUDE_MODEL,
        max_tokens: opts.maxTokens ?? 8192,
        system: system + '\n\nReturn one valid JSON object only. No text before or after it.',
        messages: turns,
      }),
    });
  } catch (e: any) {
    throw new Error(e?.name === 'AbortError' ? 'Claude took too long to answer.' : 'Could not reach Claude (network error).');
  } finally {
    clearTimeout(timer);
  }
  const bodyText = await res.text();
  if (!res.ok) throw new Error(friendlyClaudeError(res.status, bodyText));
  let data: any;
  try {
    data = JSON.parse(bodyText);
  } catch {
    throw new Error('Claude returned an unreadable answer.');
  }
  const text = (data?.content || [])
    .filter((b: any) => b?.type === 'text')
    .map((b: any) => b.text)
    .join('');
  return jsonSlice(text);
}
