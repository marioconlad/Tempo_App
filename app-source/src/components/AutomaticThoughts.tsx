import React, { useEffect, useRef, useState } from 'react';
import { Plus, Check, Trash2, ArrowDown, Sparkles, Loader2, Wand2, Undo2 } from '../lib/icons';
import { reviewChain, ChainReview } from '../agent/thoughtCheck';
import { MIND_GRADIENT } from '../lib/mindGame';
import { TagPicker } from './TagPicker';
import { passesFilter, setEntryTags, toggleFilter, useMindTags, useTagFilter } from '../lib/mindTags';

export const ARROWS_KEY = 'tempo_mind_arrows_v1';
const CHANGED = 'tempo-notes-changed';

interface Chain {
  id: string;
  date: string;
  steps: string[]; // steps[0] = automatic thought, last = core belief
  review?: ChainReview;
  prevSteps?: string[]; // the person's own version, kept after "Use agent's version"
}

const asArr = (v: any): any[] => (Array.isArray(v) ? v : []);
const asStr = (v: any): string => (typeof v === 'string' ? v : v == null ? '' : String(v));

/** Older or partial entries get safe defaults; nothing is dropped except null junk. */
export const normalizeReview = (r: any): ChainReview | undefined => {
  if (!r || typeof r !== 'object') return undefined;
  return {
    ...r,
    steps: asArr(r.steps).map((x) => (x && typeof x === 'object' ? x : { status: 'follows' })),
    coreReached: !!r.coreReached,
    coreBelief: asStr(r.coreBelief),
    balanced: asStr(r.balanced),
    summary: asStr(r.summary),
    revised: asArr(r.revised).map(asStr).filter(Boolean),
  } as ChainReview;
};

export const normalizeChain = (c: any, i: number): Chain => {
  const legacy = c?.text || c?.thought || c?.automaticThought;
  const steps = Array.isArray(c?.steps) ? c.steps.map(asStr) : legacy ? [asStr(legacy)] : [];
  return {
    ...c,
    id: asStr(c?.id) || `a_legacy_${i}`,
    date: asStr(c?.date || c?.createdAt).slice(0, 10),
    steps,
    review: normalizeReview(c?.review),
    prevSteps: Array.isArray(c?.prevSteps) ? c.prevSteps.map(asStr) : undefined,
  };
};

const load = (): Chain[] => {
  try {
    const v = JSON.parse(localStorage.getItem(ARROWS_KEY) || '[]');
    return Array.isArray(v) ? v.filter((x) => x && typeof x === 'object').map(normalizeChain) : [];
  } catch {
    return [];
  }
};

const FIELD =
  'w-full p-3 text-sm rounded-2xl bg-white/70 dark:bg-black/20 border border-[rgba(60,60,67,0.12)] dark:border-white/10 text-[#1C1C1E] dark:text-[#F5F5F7] focus:outline-none focus:border-[#EC4899] transition';

const DOT: Record<string, string> = { follows: 'bg-[#30D158]', jump: 'bg-[#FF9F0A]', distortion: 'bg-[#FF453A]' };

const ReviewView: React.FC<{ steps: string[]; r: ChainReview; onUse: () => void }> = ({ steps, r, onUse }) => (
  <div className="space-y-2 text-xs rounded-2xl p-3.5 bg-black/[0.03] dark:bg-white/[0.04]">
    {(steps || []).map((t, i) => (
      <div key={i} className="flex gap-2 items-start">
        <span className={`mt-1 w-2 h-2 rounded-full shrink-0 ${DOT[r.steps?.[i]?.status || 'follows']}`} />
        <p className="text-[#6E6E73] dark:text-[#A1A1A6] leading-snug">
          <span className="text-[#1C1C1E] dark:text-[#F5F5F7]">{t}</span>
          {r.steps?.[i]?.distortion ? <span className="font-semibold"> · {r.steps[i].distortion}</span> : null}
          {r.steps?.[i]?.note ? ` — ${r.steps[i].note}` : ''}
        </p>
      </div>
    ))}
    {r.summary && <p className="text-[#1C1C1E] dark:text-[#F5F5F7] leading-snug pt-1">{r.summary}</p>}
    {r.coreBelief && (
      <p className="text-[#6E6E73] dark:text-[#A1A1A6]">
        {r.coreReached ? 'Core belief' : 'Not yet a core belief'}: <span className="text-[#1C1C1E] dark:text-[#F5F5F7] font-medium">{r.coreBelief}</span>
      </p>
    )}
    {r.balanced && (
      <p className="text-[#6E6E73] dark:text-[#A1A1A6]">
        Balanced version: <span className="text-[#1C1C1E] dark:text-[#F5F5F7] font-medium">{r.balanced}</span>
      </p>
    )}
    {(r.revised?.length ?? 0) > 0 && (
      <div className="pt-2 space-y-1">
        <p className="text-[#6E6E73] dark:text-[#A1A1A6]">Agent's version</p>
        {(r.revised || []).map((t, i) => (
          <React.Fragment key={i}>
            {i > 0 && <ArrowDown className="w-3 h-3 text-[#8E8E93] ml-1" />}
            <p className={`text-[#1C1C1E] dark:text-[#F5F5F7] leading-snug ${i === (r.revised?.length ?? 0) - 1 ? 'font-semibold' : ''}`}>{t}</p>
          </React.Fragment>
        ))}
        <button type="button" onClick={onUse} className="mt-2 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-white text-[11px] font-semibold cursor-pointer" style={{ background: MIND_GRADIENT }}>
          <Wand2 className="w-3.5 h-3.5" /> Use agent's version
        </button>
      </div>
    )}
  </div>
);

