import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  CheckCircle2,
  AlertTriangle,
  HeartHandshake,
  HelpCircle,
  PhoneCall,
  Calendar,
  Sparkles,
} from '../lib/icons';
import { useApp } from '../context/AppContext';
import { BURNS_QUESTIONS, BurnsChecklistEntry, BurnsBand } from '../types';
import { computeBurnsScore } from '../lib/repairTaskIds';
import { formatLocalDate } from '../lib/streak';
import { TagPicker } from './TagPicker';
import { setEntryTags, loadMap, tagsOf } from '../lib/mindTags';

const ANSWER_LABELS = [
  { val: 0, label: 'Not at all', short: '0' },
  { val: 1, label: 'Somewhat', short: '1' },
  { val: 2, label: 'Moderately', short: '2' },
  { val: 3, label: 'A lot', short: '3' },
  { val: 4, label: 'Extremely', short: '4' },
];

export const BurnsChecklistModal: React.FC = () => {
  const {
    isBurnsModalOpen,
    closeBurnsModal,
    editingBurnsEntry,
    addBurnsEntry,
    updateBurnsEntry,
    user,
  } = useApp();

  const [date, setDate] = useState<string>(formatLocalDate(new Date()));
  const [answers, setAnswers] = useState<(number | null)[]>(() => Array(25).fill(null));
  const [notes, setNotes] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [tagIds, setTagIds] = useState<string[]>([]);

  useEffect(() => {
    if (editingBurnsEntry) {
      setDate(editingBurnsEntry.date);
      setAnswers([...editingBurnsEntry.answers]);
      setNotes(editingBurnsEntry.notes || '');
      setTagIds(tagsOf(loadMap(), 'burns', editingBurnsEntry.id));
    } else {
      setTagIds([]);
      setDate(formatLocalDate(new Date()));
      setAnswers(Array(25).fill(null));
      setNotes('');
    }
  }, [editingBurnsEntry, isBurnsModalOpen]);

  // Escape closes the form
  useEffect(() => {
    if (!isBurnsModalOpen) return;
    const f = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeBurnsModal();
    };
    window.addEventListener('keydown', f);
    return () => window.removeEventListener('keydown', f);
  }, [isBurnsModalOpen]);

  const answeredCount = answers.filter((a) => a !== null).length;
  const isComplete = answeredCount === 25;

  const currentScore = useMemo(() => {
    const validAnswers = answers.map((a) => (a === null ? 0 : a));
    return computeBurnsScore(validAnswers);
  }, [answers]);

  const hasSuicidalUrge = Boolean(
    (answers[22] ?? 0) > 0 || (answers[23] ?? 0) > 0 || (answers[24] ?? 0) > 0
  );
  const isSevereOrExtreme =
    currentScore.band === 'Severe depression' || currentScore.band === 'Extreme depression';
  const showSafetyAlert = hasSuicidalUrge || isSevereOrExtreme;

  const handleSelectAnswer = (qIndex: number, val: number) => {
    setAnswers((prev) => {
      const next = [...prev];
      next[qIndex] = val;
      return next;
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isComplete || isSubmitting) return;

    try {
      setIsSubmitting(true);
      const cleanAnswers = answers as number[];
      const score = computeBurnsScore(cleanAnswers);
      if (editingBurnsEntry) {
        await updateBurnsEntry(editingBurnsEntry.id, {
          date,
          answers: cleanAnswers,
          ...score,
          notes: notes.trim() || undefined,
        });
      } else {
        const created = await addBurnsEntry({
          date,
          answers: cleanAnswers,
          ...score,
          userId: user?.uid || 'local',
          notes: notes.trim() || undefined,
        });
        if (created?.id) setEntryTags('burns', created.id, tagIds);
      }
      if (editingBurnsEntry) setEntryTags('burns', editingBurnsEntry.id, tagIds);
      closeBurnsModal();
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isBurnsModalOpen) return null;

  // Group questions by category
  const groups: {
    title: string;
    questions: typeof BURNS_QUESTIONS;
  }[] = [
    {
      title: '1. Thoughts and Feelings (Items 1–10)',
      questions: BURNS_QUESTIONS.slice(0, 10),
    },
    {
      title: '2. Activities and Personal Relationships (Items 11–17)',
      questions: BURNS_QUESTIONS.slice(10, 17),
    },
    {
      title: '3. Physical Symptoms (Items 18–22)',
      questions: BURNS_QUESTIONS.slice(17, 22),
    },
    {
      title: '4. Suicidal Urges (Items 23–25)',
      questions: BURNS_QUESTIONS.slice(22, 25),
    },
  ];

  return (
    <div className="tm fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/45 backdrop-blur-md animate-fadeIn select-none">
      <div className="w-full max-w-2xl apple-panel rounded-2xl shadow-2xl border border-black/10 dark:border-white/10 overflow-hidden flex flex-col max-h-[92vh]">
        
        {/* Header - Fixed */}
        <div className="px-5 py-3.5 border-b border-[rgba(60,60,67,0.12)] dark:border-[rgba(255,255,255,0.08)] flex items-center justify-between shrink-0">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-base font-semibold text-[var(--text-primary)]">
                Burns Depression Checklist
              </span>
              <span
                className={`text-[11px] font-mono px-2 py-0.5 rounded-full font-bold ${
                  isComplete
                    ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                    : 'bg-[#0A84FF]/10 text-[#0A84FF]'
                }`}
              >
                {answeredCount}/25 answered
              </span>
            </div>
            <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
              Rate each symptom based on how you have been feeling during the past several days
            </p>
          </div>

          <button
            onClick={closeBurnsModal}
            className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-black/5 dark:hover:bg-white/10 transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form Body - Scrollable */}
        <form onSubmit={handleSubmit} className="flex-1 min-h-0 overflow-y-auto p-5 space-y-6">
          
          {/* Date Picker */}
          <div className="flex items-center gap-3">
            <label className="text-xs font-medium text-[var(--text-primary)] flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-[#0A84FF]" />
              <span>Assessment Date:</span>
            </label>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="px-2.5 py-1 text-xs rounded-lg bg-white/70 dark:bg-black/20 border border-black/10 dark:border-white/10 text-[var(--text-primary)]"
            />
          </div>

          {/* Scale Legend Header */}
          <div className="apple-subpanel rounded-xl p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-[var(--text-primary)] text-[11px]">
              Rating Scale:
            </span>
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-secondary)]">
              {ANSWER_LABELS.map((opt) => (
                <span key={opt.val} className="inline-flex items-center gap-1">
                  <span className="w-4 h-4 rounded-full bg-black/10 dark:bg-white/15 text-[var(--text-primary)] font-bold font-mono text-[10px] flex items-center justify-center">
                    {opt.short}
                  </span>
                  <span>{opt.label}</span>
                </span>
              ))}
            </div>
          </div>

          {/* Questions Grouped */}
          <div className="space-y-6">
            {groups.map((group) => (
              <div key={group.title} className="space-y-2.5">
                <h4 className="text-xs font-semibold text-[var(--text-primary)] px-1">
                  {group.title}
                </h4>

                <div className="border border-[rgba(60,60,67,0.08)] dark:border-white/5 rounded-xl divide-y divide-[rgba(60,60,67,0.08)] dark:divide-white/5 overflow-hidden apple-subpanel">
                  {group.questions.map((q) => {
                    const qIndex = q.id - 1;
                    const selectedVal = answers[qIndex];

                    return (
                      <div
                        key={q.id}
                        className={`p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 transition-colors ${
                          selectedVal !== null
                            ? 'bg-transparent'
                            : 'bg-black/[0.01] dark:bg-white/[0.01]'
                        }`}
                      >
                        <div className="flex items-start gap-2.5 min-w-0 flex-1">
                          <span className="text-xs font-mono font-bold text-[var(--text-tertiary)] shrink-0 w-5">
                            {q.id}.
                          </span>
                          <span
                            className={`text-xs leading-snug ${
                              q.group === 'Suicidal Urges'
                                ? 'font-medium text-amber-700 dark:text-amber-400'
                                : 'text-[var(--text-primary)]'
                            }`}
                          >
                            {q.text}
                          </span>
                        </div>

                        {/* 0 to 4 Radio Buttons */}
                        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0 self-end sm:self-center">
                          {ANSWER_LABELS.map((opt) => {
                            const isChosen = selectedVal === opt.val;
                            return (
                              <button
                                key={opt.val}
                                type="button"
                                onClick={() => handleSelectAnswer(qIndex, opt.val)}
                                title={opt.label}
                                className={`px-2 py-1 rounded-lg text-xs font-medium transition cursor-pointer flex items-center justify-center min-w-[32px] ${
                                  isChosen
                                    ? opt.val === 0
                                      ? 'bg-emerald-500 text-white shadow-xs font-bold'
                                      : opt.val >= 3
                                      ? 'bg-red-500 text-white shadow-xs font-bold'
                                      : 'bg-[#0A84FF] text-white shadow-xs font-bold'
                                    : 'bg-white/60 dark:bg-white/10 text-[var(--text-secondary)] hover:bg-white hover:text-[var(--text-primary)] dark:hover:bg-white/20'
                                }`}
                              >
                                {opt.val}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          {/* Realtime Live Score Preview & Subscores */}
          {answeredCount > 0 && (
            <div className="apple-subpanel rounded-xl p-4 space-y-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div className="flex items-baseline gap-2">
                  <span className="text-xs text-[var(--text-secondary)] font-medium">Total Score:</span>
                  <span className="text-2xl font-bold font-mono text-[var(--text-primary)]">
                    {currentScore.totalScore}
                  </span>
                  <span className="text-xs text-[var(--text-tertiary)]">/ 100</span>
                </div>

                <span
                  className={`text-xs px-2.5 py-1 rounded-full font-semibold ${
                    currentScore.totalScore <= 4
                      ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                      : currentScore.totalScore <= 10
                      ? 'bg-blue-500/15 text-blue-600 dark:text-blue-400'
                      : currentScore.totalScore <= 25
                      ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                      : 'bg-red-500/15 text-red-600 dark:text-red-400'
                  }`}
                >
                  {currentScore.band}
                </span>
              </div>

              {/* Subscores Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-[rgba(60,60,67,0.08)] dark:border-white/10 text-[11px]">
                <div>
                  <span className="text-[var(--text-tertiary)] block">Thoughts:</span>
                  <span className="font-semibold text-[var(--text-primary)]">
                    {currentScore.subscores.thoughtsAndFeelings} / 40
                  </span>
                </div>
                <div>
                  <span className="text-[var(--text-tertiary)] block">Activities:</span>
                  <span className="font-semibold text-[var(--text-primary)]">
                    {currentScore.subscores.activitiesAndRelationships} / 28
                  </span>
                </div>
                <div>
                  <span className="text-[var(--text-tertiary)] block">Physical:</span>
                  <span className="font-semibold text-[var(--text-primary)]">
                    {currentScore.subscores.physicalSymptoms} / 20
                  </span>
                </div>
                <div>
                  <span className="text-[var(--text-tertiary)] block">Suicidal Urges:</span>
                  <span
                    className={`font-semibold ${
                      currentScore.subscores.suicidalUrges > 0
                        ? 'text-red-600 dark:text-red-400'
                        : 'text-[var(--text-primary)]'
                    }`}
                  >
                    {currentScore.subscores.suicidalUrges} / 12
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* Safety Card (if item 23-25 > 0 or Severe/Extreme) */}
          {showSafetyAlert && (
            <div className="rounded-xl p-4 bg-red-500/10 border border-red-500/25 space-y-2 animate-fadeIn">
              <div className="flex items-center gap-2 text-red-600 dark:text-red-400 font-semibold text-xs">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>You matter and support is available 24/7</span>
              </div>
              <p className="text-[11px] text-[var(--text-primary)] leading-relaxed">
                If you are feeling overwhelmed, having thoughts of self-harm, or need someone to talk to right now, free and confidential support is available:
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 text-[11px]">
                <div className="p-2 rounded-lg bg-white/70 dark:bg-black/30">
                  <span className="font-semibold text-[var(--text-primary)] block">United States & Canada</span>
                  <span className="text-red-600 dark:text-red-400 font-bold">Call or Text 988</span> (Suicide & Crisis Lifeline)
                </div>
                <div className="p-2 rounded-lg bg-white/70 dark:bg-black/30">
                  <span className="font-semibold text-[var(--text-primary)] block">UK & Ireland</span>
                  <span className="text-red-600 dark:text-red-400 font-bold">Call 116 123</span> (Samaritans)
                </div>
                <div className="p-2 rounded-lg bg-white/70 dark:bg-black/30">
                  <span className="font-semibold text-[var(--text-primary)] block">European Union</span>
                  <span className="text-red-600 dark:text-red-400 font-bold">Call 112</span> (Emergency Services)
                </div>
                <div className="p-2 rounded-lg bg-white/70 dark:bg-black/30">
                  <span className="font-semibold text-[var(--text-primary)] block">Worldwide</span>
                  <a
                    href="https://findahelpline.com"
                    target="_blank"
                    rel="noreferrer"
                    className="text-[#0A84FF] underline font-medium"
                  >
                    findahelpline.com
                  </a>
                </div>
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-[var(--text-primary)] mb-1.5">Tags (optional, up to 5)</label>
            <TagPicker value={tagIds} onChange={setTagIds} />
          </div>

          {/* Optional Notes */}
          <div>
            <label className="block text-xs font-medium text-[var(--text-primary)] mb-1">
              Personal Notes & Reflections (Optional)
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder=""
              className="w-full px-3 py-2 text-xs rounded-xl bg-white/70 dark:bg-black/20 border border-black/10 dark:border-white/10 text-[var(--text-primary)] placeholder-[var(--text-tertiary)] focus:outline-hidden"
            />
          </div>

          {/* Submit Button */}
          <div className="pt-2">
            <button
              type="submit"
              disabled={!isComplete || isSubmitting}
              className="w-full py-2.5 rounded-xl bg-[#0A84FF] hover:bg-[#0071E3] disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-medium transition cursor-pointer shadow-xs active:scale-98"
            >
              {isSubmitting
                ? 'Saving...'
                : !isComplete
                ? `Answer all questions to submit (${25 - answeredCount} remaining)`
                : editingBurnsEntry
                ? 'Update Check-in'
                : 'Save Burns Check-in'}
            </button>
          </div>
        </form>

        {/* Footer Note - Fixed */}
        <div className="px-5 py-2.5 border-t border-[rgba(60,60,67,0.12)] dark:border-[rgba(255,255,255,0.08)] bg-black/[0.02] dark:bg-white/[0.02] text-[10px] text-[var(--text-tertiary)] flex items-center justify-between shrink-0">
          <span>Self-tracking tool, not a diagnosis. Stored locally on this device.</span>
          <span>David D. Burns, M.D.</span>
        </div>

      </div>
    </div>
  );
};
