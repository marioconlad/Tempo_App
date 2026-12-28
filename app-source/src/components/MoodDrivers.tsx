import React, { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowRight, ArrowUp, Undo2 } from '../lib/icons';
import { useApp } from '../context/AppContext';
import { ARROWS_KEY, normalizeChain } from './AutomaticThoughts';
import { MindTag, tagsOf, toggleFilter, useMindTags, useTagFilter } from '../lib/mindTags';

type Range = '4w' | '3m' | 'all';
type SortKey = 'name' | 'entries' | 'before' | 'after' | 'improvement' | 'distortion';
const MIN_ENTRIES = 3;

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const avg = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const r1 = (n: number | null) => (n == null ? '–' : String(Math.round(n * 10) / 10));

interface Row {
  tag: MindTag;
  entries: number;
  before: number | null;
  after: number | null;
  improvement: number | null;
  distortion: string;
  trend: 'up' | 'down' | 'flat' | null;
  enough: boolean;
  burnsAvg: number | null;
  burnsChange: number | null;
}

const readChains = () => {
  try {
    const v = JSON.parse(localStorage.getItem(ARROWS_KEY) || '[]');
    return Array.isArray(v) ? v.filter((x) => x && typeof x === 'object').map(normalizeChain) : [];
  } catch {
    return [];
  }
};

