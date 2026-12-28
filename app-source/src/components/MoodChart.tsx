import React, { useMemo, useState } from 'react';
import { useToday } from '../lib/useToday';
import { formatLocalDate } from '../lib/streak';
import { dayValue, moodColor, moodNowOn, useMood } from '../lib/moodScale';
import { useMindTags } from '../lib/mindTags';

/** Mood over 30 / 90 days: the line is each day's average, small dots are single check-ins. Click a tag to filter. */
export const MoodChart: React.FC = () => {
  const s = useMood();
  const today = useToday();
  const { tags } = useMindTags();
  const [span, setSpan] = useState<30 | 90>(30);
  const [tag, setTag] = useState<string | null>(null);
  const days = useMemo(() => {
    const out: string[] = [];
    const d = new Date(today + 'T12:00:00');
    d.setDate(d.getDate() - (span - 1));
    for (let i = 0; i < span; i++) {
      out.push(formatLocalDate(d));
      d.setDate(d.getDate() + 1);
    }
    return out;
  }, [today, span]);

  const W = 760;
  const H = 170;
  const L = 22;
  const B = 22;
  const x = (i: number) => L + (i / Math.max(1, days.length - 1)) * (W - L - 8);
  const y = (v: number) => 8 + ((10 - v) / 9) * (H - B - 8);
  const dayPts = days.map((d, i) => {
    const v = dayValue(s, d);
    return v != null ? ([x(i), y(v), v] as [number, number, number]) : null;
  }).filter(Boolean) as [number, number, number][];
  const nowPts = days.flatMap((d, i) =>
    moodNowOn(s, d).map((m) => ({ p: [x(i), y(m.v), m.v] as [number, number, number], hit: !tag || (m.tags || []).includes(tag) }))
  );
  const path = dayPts.map((p, k) => `${k ? 'L' : 'M'}${p[0]},${p[1]}`).join(' ');
  const area = dayPts.length > 1 ? `${path} L${dayPts[dayPts.length - 1][0]},${y(1)} L${dayPts[0][0]},${y(1)} Z` : '';
  const vals = dayPts.map((p) => p[2]);
  const avg = vals.length ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10 : null;
  const usedTags = tags.filter((t) => s.now.some((m) => (m.tags || []).includes(t.id)));
  const tagAvg = (id: string) => {
    const xs = s.now.filter((m) => days.includes(formatLocalDate(new Date(m.at))) && (m.tags || []).includes(id));
    return xs.length ? Math.round((xs.reduce((a, m) => a + m.v, 0) / xs.length) * 10) / 10 : null;
  };

  return (
    <section>
      <div className="flex items-baseline gap-3 mb-2">
        <span className="text-[16px] font-semibold text-[var(--text-primary)]">Mood</span>
        {avg != null && (
          <span className="text-[13px] text-[#8E8E93] tabular-nums">
            average <b style={{ color: moodColor(avg) }}>{avg}</b>
          </span>
        )}
        <span className="ml-auto flex gap-3 text-[13px]">
          {[30, 90].map((n) => (
            <button key={n} type="button" onClick={() => setSpan(n as 30 | 90)} className={`cursor-pointer ${span === n ? 'font-bold text-[var(--text-primary)]' : 'text-[#8E8E93]'}`}>
              {n} days
            </button>
          ))}
        </span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto">
        <defs>
          <linearGradient id="moodFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={moodColor(10, 0.28)} />
            <stop offset="100%" stopColor={moodColor(1, 0.06)} />
          </linearGradient>
        </defs>
        {[1, 5, 10].map((v) => (
          <text key={v} x={L - 6} y={y(v) + 4} textAnchor="end" fontSize={10} fill="#AEAEB2">
            {v}
          </text>
        ))}
        {area && <path d={area} fill="url(#moodFill)" />}
        {nowPts.map((n, k) => (
          <circle key={'n' + k} cx={n.p[0]} cy={n.p[1]} r={n.hit && tag ? 4 : 2.6} fill={moodColor(n.p[2])} opacity={n.hit ? (tag ? 0.9 : 0.4) : 0.1} />
        ))}
        {dayPts.length > 1 && <path d={path} fill="none" stroke={moodColor(6, 0.8)} strokeWidth={1.8} strokeLinejoin="round" strokeLinecap="round" />}
        {!tag && dayPts.map((p, k) => <circle key={'d' + k} cx={p[0]} cy={p[1]} r={3.6} fill={moodColor(p[2])} />)}
        {days.map((d, i) =>
          (i % (span === 30 ? 7 : 21) === 0 && days.length - 1 - i > (span === 30 ? 3 : 10)) || i === days.length - 1 ? (
            <text key={d} x={x(i)} y={H - 4} textAnchor="middle" fontSize={10} fill="#AEAEB2">
              {new Date(d + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}
            </text>
          ) : null
        )}
      </svg>
      {usedTags.length > 0 && (
        <div className="flex flex-wrap gap-x-4 gap-y-1 mt-1 text-[12px]">
          {usedTags.map((t) => {
            const a = tagAvg(t.id);
            return (
              <button key={t.id} type="button" onClick={() => setTag(tag === t.id ? null : t.id)} className={`cursor-pointer ${tag === t.id ? 'font-bold text-[var(--text-primary)]' : 'text-[#8E8E93] hover:text-[var(--text-primary)]'}`}>
                <span style={{ color: t.color }}>●</span> {t.name}
                {a != null && <span className="tabular-nums ml-1" style={{ color: moodColor(a) }}>{a}</span>}
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
};
