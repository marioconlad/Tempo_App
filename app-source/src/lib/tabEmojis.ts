import { useEffect, useState } from 'react';

/** Emoji per top tab. Editable (right-click or double-click a tab). Stored on this device. */
export const DEFAULT_TAB_EMOJI: Record<string, string> = {
  agent: '✨',
  kanban: '📓',
  calendar: '📅',
  projects: '🎨',
  analytics: '📊',
  wellbeing: '🧠',
};
const KEY = 'tempo_tab_emojis_v1';
const EVT = 'tempo-tab-emojis';

const load = (): Record<string, string> => {
  try {
    return { ...DEFAULT_TAB_EMOJI, ...(JSON.parse(localStorage.getItem(KEY) || '{}') || {}) };
  } catch {
    return { ...DEFAULT_TAB_EMOJI };
  }
};
export const setTabEmoji = (id: string, emoji: string) => {
  const cur = load();
  const clean = [...emoji.trim()].slice(0, 4).join('');
  cur[id] = clean || DEFAULT_TAB_EMOJI[id] || '•';
  try {
    localStorage.setItem(KEY, JSON.stringify(cur));
  } catch {
    /* ignore */
  }
  window.dispatchEvent(new Event(EVT));
};
export function useTabEmojis() {
  const [v, setV] = useState(load);
  useEffect(() => {
    const f = () => setV(load());
    window.addEventListener(EVT, f);
    return () => window.removeEventListener(EVT, f);
  }, []);
  return v;
}
