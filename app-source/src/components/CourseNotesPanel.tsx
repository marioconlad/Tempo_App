import React, { useEffect, useState } from 'react';
import { BookOpen, ChevronDown, ChevronRight } from '../lib/icons';
import { useApp } from '../context/AppContext';
import { COURSE_NOTES_EVENT, getCourseNotes, setCourseNotes } from '../agent/courseNotes';

/** One notes page per course: grading rules, group work, undated requirements. Stays on this device. */
export const CourseNotesPanel: React.FC = () => {
  const { categories } = useApp();
  const [open, setOpen] = useState(false);
  const [catId, setCatId] = useState('');
  const [text, setText] = useState('');
  const active = catId || categories[0]?.id || '';

  useEffect(() => {
    const load = () => setText(active ? getCourseNotes(active) : '');
    load();
    window.addEventListener(COURSE_NOTES_EVENT, load);
    return () => window.removeEventListener(COURSE_NOTES_EVENT, load);
  }, [active]);

  const withNotes = categories.filter((c) => getCourseNotes(c.id).trim()).length;

  return (
    <div className="px-4 py-3 rounded-2xl apple-subpanel text-xs text-[#1C1C1E] dark:text-[#F5F5F7]">
      <button type="button" onClick={() => setOpen((o) => !o)} className="w-full flex items-center justify-between cursor-pointer">
        <span className="flex items-center gap-1.5 font-semibold">
          {open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
          <BookOpen className="w-3.5 h-3.5 text-[#0A84FF]" />
          Course notes
        </span>
        <span className="text-[11px] text-[#6E6E73] dark:text-[#A1A1A6]">{withNotes} courses with notes</span>
      </button>
      {open && (
        <div className="pt-3 space-y-2">
          <select
            value={active}
            onChange={(e) => setCatId(e.target.value)}
            className="px-2 py-1 text-xs rounded-lg bg-white/70 dark:bg-black/20 border border-[rgba(60,60,67,0.15)] dark:border-white/10"
          >
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <textarea
            rows={6}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              if (active) setCourseNotes(active, e.target.value);
            }}
            placeholder=""
            className="w-full p-3 text-xs rounded-xl bg-white/70 dark:bg-black/20 border border-[rgba(60,60,67,0.15)] dark:border-white/10 focus:outline-none focus:border-[#0A84FF] resize-y"
          />
        </div>
      )}
    </div>
  );
};
