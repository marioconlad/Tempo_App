import React from 'react';

/** One header for every page: large emoji to the left of a bold title, same margins everywhere. */
export const PAGE_X = 'px-10'; // horizontal margin shared by headers and page content

export const PageHeader: React.FC<{ emoji: React.ReactNode; title: React.ReactNode; sub?: React.ReactNode; actions?: React.ReactNode; className?: string }> = ({ emoji, title, sub, actions, className = '' }) => (
  <div className={`shrink-0 flex items-center gap-4 ${PAGE_X} pt-8 pb-5 ${className}`}>
    <span className="text-[46px] leading-none select-none shrink-0" aria-hidden>
      {emoji}
    </span>
    <div className="min-w-0">
      <h1 className="text-[40px] font-bold tracking-tight leading-none text-[var(--text-primary)] truncate">{title}</h1>
      {sub && <div className="mt-1.5 text-[12px] text-[#8E8E93]">{sub}</div>}
    </div>
    {actions && <div className="ml-auto flex items-center gap-3">{actions}</div>}
  </div>
);
