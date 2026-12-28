import React, { useEffect, useMemo, useState } from 'react';
import { X, ChevronLeft } from '../lib/icons';
import { MIND_GRADIENT, MIND_STOPS } from '../lib/mindGame';

export const DAS_KEY = 'tempo_mind_das_v1';
const CHANGED = 'tempo-notes-changed';

const THEMES = ['Approval', 'Perfectionism', 'Achievement', 'Love and dependence', 'Control', 'Pessimism'] as const;
// 4 statements per theme. Agreeing with a statement scores higher (1 = strongly disagree, 5 = strongly agree).
const ITEMS: { t: number; q: string }[] = [
  { t: 0, q: 'If someone I respect criticizes me, it means I did something wrong.' },
  { t: 0, q: 'I need other people’s approval to feel good about myself.' },
  { t: 0, q: 'If a person disagrees with me, they probably do not like me.' },
  { t: 0, q: 'I cannot be happy unless most people think well of me.' },
  { t: 1, q: 'If I am not doing something really well, it is not worth doing.' },
  { t: 1, q: 'Making a mistake shows that I am not good enough.' },
  { t: 1, q: 'I should never need to ask for help.' },
  { t: 1, q: 'Even small errors in my work are unacceptable.' },
  { t: 2, q: 'My value as a person depends on what I achieve.' },
  { t: 2, q: 'If I fail at an important goal, I am a failure.' },
  { t: 2, q: 'Without success, I would have nothing to be proud of.' },
  { t: 2, q: 'I must always be productive, or I am wasting my life.' },
  { t: 3, q: 'Being alone means being unhappy.' },
  { t: 3, q: 'If someone I care about rejects me, I cannot be happy.' },
  { t: 3, q: 'I need a partner to feel complete.' },
  { t: 3, q: 'If I am not loved, my life has little meaning.' },
  { t: 4, q: 'I should be able to control my feelings at all times.' },
  { t: 4, q: 'Feeling anxious or sad means I am weak.' },
  { t: 4, q: 'I must be certain before I take an important decision.' },
  { t: 4, q: 'People should treat me fairly, and it is unbearable when they do not.' },
  { t: 5, q: 'If something can go wrong, it probably will.' },
  { t: 5, q: 'My problems are too big to change.' },
  { t: 5, q: 'I cannot change how I think or behave. It is just how I am.' },
  { t: 5, q: 'If I take a risk and it fails, the consequences will be catastrophic.' },
];
const SCALE = ['Strongly disagree', 'Disagree', 'Neutral', 'Agree', 'Strongly agree'];

interface Result {
  id: string;
  date: string;
  total: number; // 24-120
  themes: number[]; // average per theme, 1-5 (one decimal)
}