export const MoodDrivers: React.FC = () => {
  const { mentalCheckIns, burnsEntries } = useApp();
  const { tags, map, canUndo, undo } = useMindTags();
  const filter = useTagFilter();
  const [range, setRange] = useState<Range>('3m');
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'entries', dir: -1 });
  const [chains, setChains] = useState(readChains);
  const [series, setSeries] = useState<string[]>([]);

  useEffect(() => {
    const f = () => setChains(readChains());
    window.addEventListener('tempo-notes-changed', f);
    return () => window.removeEventListener('tempo-notes-changed', f);
  }, []);

  const rows = useMemo<Row[]>(() => {
    const today = new Date();
    const days = range === '4w' ? 28 : range === '3m' ? 91 : 0;
    const from = days ? iso(new Date(today.getTime() - days * 86400000)) : '';
    const prevFrom = days ? iso(new Date(today.getTime() - 2 * days * 86400000)) : '';
    const inCur = (d: string) => !days || (d >= from && d <= iso(today));
    const inPrev = (d: string) => !!days && d >= prevFrom && d < from;

    const cis = (mentalCheckIns || []).filter((c) => c && c.id);
    const brs = (burnsEntries || []).filter((b) => b && b.id);

    return tags.map((tag) => {
      const has = (kind: any, id: string) => tagsOf(map, kind, id).includes(tag.id);
      const ci = cis.filter((c) => has('checkin', c.id));
      const ch = chains.filter((c) => has('chain', c.id));
      const br = brs.filter((b) => has('burns', b.id));
      const ciCur = ci.filter((c) => inCur(c.date));
      const entries = ciCur.length + ch.filter((c) => inCur(c.date)).length + br.filter((b) => inCur(b.date)).length;

      const imp = (list: typeof ci) => list.filter((c) => c.voteBefore != null && c.voteAfter != null).map((c) => (c.voteBefore as number) - (c.voteAfter as number));
      const before = avg(ciCur.filter((c) => c.voteBefore != null).map((c) => c.voteBefore as number));
      const after = avg(ciCur.filter((c) => c.voteAfter != null).map((c) => c.voteAfter as number));
      const improvement = avg(imp(ciCur));
      const prevImp = avg(imp(ci.filter((c) => inPrev(c.date))));
      let trend: Row['trend'] = null;
      if (improvement != null && prevImp != null) trend = improvement > prevImp + 2 ? 'up' : improvement < prevImp - 2 ? 'down' : 'flat';

      const counts = new Map<string, number>();
      ciCur.forEach((c) => [c.distortion1, c.distortion2, c.distortion3].forEach((d) => d && counts.set(d, (counts.get(d) || 0) + 1)));
      ch.filter((c) => inCur(c.date)).forEach((c) =>
        (c.review?.steps || []).forEach((s: any) => s?.distortion && counts.set(s.distortion, (counts.get(s.distortion) || 0) + 1))
      );
      const distortion = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || '–';

      const brSorted = [...br].sort((a, b) => a.date.localeCompare(b.date));
      const brCur = brSorted.filter((b) => inCur(b.date));
      const burnsAvg = avg(brCur.map((b) => b.totalScore));
      const burnsChange = brSorted.length >= 2 ? brSorted[brSorted.length - 1].totalScore - brSorted[brSorted.length - 2].totalScore : null;

      return { tag, entries, before, after, improvement, distortion, trend, enough: entries >= MIN_ENTRIES, burnsAvg, burnsChange };
    });
  }, [tags, map, mentalCheckIns, burnsEntries, chains, range]);

  const sorted = useMemo(() => {
    const val = (r: Row): number | string => {
      switch (sort.key) {
        case 'name': return r.tag.name.toLowerCase();
        case 'entries': return r.entries;
        case 'before': return r.enough ? r.before ?? -1 : -1;
        case 'after': return r.enough ? r.after ?? -1 : -1;
        case 'improvement': return r.enough ? r.improvement ?? -999 : -999;
        case 'distortion': return r.distortion;
      }
    };
    return [...rows].sort((a, b) => {
      const x = val(a), y = val(b);
      return (x < y ? -1 : x > y ? 1 : 0) * sort.dir;
    });
  }, [rows, sort]);

  const shown = filter.length ? sorted.filter((r) => filter.includes(r.tag.id)) : sorted;
  const withData = rows.filter((r) => r.entries > 0);
  const chartRows = (filter.length ? rows.filter((r) => filter.includes(r.tag.id)) : rows).filter((r) => r.entries > 0);

  // weekly series for up to 3 tags (selected filter, else chosen chips)
  const seriesIds = (filter.length ? filter : series).slice(0, 3);
  const weekly = useMemo(() => {
    if (!seriesIds.length) return null;
    const cis = (mentalCheckIns || []).filter((c) => c && c.date);
    const weeks: string[] = [];
    const n = range === '4w' ? 4 : range === '3m' ? 13 : 26;
    const monday = (d: Date) => {
      const x = new Date(d);
      x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
      return iso(x);
    };
    const nowMon = new Date(monday(new Date()) + 'T12:00:00');
    for (let i = n - 1; i >= 0; i--) {
      const d = new Date(nowMon);
      d.setDate(d.getDate() - i * 7);
      weeks.push(iso(d));
    }
    return {
      weeks,
      lines: seriesIds.map((id) => {
        const tag = tags.find((t) => t.id === id);
        const pts = weeks.map((w) => {
          const end = iso(new Date(new Date(w + 'T12:00:00').getTime() + 6 * 86400000));
          const list = cis.filter((c) => c.date >= w && c.date <= end && tagsOf(map, 'checkin', c.id).includes(id));
          return {
            before: avg(list.filter((c) => c.voteBefore != null).map((c) => c.voteBefore as number)),
            after: avg(list.filter((c) => c.voteAfter != null).map((c) => c.voteAfter as number)),
          };
        });
        return { tag, pts };
      }),
    };
  }, [seriesIds.join(','), mentalCheckIns, map, tags, range]);

  const th = (key: SortKey, label: string, cls = '') => (
    <th className={`py-1.5 px-2 font-medium text-[11px] text-[#8E8E93] cursor-pointer select-none whitespace-nowrap ${cls}`} onClick={() => setSort((s) => ({ key, dir: s.key === key ? (s.dir === 1 ? -1 : 1) : -1 }))}>
      {label}
      {sort.key === key ? (sort.dir === 1 ? ' ↑' : ' ↓') : ''}
    </th>
  );

  const maxImp = Math.max(1, ...chartRows.map((r) => Math.abs(r.improvement ?? 0)));
  const maxCnt = Math.max(1, ...chartRows.map((r) => r.entries));
  const W = 560, H = 140, PAD = 24;

  return (
    <div className="apple-panel rounded-[22px] p-5 space-y-6">
      <div className="flex items-center gap-2 flex-wrap">
        {(['4w', '3m', 'all'] as Range[]).map((r) => (
          <button key={r} type="button" onClick={() => setRange(r)} className={`px-3 py-1 rounded-full text-xs font-medium cursor-pointer ${range === r ? 'text-white' : 'bg-black/[0.05] dark:bg-white/10 text-[var(--text-primary)]'}`} style={range === r ? { background: 'var(--accent-mind)' } : undefined}>
            {r === '4w' ? '4 weeks' : r === '3m' ? '3 months' : 'All'}
          </button>
        ))}
        {filter.length > 0 && (
          <button type="button" onClick={() => filter.forEach(toggleFilter)} className="ml-auto inline-flex items-center gap-1 text-[11px] text-[#8E8E93] hover:text-[var(--text-primary)] cursor-pointer">
            <Undo2 className="w-3 h-3" /> Clear filter
          </button>
        )}
      </div>

      {withData.length === 0 ? (
        <p className="text-sm text-[#8E8E93]">Tag a check-in, thought chain or Burns checklist to see what drives your mood.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm tabular-nums">
            <thead>
              <tr className="text-left">
                {th('name', 'Tag')}
                {th('entries', 'Entries', 'text-right')}
                {th('before', 'Before', 'text-right')}
                {th('after', 'After', 'text-right')}
                {th('improvement', 'Improvement', 'text-right')}
                {th('distortion', 'Top distortion')}
                <th className="py-1.5 px-2 text-[11px] font-medium text-[#8E8E93] text-center">Trend</th>
              </tr>
            </thead>
            <tbody>
              {shown.filter((r) => r.entries > 0 || filter.includes(r.tag.id)).map((r) => {
                const on = filter.includes(r.tag.id);
                return (
                  <tr key={r.tag.id} onClick={() => toggleFilter(r.tag.id)} className="cursor-pointer" style={on ? { backgroundColor: 'rgba(120,120,128,0.14)' } : undefined}>
                    <td className="py-1.5 px-2">
                      <span className="inline-flex items-center gap-2">
                        <span className="w-2 h-2 rounded-full" style={{ backgroundColor: r.tag.color }} />
                        {r.tag.name}
                      </span>
                    </td>
                    <td className="py-1.5 px-2 text-right">{r.entries}</td>
                    {r.enough ? (
                      <>
                        <td className="py-1.5 px-2 text-right">{r1(r.before)}</td>
                        <td className="py-1.5 px-2 text-right">{r1(r.after)}</td>
                        <td className="py-1.5 px-2 text-right font-medium">{r.improvement == null ? '–' : (r.improvement > 0 ? '+' : '') + r1(r.improvement)}</td>
                        <td className="py-1.5 px-2 text-[13px]">{r.distortion}</td>
                        <td className="py-1.5 px-2 text-center">
                          {r.trend === 'up' ? <ArrowUp className="w-3.5 h-3.5 inline text-[#30D158]" /> : r.trend === 'down' ? <ArrowDown className="w-3.5 h-3.5 inline text-[#FF453A]" /> : r.trend === 'flat' ? <ArrowRight className="w-3.5 h-3.5 inline text-[#8E8E93]" /> : <span className="text-[#8E8E93]">–</span>}
                        </td>
                      </>
                    ) : (
                      <td colSpan={5} className="py-1.5 px-2 text-xs text-[#8E8E93]">Not enough data yet</td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {chartRows.length > 0 && (
        <div className="grid sm:grid-cols-2 gap-6">
          <div>
            <p className="text-[11px] text-[#8E8E93] mb-2">Average improvement (before − after)</p>
            <div className="space-y-1.5">
              {chartRows.filter((r) => r.enough && r.improvement != null).sort((a, b) => (b.improvement as number) - (a.improvement as number)).map((r) => (
                <div key={r.tag.id} className="flex items-center gap-2 text-[11px]">
                  <span className="w-20 truncate text-[var(--text-secondary)]">{r.tag.name}</span>
                  <div className="flex-1 h-2 rounded-full bg-black/[0.05] dark:bg-white/10 overflow-hidden">
                    <div className="h-full rounded-full" style={{ width: `${Math.max(0, ((r.improvement as number) / maxImp) * 100)}%`, backgroundColor: r.tag.color }} />
                  </div>
                  <span className="w-9 text-right tabular-nums">{r1(r.improvement)}</span>
                </div>
              ))}
            </div>
          </div>
          <div>
            <p className="text-[11px] text-[#8E8E93] mb-2">Entries</p>
            <div className="space-y-1.5">
              {[...chartRows].sort((a, b) => b.entries - a.entries).map((r) => (
                <div key={r.tag.id} className="flex items-center gap-2 text-[11px]">
                  <span className="w-20 truncate text-[var(--text-secondary)]">{r.tag.name}</span>
                  <div className="flex-1 h-2 rounded-full bg-black/[0.05] dark:bg-white/10 overflow-hidden">
                    <div className="h-full rounded-full" style={{ width: `${(r.entries / maxCnt) * 100}%`, backgroundColor: r.tag.color }} />
                  </div>
                  <span className="w-9 text-right tabular-nums">{r.entries}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      <div className="space-y-2">
        <p className="text-[11px] text-[#8E8E93]">Distress over time</p>
        {!filter.length && (
          <div className="flex flex-wrap gap-1.5">
            {tags.map((t) => {
              const on = series.includes(t.id);
              return (
                <button key={t.id} type="button" onClick={() => setSeries(on ? series.filter((x) => x !== t.id) : series.length < 3 ? [...series, t.id] : series)} className="px-2.5 py-1 rounded-full text-[11px] font-medium cursor-pointer" style={on ? { backgroundColor: t.color, color: '#fff' } : { backgroundColor: t.color + '22', color: 'var(--text-primary)' }}>
                  {t.name}
                </button>
              );
            })}
          </div>
        )}
        {weekly ? (
          <svg viewBox={`0 0 ${W} ${H + 18}`} className="w-full max-w-2xl">
            {[0, 50, 100].map((v) => (
              <g key={v}>
                <line x1={PAD} x2={W - 4} y1={H - (v / 100) * (H - 8) - 4} y2={H - (v / 100) * (H - 8) - 4} stroke="currentColor" opacity="0.08" />
                <text x={0} y={H - (v / 100) * (H - 8)} fontSize="9" fill="#8E8E93">{v}</text>
              </g>
            ))}
            {weekly.lines.map(({ tag, pts }) =>
              (['before', 'after'] as const).map((k) => {
                const seg = pts.map((p, i) => (p[k] == null ? null : [PAD + (i / Math.max(1, pts.length - 1)) * (W - PAD - 8), H - ((p[k] as number) / 100) * (H - 8) - 4] as [number, number]));
                const d = seg.reduce((acc, p, i) => (p ? acc + `${acc && seg[i - 1] ? 'L' : 'M'}${p[0]},${p[1]} ` : acc), '');
                return (
                  <g key={(tag?.id || '') + k}>
                    <path d={d} fill="none" stroke={tag?.color} strokeWidth="2" strokeDasharray={k === 'after' ? '4 3' : undefined} strokeLinecap="round" />
                    {seg.map((p, i) => p && <circle key={i} cx={p[0]} cy={p[1]} r="2.5" fill={tag?.color} />)}
                  </g>
                );
              })
            )}
          </svg>
        ) : (
          <p className="text-xs text-[#8E8E93]">Pick a tag to see its weekly before and after.</p>
        )}
      </div>

      {withData.some((r) => r.burnsAvg != null) && (
        <div className="space-y-1.5">
          <p className="text-[11px] text-[#8E8E93]">Burns score by tag</p>
          {(filter.length ? rows.filter((r) => filter.includes(r.tag.id)) : rows).filter((r) => r.burnsAvg != null).map((r) => (
            <div key={r.tag.id} className="flex items-center gap-3 text-sm">
              <span className="w-2 h-2 rounded-full" style={{ backgroundColor: r.tag.color }} />
              <span className="w-28 truncate">{r.tag.name}</span>
              {r.enough || r.entries >= MIN_ENTRIES ? (
                <span className="tabular-nums text-[var(--text-secondary)]">
                  {r1(r.burnsAvg)}
                  {r.burnsChange != null && <span className={`ml-2 ${r.burnsChange < 0 ? 'text-[#30D158]' : r.burnsChange > 0 ? 'text-[#FF453A]' : 'text-[#8E8E93]'}`}>{r.burnsChange > 0 ? '+' : ''}{r.burnsChange}</span>}
                </span>
              ) : (
                <span className="text-xs text-[#8E8E93]">Not enough data yet</span>
              )}
            </div>
          ))}
        </div>
      )}
      {canUndo && (
        <button type="button" onClick={undo} className="text-[11px] text-[#8E8E93] hover:text-[var(--text-primary)] inline-flex items-center gap-1 cursor-pointer">
          <Undo2 className="w-3 h-3" /> Undo last tag change
        </button>
      )}
    </div>
  );
};