/**
 * Downward arrow: start from an automatic thought, ask "if that were true, what would it mean?"
 * again and again, one step lower each time, until you reach the core belief.
 */
export const AutomaticThoughts: React.FC = () => {
  const [chains, setChains] = useState<Chain[]>(load);
  const [steps, setSteps] = useState<string[]>(['']);
  const [review, setReview] = useState<ChainReview | null>(null);
  const [prevDraft, setPrevDraft] = useState<string[] | null>(null);
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [toast, setToast] = useState('');
  const inputs = useRef<(HTMLInputElement | null)[]>([]);
  const [draftTags, setDraftTags] = useState<string[]>([]);
  const { tags: allTags, map: tagMap } = useMindTags();
  const tagFilter = useTagFilter();

  // Escape clears the open draft form
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && (steps.length > 1 || steps[0])) {
        setSteps(['']);
        setReview(null);
        setPrevDraft(null);
        setDraftTags([]);
      }
    };
    window.addEventListener('keydown', f);
    return () => window.removeEventListener('keydown', f);
  }, [steps]);

  useEffect(() => {
    const f = () => setChains(load());
    window.addEventListener(CHANGED, f);
    return () => window.removeEventListener(CHANGED, f);
  }, []);

  const persist = (next: Chain[]) => {
    setChains(next);
    try {
      localStorage.setItem(ARROWS_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
    window.dispatchEvent(new Event(CHANGED));
  };

  const filled = steps.map((x) => x.trim()).filter(Boolean);

  const check = async (id: string, list: string[]) => {
    setBusy(id);
    setErr('');
    try {
      const r = normalizeReview(await reviewChain(list)) as ChainReview;
      if (id === 'draft') setReview(r);
      else persist(load().map((c) => (c.id === id ? { ...c, review: r } : c)));
    } catch (e: any) {
      setErr(e?.message || 'Check failed.');
    } finally {
      setBusy('');
    }
  };

  const addStep = () => {
    if (!steps[steps.length - 1].trim()) return;
    setSteps([...steps, '']);
    window.setTimeout(() => inputs.current[steps.length]?.focus(), 30);
  };

  const save = () => {
    if (filled.length < 1) return;
    const newId = 'a_' + Date.now().toString(36);
    if (draftTags.length) setEntryTags('chain', newId, draftTags);
    setDraftTags([]);
    persist([{ id: newId, date: new Date().toISOString().slice(0, 10), steps: filled, ...(review ? { review } : {}) }, ...chains]);
    setToast(review ? '+35 points' : '+25 points');
    window.setTimeout(() => setToast(''), 2600);
    setSteps(['']);
    setReview(null);
    setPrevDraft(null);
  };

  const useRevisedDraft = () => {
    if (!review?.revised?.length) return;
    setPrevDraft(steps);
    setSteps(review.revised);
    setReview(null);
  };
  const useRevisedSaved = (c: Chain) => {
    if (!c.review?.revised?.length) return;
    persist(chains.map((x) => (x.id === c.id ? { ...x, prevSteps: x.prevSteps || x.steps, steps: c.review!.revised, review: undefined } : x)));
  };
  const restoreSaved = (c: Chain) => persist(chains.map((x) => (x.id === c.id ? { ...x, steps: x.prevSteps || x.steps, prevSteps: undefined, review: undefined } : x)));

  const tagsOfChain = (id: string) => (tagMap['chain:' + id] || []).map((tid) => allTags.find((t) => t.id === tid)).filter(Boolean) as typeof allTags;

  const prompt = (i: number) => (i === 0 ? 'What went through your mind?' : 'If that were true, what would it mean to you?');
  const depth = Math.min(1, filled.length / 5);

  return (
    <div className="apple-panel rounded-[22px] p-5 space-y-5">
      <div className="max-w-xl space-y-2">
        {steps.map((t, i) => (
          <div key={i} className="space-y-2 animate-fadeIn">
            {i > 0 && (
              <div className="flex justify-center">
                <ArrowDown className="w-4 h-4 text-[#EC4899]" />
              </div>
            )}
            <input
              ref={(el) => {
                inputs.current[i] = el;
              }}
              value={t}
              onChange={(e) => {
                setSteps(steps.map((x, j) => (j === i ? e.target.value : x)));
                setReview(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing && i === steps.length - 1) {
                  e.preventDefault();
                  addStep();
                }
              }}
              placeholder={prompt(i)}
              className={FIELD}
            />
          </div>
        ))}

        <div className="flex items-center gap-3 pt-2">
          <div className="flex-1 h-1.5 rounded-full bg-black/[0.07] dark:bg-white/10 overflow-hidden" title="Depth">
            <div className="h-full rounded-full transition-all duration-500" style={{ width: `${Math.max(4, depth * 100)}%`, background: MIND_GRADIENT }} />
          </div>
          <button type="button" onClick={addStep} disabled={!steps[steps.length - 1].trim()} aria-label="Next step down" title="Next step down" className="p-2 rounded-full bg-black/5 dark:bg-white/10 text-[#6E6E73] disabled:opacity-40 cursor-pointer">
            <Plus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => check('draft', filled)}
            disabled={filled.length < 2 || busy !== ''}
            aria-label="Check with agent"
            title="Check the chain with the agent"
            className="p-2 rounded-full bg-[#0A84FF] text-white disabled:opacity-40 cursor-pointer"
          >
            {busy === 'draft' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
          </button>
          {prevDraft && (
            <button type="button" onClick={() => { setSteps(prevDraft); setPrevDraft(null); }} aria-label="Restore my version" title="Restore my version" className="p-2 rounded-full bg-black/5 dark:bg-white/10 text-[#6E6E73] cursor-pointer">
              <Undo2 className="w-4 h-4" />
            </button>
          )}
          <button type="button" onClick={save} disabled={filled.length < 1} aria-label="Save" title="Save" className="p-2 rounded-full text-white disabled:opacity-40 cursor-pointer" style={{ background: MIND_GRADIENT }}>
            <Check className="w-4 h-4" />
          </button>
        </div>
        <TagPicker value={draftTags} onChange={setDraftTags} />
        {toast && <p className="text-xs font-semibold text-pink-500 animate-fadeIn">{toast}</p>}
        {err && <p className="text-xs text-red-500">{err}</p>}
        {review && <ReviewView steps={filled} r={review} onUse={useRevisedDraft} />}
      </div>

      {chains.length > 0 && (
        <ul className="space-y-5 pt-4 border-t border-black/[0.06] dark:border-white/10">
          {chains.filter((c) => passesFilter(tagMap, 'chain', c.id, tagFilter)).map((c) => (
            <li key={c.id} className="group flex items-start gap-4">
              <span className="text-[11px] text-[#8E8E93] w-16 shrink-0 pt-0.5">{c.date}</span>
              <div className="flex-1 space-y-0.5 min-w-0">
                {c.steps.map((t, i) => (
                  <React.Fragment key={i}>
                    {i > 0 && <ArrowDown className="w-3.5 h-3.5 text-[#EC4899] ml-1" />}
                    <p className={`text-sm leading-snug break-words ${i === c.steps.length - 1 && c.steps.length > 1 ? 'font-semibold' : ''} text-[#1C1C1E] dark:text-[#F5F5F7]`}>{t}</p>
                  </React.Fragment>
                ))}
                {tagsOfChain(c.id).length > 0 && (
                  <div className="flex flex-wrap gap-1 pt-1">
                    {tagsOfChain(c.id).map((t) => (
                      <button key={t.id} type="button" onClick={() => toggleFilter(t.id)} className="px-2 py-0.5 rounded-full text-[10px] font-medium cursor-pointer" style={{ backgroundColor: t.color + '26', color: 'var(--text-primary)' }}>
                        {t.name}
                      </button>
                    ))}
                  </div>
                )}
                {c.prevSteps && (
                  <button type="button" onClick={() => restoreSaved(c)} className="mt-1 inline-flex items-center gap-1 text-[11px] text-[#8E8E93] hover:text-[#EC4899] cursor-pointer">
                    <Undo2 className="w-3 h-3" /> Restore my version
                  </button>
                )}
                {c.review ? (
                  <div className="pt-2">
                    <ReviewView steps={c.steps} r={c.review} onUse={() => useRevisedSaved(c)} />
                  </div>
                ) : null}
              </div>
              <button
                type="button"
                aria-label="Check with agent"
                title="Check with the agent"
                disabled={busy !== ''}
                onClick={() => check(c.id, c.steps)}
                className="opacity-0 group-hover:opacity-100 p-1 text-[#6E6E73] hover:text-[#0A84FF] cursor-pointer disabled:opacity-30"
              >
                {busy === c.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
              </button>
              <button type="button" aria-label="Delete" onClick={() => persist(chains.filter((x) => x.id !== c.id))} className="opacity-0 group-hover:opacity-100 p-1 text-[#6E6E73] hover:text-red-500 cursor-pointer">
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
