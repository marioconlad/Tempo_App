import React, { useState } from 'react';
import { ChevronRight } from '../lib/icons';

/** Collapsible section: a large bold title in its own colour (the red → blue gradient across sections). No background. */
export const MindFold: React.FC<{ title: string; color: string; children: React.ReactNode }> = ({ title, color, children }) => {
  const [open, setOpen] = useState(false);
  return (
    <div className="py-1">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="group w-full flex items-center gap-2 py-2 text-left cursor-pointer">
        <ChevronRight className={`w-5 h-5 shrink-0 transition-transform ${open ? 'rotate-90' : ''}`} style={{ color }} strokeWidth={2.5} />
        <span className="text-[24px] font-bold tracking-tight leading-tight" style={{ color }}>
          {title}
        </span>
      </button>
      {open && <div className="space-y-4 mt-3 mb-6 pl-7">{children}</div>}
    </div>
  );
};