const load = (): Result[] => {
  try {
    const v = JSON.parse(localStorage.getItem(DAS_KEY) || '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
};

/** Self-report check of rigid beliefs (approval, perfectionism, achievement, love, control, pessimism). Not a diagnosis. */
export const DysfunctionalAttitudes: React.FC = () => {
  const [results, setResults] = useState<Result[]>(load);
  const [open, setOpen] = useState(false);
  const [ans, setAns] = useState<number[]>(() => Array(ITEMS.length).fill(0));

  useEffect(() => {
    const f = () => setResults(load());
    window.addEventListener(CHANGED, f);
    return () => window.removeEventListener(CHANGED, f);
  }, []);

  const [idx, setIdx] = useState(0);
  const [finished, setFinished] = useState<Result | null>(null);

  // Escape closes the test
  useEffect(() => {
    if (!open) return;
    const f = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', f);
    return () => window.removeEventListener('keydown', f);
  }, [open]);

  const finish = (answers: number[]) => {
    const themes = THEMES.map((_, ti) => {
      const v = ITEMS.map((it, i) => (it.t === ti ? answers[i] : 0)).filter(Boolean);
      return Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10;
    });
    const r: Result = { id: 'd_' + Date.now().toString(36), date: new Date().toISOString().slice(0, 10), total: answers.reduce((a, b) => a + b, 0), themes };
    const next = [r, ...results];
    setResults(next);
    try {
      localStorage.setItem(DAS_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
    window.dispatchEvent(new Event(CHANGED));
    setFinished(r);
  };

  const answer = (v: number) => {
    const next = ans.map((a, j) => (j === idx ? v : a));
    setAns(next);
    if (idx === ITEMS.length - 1) {
      window.setTimeout(() => finish(next), 180);
    } else {
      window.setTimeout(() => setIdx((i) => Math.min(ITEMS.length - 1, i + 1)), 160);
    }
  };

  const begin = () => {
    setAns(Array(ITEMS.length).fill(0));
    setIdx(0);
    setFinished(null);
    setOpen(true);
  };
  const close = () => {
    setOpen(false);
    setFinished(null);
  };

  // low score = flexible (green), high score = rigid (pink)
  const tone = (_avg: number) => MIND_STOPS[0];

  const last = results[0];
  const chart = useMemo(() => [...results].reverse().slice(-12), [results]);

  return (
    <div className="apple-panel rounded-[22px] p-5 space-y-4">
      <div className="flex items-center justify-between gap-3">
        <span />
        <button type="button" onClick={begin} className="px-4 py-1.5 rounded-full text-white text-xs font-semibold cursor-pointer" style={{ background: MIND_GRADIENT }}>
          Take the test
        </button>
      </div>

      {last ? (
        <div className="space-y-3">
          <div className="flex items-end gap-3">
            <div className="text-3xl font-bold tracking-tight text-[#1C1C1E] dark:text-[#F5F5F7] leading-none">{last.total}</div>
            <div className="text-xs text-[#6E6E73] dark:text-[#A1A1A6] pb-0.5">/ 120 · {last.date} · lower is more flexible</div>
          </div>
          <div className="space-y-1.5 max-w-md">
            {THEMES.map((t, i) => (
              <div key={t} className="flex items-center gap-3 text-xs">
                <span className="w-36 shrink-0 text-[#6E6E73] dark:text-[#A1A1A6]">{t}</span>
                <div className="flex-1 h-1.5 rounded-full bg-black/[0.06] dark:bg-white/10 overflow-hidden">
                  <div className="h-full rounded-full transition-all duration-700" style={{ width: `${((last.themes[i] - 1) / 4) * 100}%`, backgroundColor: tone(last.themes[i]) }} />
                </div>
                <span className="w-7 text-right font-mono text-[#1C1C1E] dark:text-[#F5F5F7]">{last.themes[i].toFixed(1)}</span>
              </div>
            ))}
          </div>
          {chart.length > 1 && (
            <svg viewBox="0 0 300 70" className="w-full max-w-md h-auto">
              <path
                d={chart.map((r, i) => `${i ? 'L' : 'M'}${10 + (i * 280) / (chart.length - 1)},${60 - ((r.total - 24) / 96) * 50}`).join(' ')}
                fill="none"
                stroke="#EC4899"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              {chart.map((r, i) => (
                <circle key={r.id} cx={10 + (i * 280) / (chart.length - 1)} cy={60 - ((r.total - 24) / 96) * 50} r="3" fill="#EC4899">
                  <title>{`${r.date}: ${r.total}`}</title>
                </circle>
              ))}
            </svg>
          )}
        </div>
      ) : (
        <p className="text-xs text-[#6E6E73] dark:text-[#A1A1A6]">No results yet.</p>
      )}

      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/30 backdrop-blur-[2px]" onClick={close}>
          <div className="apple-panel rounded-[26px] w-full max-w-xl p-7 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-5">
              <button
                type="button"
                aria-label="Back"
                disabled={idx === 0 || !!finished}
                onClick={() => setIdx((i) => Math.max(0, i - 1))}
                className="p-1.5 rounded-full text-[#6E6E73] disabled:opacity-0 cursor-pointer"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <span className="text-xs text-[#8E8E93]">{finished ? 'Result' : `${idx + 1} / ${ITEMS.length}`}</span>
              <button type="button" aria-label="Close" onClick={close} className="p-1.5 rounded-full text-[#6E6E73] cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="h-1.5 rounded-full bg-black/[0.07] dark:bg-white/10 overflow-hidden mb-7">
              <div className="h-full rounded-full transition-all duration-300" style={{ width: `${finished ? 100 : (idx / ITEMS.length) * 100}%`, background: MIND_GRADIENT }} />
            </div>

            {!finished ? (
              <div key={idx} className="animate-fadeIn">
                <p className="text-[11px] font-semibold mb-2" style={{ color: MIND_STOPS[0] }}>
                  {THEMES[ITEMS[idx].t]}
                </p>
                <p className="text-xl font-semibold leading-snug text-[#1C1C1E] dark:text-[#F5F5F7] min-h-[84px]">{ITEMS[idx].q}</p>
                <div className="mt-6 space-y-2">
                  {SCALE.map((l, v) => (
                    <button
                      key={l}
                      type="button"
                      onClick={() => answer(v + 1)}
                      className={`w-full text-left px-4 py-3 rounded-2xl text-sm font-medium transition cursor-pointer active:scale-[0.99] ${
                        ans[idx] === v + 1 ? 'text-white' : 'bg-black/[0.04] dark:bg-white/[0.07] text-[#1C1C1E] dark:text-[#F5F5F7] hover:bg-black/[0.07] dark:hover:bg-white/[0.12]'
                      }`}
                      style={ans[idx] === v + 1 ? { background: MIND_GRADIENT } : undefined}
                    >
                      {l}
                    </button>
                  ))}
                </div>
                <p className="mt-5 text-[11px] text-[#8E8E93]">A self-check, not a diagnosis. Answer how you think most of the time.</p>
              </div>
            ) : (
              <div className="animate-fadeIn space-y-4">
                <div className="flex items-end gap-3">
                  <div className="text-5xl font-bold tracking-tight text-[#1C1C1E] dark:text-[#F5F5F7] leading-none">{finished.total}</div>
                  <div className="text-xs text-[#6E6E73] pb-1">/ 120 · lower is more flexible</div>
                </div>
                <div className="space-y-2.5">
                  {THEMES.map((t, i) => (
                    <div key={t} className="flex items-center gap-3 text-xs">
                      <span className="w-36 shrink-0 text-[#6E6E73] dark:text-[#A1A1A6]">{t}</span>
                      <div className="flex-1 h-2 rounded-full bg-black/[0.06] dark:bg-white/10 overflow-hidden">
                        <div className="h-full rounded-full" style={{ width: `${((finished.themes[i] - 1) / 4) * 100}%`, backgroundColor: tone(finished.themes[i]) }} />
                      </div>
                      <span className="w-7 text-right font-mono">{finished.themes[i].toFixed(1)}</span>
                    </div>
                  ))}
                </div>
                <p className="text-sm text-[#1C1C1E] dark:text-[#F5F5F7]">
                  Highest: <b>{THEMES[finished.themes.indexOf(Math.max(...finished.themes))]}</b>. Pick a thought from that theme and run it through Automatic thoughts.
                </p>
                <p className="text-xs font-semibold text-pink-500">+30 points</p>
                <button type="button" onClick={close} className="px-5 py-2 rounded-full text-white text-sm font-semibold cursor-pointer" style={{ background: MIND_GRADIENT }}>
                  Done
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
