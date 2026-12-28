import React, { useEffect, useMemo, useState } from 'react';
import {
  Brain,
  BookOpen,
  Plus,
  Trash2,
  Sparkles,
  ArrowRight,
  TrendingDown,
  Calendar,
  AlertCircle,
  BarChart3,
  Award,
  Hash,
  Activity,
  ChevronRight,
} from '../lib/icons';
import { useApp } from '../context/AppContext';
import { MentalCheckIn, COGNITIVE_DISTORTIONS } from '../types';
import { loadMap, passesFilter, useMindTags, useTagFilter } from '../lib/mindTags';

interface MentalCheckInSectionProps {
  title?: string;
  showAlways?: boolean;
}

export const MentalCheckInSection: React.FC<MentalCheckInSectionProps> = ({
  title = 'Mind Checks (CBT)',
  showAlways = false,
}) => {
  const tagFilter = useTagFilter();
  useMindTags(); // re-render when tags change
  const {
    mentalCheckIns,
    openMentalModal,
    openLegendModal,
    deleteMentalCheckIn,
    selectedCategory,
    categories,
  } = useApp();
  const [historyOpen, setHistoryOpen] = useState(false);
  useEffect(() => {
    if (!historyOpen) return;
    const f = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setHistoryOpen(false);
    };
    window.addEventListener('keydown', f);
    return () => window.removeEventListener('keydown', f);
  }, [historyOpen]);

  const isMenCategory =
    selectedCategory === 'cat_MEN' ||
    selectedCategory === 'MEN' ||
    categories.find((c) => c.id === selectedCategory)?.name === 'MEN';

  // Only show if MEN is selected or showAlways is true
  if (!isMenCategory && !showAlways) {
    return null;
  }

  // 1. Current Week Date Range (Monday to Sunday)
  const today = new Date();
  const dayOfWeek = today.getDay();
  const diffToMon = today.getDate() - dayOfWeek + (dayOfWeek === 0 ? -6 : 1);
  const monday = new Date(today);
  monday.setDate(diffToMon);
  monday.setHours(0, 0, 0, 0);

  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  sunday.setHours(23, 59, 59, 999);

  const weekStartStr = monday.toISOString().split('T')[0];
  const weekEndStr = sunday.toISOString().split('T')[0];

  // 2. Weekly Check-Ins
  const weeklyCheckIns = useMemo(() => {
    return mentalCheckIns.filter(
      (c) => c.date >= weekStartStr && c.date <= weekEndStr
    );
  }, [mentalCheckIns, weekStartStr, weekEndStr]);

  // Weekly average score per week (last 10 weeks): before vs after reframing
  const weeklySeries = useMemo(() => {
    const pad = (n: number) => String(n).padStart(2, '0');
    const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    const now = new Date();
    const dow = (now.getDay() + 6) % 7;
    const out: { label: string; before: number | null; after: number | null; n: number }[] = [];
    for (let i = 9; i >= 0; i--) {
      const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - dow - i * 7);
      const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
      const a = iso(start);
      const b = iso(end);
      const rows = mentalCheckIns.filter((c) => c.date >= a && c.date <= b);
      const avg = (f: (c: MentalCheckIn) => number) => (rows.length ? Math.round(rows.reduce((t, c) => t + f(c), 0) / rows.length) : null);
      out.push({ label: `${start.getDate()}/${start.getMonth() + 1}`, before: avg((c) => c.voteBefore || 0), after: avg((c) => c.voteAfter || 0), n: rows.length });
    }
    return out;
  }, [mentalCheckIns]);

  // Weekly Average Scores (1-100 pts)
  const weeklyAvgScore = useMemo(() => {
    if (weeklyCheckIns.length === 0) return null;
    const total = weeklyCheckIns.reduce((acc, c) => acc + (c.voteAfter || 0), 0);
    return Math.round(total / weeklyCheckIns.length);
  }, [weeklyCheckIns]);

  const weeklyAvgBefore = useMemo(() => {
    if (weeklyCheckIns.length === 0) return null;
    const total = weeklyCheckIns.reduce((acc, c) => acc + (c.voteBefore || 0), 0);
    return Math.round(total / weeklyCheckIns.length);
  }, [weeklyCheckIns]);

  const weeklyAvgRelief = useMemo(() => {
    if (weeklyAvgBefore === null || weeklyAvgScore === null) return null;
    return weeklyAvgBefore - weeklyAvgScore;
  }, [weeklyAvgBefore, weeklyAvgScore]);

  // All-time average score
  const allTimeAvgScore = useMemo(() => {
    if (mentalCheckIns.length === 0) return null;
    const total = mentalCheckIns.reduce((acc, c) => acc + (c.voteAfter || 0), 0);
    return Math.round(total / mentalCheckIns.length);
  }, [mentalCheckIns]);

  const allTimeAvgRelief = useMemo(() => {
    if (mentalCheckIns.length === 0) return 0;
    const total = mentalCheckIns.reduce(
      (acc, c) => acc + ((c.voteBefore || 0) - (c.voteAfter || 0)),
      0
    );
    return Math.round(total / mentalCheckIns.length);
  }, [mentalCheckIns]);

  // 3. Top 3 Most Recurring Mental Distortions
  const { top3Distortions, totalDistortionOccurrences } = useMemo(() => {
    const counts: Record<string, number> = {};
    let totalCount = 0;

    mentalCheckIns.forEach((c) => {
      [c.distortion1, c.distortion2, c.distortion3].forEach((d) => {
        if (d && d.trim()) {
          const key = d.trim();
          counts[key] = (counts[key] || 0) + 1;
          totalCount += 1;
        }
      });
    });

    const sorted = Object.entries(counts)
      .map(([name, count]) => {
        const defObj = COGNITIVE_DISTORTIONS.find(
          (item) => item.name.toLowerCase() === name.toLowerCase()
        );
        return {
          name,
          count,
          percentage: totalCount > 0 ? Math.round((count / totalCount) * 100) : 0,
          definition: defObj?.definition || 'Cognitive pattern skewing perception.',
        };
      })
      .sort((a, b) => b.count - a.count);

    return {
      top3Distortions: sorted.slice(0, 3),
      totalDistortionOccurrences: totalCount,
    };
  }, [mentalCheckIns]);

  return (
    <div className="space-y-3 pt-2">
      {/* Header Card */}
      <div className="p-4 rounded-[14px] apple-panel flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-[#0A84FF]/10 text-[#0A84FF] flex items-center justify-center shrink-0">
            <Brain className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-[#1C1C1E] dark:text-[#F5F5F7] flex items-center gap-2">
              <span>{title}</span>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-black/5 dark:bg-white/10 text-[#6E6E73] dark:text-[#A1A1A6] font-medium">
                {mentalCheckIns.length} records
              </span>
            </h2>
            <p className="text-xs text-[#6E6E73] dark:text-[#A1A1A6]">
              Identify cognitive distortions and reframe negative thoughts (1-100 scale)
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={openLegendModal}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl apple-subpanel text-[#1C1C1E] dark:text-[#F5F5F7] text-xs font-medium hover:bg-black/5 dark:hover:bg-white/10 transition cursor-pointer"
          >
            <BookOpen className="w-3.5 h-3.5 text-[#0A84FF]" />
            <span>Distortions Legend</span>
          </button>

          <button
            onClick={openMentalModal}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0A84FF] hover:bg-[#0071E3] active:scale-98 text-white text-xs font-medium shadow-xs transition cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Check-In</span>
          </button>
        </div>
      </div>

      {/* 1. Core Analytics: Weekly Average Score & Top 3 Recurring Distortions */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        
        {/* Card A: Average Score for the Week (Points) */}
        <div className="p-4 rounded-[14px] apple-subpanel flex flex-col justify-between space-y-4">
          <div>
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-[#6E6E73] dark:text-[#A1A1A6] flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 text-[#0A84FF]" />
                <span>Weekly Average Score (Points)</span>
              </span>
              <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-black/5 dark:bg-white/10 text-[#6E6E73] dark:text-[#A1A1A6]">
                Mon - Sun
              </span>
            </div>

            <div className="mt-3 flex items-baseline gap-2">
              <div className="text-3xl sm:text-4xl font-semibold font-mono text-[#1C1C1E] dark:text-[#F5F5F7] tracking-tight">
                {weeklyAvgScore !== null ? weeklyAvgScore : allTimeAvgScore !== null ? allTimeAvgScore : '—'}
              </div>
              <div className="text-xs font-medium text-[#6E6E73] dark:text-[#A1A1A6]">
                / 100 <span className="font-normal text-[11px]">pts {weeklyAvgScore === null && allTimeAvgScore !== null ? '(all-time)' : '(this week)'}</span>
              </div>
            </div>

            {/* Score Context & Details */}
            {weeklyAvgScore !== null ? (
              <div className="mt-2.5 space-y-2">
                <div className="flex items-center gap-3 text-xs">
                  <div className="flex items-center gap-1 text-[#6E6E73] dark:text-[#A1A1A6]">
                    <span>Initial distress:</span>
                    <span className="font-mono font-medium text-[#FF3B30]">
                      {weeklyAvgBefore} pts
                    </span>
                  </div>
                  <ArrowRight className="w-3 h-3 text-[#6E6E73]" />
                  <div className="flex items-center gap-1 text-[#6E6E73] dark:text-[#A1A1A6]">
                    <span>After reframing:</span>
                    <span className="font-mono font-medium text-emerald-600 dark:text-emerald-400">
                      {weeklyAvgScore} pts
                    </span>
                  </div>
                </div>

                {weeklyAvgRelief !== null && (
                  <div className="flex items-center gap-1.5 text-xs font-medium text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-2.5 py-1 rounded-lg w-fit">
                    <TrendingDown className="w-3.5 h-3.5" />
                    <span>Average weekly relief: -{weeklyAvgRelief} points ({Math.round((weeklyAvgRelief / (weeklyAvgBefore || 1)) * 100)}% drop)</span>
                  </div>
                )}
              </div>
            ) : (
              <p className="mt-2 text-xs text-[#6E6E73] dark:text-[#A1A1A6]">
                {mentalCheckIns.length > 0
                  ? `No check-ins logged yet this week. All-time average is ${allTimeAvgScore} pts with -${allTimeAvgRelief} pts average relief.`
                  : 'No check-ins logged yet. Rate your distress before and after reframing on a 1-100 scale.'}
              </p>
            )}
          </div>

          {/* Weekly average chart: before (red) and after reframing (green) */}
          {(() => {
            const W = 420, H = 130, PL = 26, PR = 8, PT = 8, PB = 20;
            const x = (i: number) => PL + (i * (W - PL - PR)) / (weeklySeries.length - 1);
            const y = (v: number) => PT + (1 - v / 100) * (H - PT - PB);
            const path = (key: 'before' | 'after') => {
              let d = '';
              weeklySeries.forEach((p, i) => {
                const v = p[key];
                if (v === null) return;
                d += `${d ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)} `;
              });
              return d.trim();
            };
            if (!weeklySeries.some((p) => p.after !== null)) return null;
            return (
              <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto mt-3">
                {[0, 50, 100].map((v) => (
                  <g key={v}>
                    <line x1={PL} x2={W - PR} y1={y(v)} y2={y(v)} stroke="currentColor" className="text-black/[0.07] dark:text-white/10" />
                    <text x={PL - 5} y={y(v) + 3} textAnchor="end" fontSize="9" className="fill-[#8E8E93]">{v}</text>
                  </g>
                ))}
                <path d={path('before')} fill="none" stroke="#FF3B30" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" opacity="0.8" />
                <path d={path('after')} fill="none" stroke="#34C759" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
                {weeklySeries.map((p, i) => (
                  <g key={i}>
                    {p.before !== null && <circle cx={x(i)} cy={y(p.before)} r="2.5" fill="#FF3B30" opacity="0.8"><title>{`${p.label} before: ${p.before}`}</title></circle>}
                    {p.after !== null && <circle cx={x(i)} cy={y(p.after)} r="3" fill="#34C759"><title>{`${p.label} after: ${p.after}`}</title></circle>}
                    {i % 2 === 1 && <text x={x(i)} y={H - 5} textAnchor="middle" fontSize="9" className="fill-[#8E8E93]">{p.label}</text>}
                  </g>
                ))}
              </svg>
            );
          })()}

          {/* Mini week activity indicator */}
          <div className="pt-2 border-t border-[rgba(60,60,67,0.08)] dark:border-white/5 flex items-center justify-between text-[11px] text-[#6E6E73] dark:text-[#A1A1A6]">
            <span>
              {weeklyCheckIns.length} {weeklyCheckIns.length === 1 ? 'check-in' : 'check-ins'} completed this week
            </span>
            <button
              onClick={openMentalModal}
              className="text-[#0A84FF] font-medium hover:underline inline-flex items-center gap-0.5 cursor-pointer"
            >
              <span>Log entry</span>
              <ChevronRight className="w-3 h-3" />
            </button>
          </div>
        </div>

        {/* Card B: Top 3 Most Recurring Mental Distortions */}
        <div className="p-4 rounded-[14px] apple-subpanel flex flex-col justify-between space-y-3">
          <div>
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-[#6E6E73] dark:text-[#A1A1A6] flex items-center gap-1.5">
                <Award className="w-3.5 h-3.5 text-[#0A84FF]" />
                <span>Top 3 Recurring Mental Distortions</span>
              </span>
              <button
                onClick={openLegendModal}
                className="text-[10px] font-medium text-[#0A84FF] hover:underline cursor-pointer"
              >
                View Legend
              </button>
            </div>

            {/* List of top 3 distortions */}
            {top3Distortions.length === 0 ? (
              <div className="py-4 text-center space-y-1">
                <p className="text-xs text-[#6E6E73] dark:text-[#A1A1A6]">
                  No distortions identified yet.
                </p>
              </div>
            ) : (
              <div className="mt-2">
                {top3Distortions.map((dist, idx) => {
                  return (
                    <div
                      key={dist.name}
                      onClick={openLegendModal}
                      className="group py-2.5 border-b border-[rgba(55,53,47,0.08)] dark:border-white/[0.07] last:border-b-0 cursor-pointer"
                      title="Click to see distortion definition"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="w-4 text-[12px] font-bold text-[var(--text-primary)] shrink-0">
                            {idx + 1}
                          </span>
                          <span className="text-xs font-medium text-[#1C1C1E] dark:text-[#F5F5F7] truncate group-hover:text-[#0A84FF] transition">
                            {dist.name}
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="text-[11px] font-medium text-[var(--text-primary)]">
                            {dist.count} {dist.count === 1 ? 'log' : 'logs'}
                          </span>
                          <span className="text-[10px] text-[#6E6E73] dark:text-[#A1A1A6] font-mono">
                            {dist.percentage}%
                          </span>
                        </div>
                      </div>

                      {/* Frequency progress bar */}
                      <div className="mt-1.5 w-full h-1 rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#0A84FF] transition-all duration-500"
                          style={{
                            width: `${Math.max(8, dist.percentage)}%`,
                          }}
                        />
                      </div>

                      <p className="mt-1 text-[10px] text-[#6E6E73] dark:text-[#A1A1A6] line-clamp-1">
                        {dist.definition}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="pt-2 border-t border-[rgba(60,60,67,0.08)] dark:border-white/5 text-[11px] text-[#6E6E73] dark:text-[#A1A1A6]">
            {totalDistortionOccurrences} total distortion instances logged
          </div>
        </div>

      </div>

      {/* Record Cards */}
      {mentalCheckIns.length === 0 ? (
        <div className="p-8 text-center rounded-2xl apple-subpanel space-y-3">
          <div className="w-10 h-10 rounded-xl bg-[#0A84FF]/10 text-[#0A84FF] flex items-center justify-center mx-auto">
            <Brain className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <h3 className="text-sm font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
              No Mind Checks Yet
            </h3>
            <p className="text-xs text-[#6E6E73] dark:text-[#A1A1A6] max-w-sm mx-auto">
              Record a CBT thought form whenever you experience emotional distress. Rate your feelings
              before and after reframing distortions.
            </p>
          </div>
          <button
            onClick={openMentalModal}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#0A84FF] hover:bg-[#0071E3] text-white text-xs font-medium shadow-xs transition cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Compile First Check-In</span>
          </button>
        </div>
      ) : (
        <>
          <button
            type="button"
            onClick={() => setHistoryOpen(true)}
            className="w-full flex items-center justify-between px-4 py-3 rounded-2xl apple-subpanel text-xs font-medium text-[#1C1C1E] dark:text-[#F5F5F7] hover:bg-black/[0.03] dark:hover:bg-white/[0.05] transition cursor-pointer"
          >
            <span>History</span>
            <span className="flex items-center gap-1 text-[#6E6E73] dark:text-[#A1A1A6]">
              {mentalCheckIns.length} {mentalCheckIns.length === 1 ? 'entry' : 'entries'}
              <ChevronRight className="w-3.5 h-3.5" />
            </span>
          </button>

          {historyOpen && (
            <div
              className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/30 backdrop-blur-[2px]"
              onClick={() => setHistoryOpen(false)}
            >
              <div
                className="apple-panel rounded-[16px] w-full max-w-3xl max-h-[85vh] flex flex-col shadow-xl"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center justify-between px-5 py-3.5 border-b border-black/10 dark:border-white/10 shrink-0">
                  <h3 className="text-sm font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">History</h3>
                  <button
                    type="button"
                    onClick={() => setHistoryOpen(false)}
                    className="text-xs text-[#0A84FF] font-medium cursor-pointer"
                  >
                    Close
                  </button>
                </div>
                <div className="overflow-y-auto p-4 space-y-2.5">
          {mentalCheckIns.filter((r) => passesFilter(loadMap(), 'checkin', r.id, tagFilter)).map((record) => {
            const delta = (record.voteBefore || 0) - (record.voteAfter || 0);
            const distortions = [
              record.distortion1,
              record.distortion2,
              record.distortion3,
            ].filter(Boolean) as string[];

            return (
              <div
                key={record.id}
                className="p-4 rounded-xl apple-subpanel space-y-2.5 transition"
              >
                {/* Top Row: Date, Emotion & Before/After Score */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[rgba(60,60,67,0.08)] dark:border-white/5 pb-2.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="flex items-center gap-1 text-[11px] font-medium text-[#6E6E73] dark:text-[#A1A1A6]">
                      <Calendar className="w-3 h-3" />
                      <span>{record.date}</span>
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-black/5 dark:bg-white/10 text-[#1C1C1E] dark:text-[#F5F5F7] font-medium text-xs">
                      {record.emotion}
                    </span>
                  </div>

                  <div className="flex items-center gap-3 justify-between sm:justify-end">
                    {/* Scores Comparison */}
                    <div className="flex items-center gap-1.5 text-xs">
                      <span className="text-[#6E6E73] dark:text-[#A1A1A6]">Score:</span>
                      <span className="font-mono font-medium text-[#FF3B30] bg-[#FF3B30]/10 px-1.5 py-0.5 rounded-md">
                        {record.voteBefore ?? '—'}
                      </span>
                      <ArrowRight className="w-3 h-3 text-[#6E6E73]" />
                      <span className="font-mono font-medium text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-1.5 py-0.5 rounded-md">
                        {record.voteAfter ?? '—'}
                      </span>

                      {delta > 0 && (
                        <span className="text-[10px] font-medium text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-0.5">
                          <TrendingDown className="w-3 h-3" />
                          <span>-{delta} pts</span>
                        </span>
                      )}
                    </div>

                    {/* Delete button */}
                    <button
                      onClick={() => deleteMentalCheckIn(record.id)}
                      title="Delete record"
                      className="p-1 rounded-md text-[#6E6E73] hover:text-[#FF3B30] hover:bg-black/5 dark:hover:bg-white/10 transition cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Situation */}
                <div>
                  <span className="text-[10px] font-medium text-[#6E6E73] dark:text-[#A1A1A6]">
                    Situation
                  </span>
                  <p className="text-xs text-[#1C1C1E] dark:text-[#F5F5F7] mt-0.5 leading-relaxed">
                    {record.situation}
                  </p>
                </div>

                {/* Cognitive Distortions identified */}
                {distortions.length > 0 && (
                  <div>
                    <span className="text-[10px] font-medium text-[#6E6E73] dark:text-[#A1A1A6]">
                      Emotional Distortions Identified
                    </span>
                    <div className="flex flex-wrap gap-1.5 mt-1">
                      {distortions.map((d, i) => (
                        <span
                          key={i}
                          onClick={openLegendModal}
                          className="px-2 py-0.5 rounded-lg bg-black/5 dark:bg-white/10 text-[#1C1C1E] dark:text-[#F5F5F7] text-[11px] font-medium border border-[rgba(60,60,67,0.08)] dark:border-white/5 cursor-pointer hover:bg-black/10 transition"
                          title="Click to view definition"
                        >
                          {d}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {/* After Thought / Reframing */}
                {record.afterThought && (
                  <div className="p-2.5 rounded-xl bg-black/[0.03] dark:bg-white/[0.03] border border-[rgba(60,60,67,0.08)] dark:border-white/5 space-y-1">
                    <div className="flex items-center gap-1.5 text-[#0A84FF] text-xs font-medium">
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>Reframed After Thought</span>
                    </div>
                    <p className="text-xs text-[#6E6E73] dark:text-[#A1A1A6] italic leading-relaxed">
                      "{record.afterThought}"
                    </p>
                  </div>
                )}
              </div>
            );
          })}
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
