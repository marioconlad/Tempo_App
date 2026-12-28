/**
 * Safe client-side storage for the Gemini API key.
 * Stored strictly in localStorage under 'tempo_agent_key'.
 * Never logged to console, never sent in backups/exports, never hardcoded.
 */

const STORAGE_KEY = 'tempo_agent_key';

const CLAUDE_KEY = 'tempo_agent_key_claude';

/** The key shown in the first Settings field (Gemini, or a Claude key pasted there). */
export function getMainKey(): string {
  try {
    return (localStorage.getItem(STORAGE_KEY) || '').trim();
  } catch {
    return '';
  }
}

/** Optional Claude key used as a backup when Gemini fails. */
export function getClaudeBackupKey(): string {
  try {
    return (localStorage.getItem(CLAUDE_KEY) || '').trim();
  } catch {
    return '';
  }
}

export function setClaudeBackupKey(key: string): void {
  try {
    const t = (key || '').trim();
    if (t) localStorage.setItem(CLAUDE_KEY, t);
    else localStorage.removeItem(CLAUDE_KEY);
  } catch {
    // ignore
  }
}

/** The key the agent runs on: the main key, or the Claude key when no main key is set. */
export function getAgentApiKey(): string {
  return getMainKey() || getClaudeBackupKey();
}

export function setAgentApiKey(key: string): void {
  try {
    const trimmed = (key || '').trim();
    if (trimmed) {
      localStorage.setItem(STORAGE_KEY, trimmed);
    } else {
      localStorage.removeItem(STORAGE_KEY);
    }
  } catch (err) {
    console.error('Failed to save API key to local storage.');
  }
}

export function clearAgentApiKey(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem(CLAUDE_KEY);
  } catch {
    // ignore
  }
}

export function hasAgentApiKey(): boolean {
  return Boolean(getAgentApiKey());
}
