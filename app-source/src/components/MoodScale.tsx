import React, { useState } from 'react';
import { ArrowRight, RotateCcw, X } from '../lib/icons';
import { useApp } from '../context/AppContext';
import { useToday } from '../lib/useToday';
import { askAgain, logMood, moodColor, moodNowOn, questionForSession, removeMoodEntry, setAdvice, setMoodEntryTags, shouldAsk, useMood } from '../lib/moodScale';
import { openTasks, shapeDay } from '../agent/moodDay';
import { TagPicker } from './TagPicker';

/** One random question per app launch, answered 1–10; the agent then shapes the day around it. */
export const MoodScale: React.FC<{ className?: string; showTags?: boolean; plain?: boolean }> = ({ className = '', showTags = true, plain = false }) => {
  const s = useMood();
  const today = useToday();
  const { tasks, categories } = useApp();
  const [busy, setBusy] = useState(false);
  const [hover, setHover] = useState<number | null>(null);
  const asking = shouldAsk(s);
  const q = questionForSession();
  const todays = moodNowOn(s, today);
  const last = todays[todays.length - 1];

  const pick = async (v: number) => {
    const at = logMood(v, q);
    setBusy(true);
    const when = new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    const shape = await shapeDay(v, openTasks(tasks, categories, today), when);
    setAdvice({ date: today, at, v, ...shape });
    setBusy(false);
  };

  if (asking) {
    return (
      <section className={className}>
        <div className={plain ? 'text-[17px] font-bold text-[var(--text-primary)] pb-2 mb-3 border-b-[1.5px] border-[var(--u2-sec)]' : 'text-[19px] font-bold text-[var(--text-primary)] mb-3'}>{plain ? "What's your energy level?" : q}</div>
        <div className={plain ? 'flex items-center justify-between' : 'flex items-center gap-1.5'} onMouseLeave={() => setHover(null)}>
          {Array.from({ length: 10 }, (_, k) => k + 1).map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => pick(v)}
              onMouseEnter={() => setHover(v)}
              aria-label={`${v} out of 10`}
              className={plain ? 'px-1 h-9 text-[26px] font-light tabular-nums cursor-pointer transition-all' : 'w-9 h-9 rounded-full text-[13px] font-semibold tabular-nums cursor-pointer transition-all'}
              style={plain ? { color: moodColor(v, hover === v ? 1 : 0.8), fontWeight: hover === v ? 600 : 300 } : { backgroundColor: moodColor(v, hover === v ? 0.55 : 0.16), color: hover === v ? '#fff' : moodColor(v, 0.95), transform: hover === v ? 'scale(1.12)' : undefined }}
            >
              {v}
            </button>
          ))}
        </div>
      </section>
    );
  }

  if (!last) return null;
  const adv = s.advice && s.advice.at === last.at ? s.advice : null;
  const time = new Date(last.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  return (
    <section className={`space-y-3 ${className}`}>
      <div className="flex items-center gap-3 group">
        <span className={plain ? 'text-[26px] font-bold tabular-nums w-9 text-center' : 'w-9 h-9 rounded-full flex items-center justify-center text-[14px] font-bold tabular-nums text-white'} style={plain ? { color: moodColor(last.v, 0.95) } : { backgroundColor: moodColor(last.v, 0.75) }}>
          {last.v}
        </span>
        <span className="text-[15px] font-semibold text-[var(--text-primary)]">{plain ? 'Energy today' : last.q || 'Mood'}</span>
        <span className="text-[12px] text-[#AEAEB2] tabular-nums">{time}</span>
        <span className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
          <button type="button" title="Ask again" onClick={askAgain} className="p-1 text-[#AEAEB2] hover:text-[var(--text-primary)] cursor-pointer">
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <button type="button" title="Remove" onClick={() => removeMoodEntry(last.at)} className="p-1 text-[#AEAEB2] hover:text-red-500 cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </span>
      </div>

      {busy && !adv && <div className="text-[13px] text-[#AEAEB2] pl-12">…</div>}
      {adv && (
        <div className="pl-12">
          <div className="text-[14px] font-semibold text-[var(--text-primary)] mb-2">{adv.line}</div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-2">
            {adv.steps.map((st, i) => (
              <React.Fragment key={i}>
                {i > 0 && <ArrowRight className="w-3.5 h-3.5 shrink-0" style={{ color: moodColor(adv.v, 0.7) }} />}
                <span className="px-3 py-1.5 rounded-lg text-[13px] text-[var(--text-primary)]" style={{ backgroundColor: moodColor(adv.v, 0.12) }}>
                  {st}
                </span>
              </React.Fragment>
            ))}
          </div>
        </div>
      )}

      {showTags && (
        <div className="pl-12">
          <TagPicker value={last.tags || []} onChange={(ids) => setMoodEntryTags(last.at, ids)} />
        </div>
      )}
    </section>
  );
};
