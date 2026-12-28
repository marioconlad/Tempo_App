import React, { useEffect, useRef, useState } from 'react';
import { List, Plus, Shuffle, X } from '../lib/icons';
import { BookLine, addLine, deleteLine, updateLine, useLines } from '../lib/bookLines';

const COLOR = '#D4537E';

/** "Lines I keep": a random line from your books, large. Three small icons: add, another, all. */
export const BookLines: React.FC = () => {
  const lines = useLines();
  // new layout: the big line is shown once at the top of Mind, this block only keeps the three icons
  const quiet = typeof document !== 'undefined' && document.body.classList.contains('u2-on');
  const [cur, setCur] = useState<string | null>(null);
  const [shown, setShown] = useState(true);
  const [form, setForm] = useState(false);
  const [list, setList] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [source, setSource] = useState('');
  const [err, setErr] = useState('');
  const textRef = useRef<HTMLTextAreaElement>(null);

  const pick = (avoid?: string | null) => {
    if (!lines.length) return null;
    const pool = lines.length > 1 ? lines.filter((l) => l.id !== avoid) : lines;
    return pool[Math.floor(Math.random() * pool.length)].id;
  };
  // a random line each time Mind opens
  useEffect(() => {
    if (!cur || !lines.some((l) => l.id === cur)) setCur(pick());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lines.length]);

  const another = () => {
    if (quiet) { window.dispatchEvent(new Event('tempo-line-another')); return; }
    setShown(false);
    window.setTimeout(() => {
      setCur(pick(cur));
      setShown(true);
    }, 280);
  };
  const openForm = (l?: BookLine) => {
    setEditing(l?.id || null);
    setText(l?.text || '');
    setSource(l?.source || '');
    setErr('');
    setForm(true);
    window.setTimeout(() => textRef.current?.focus(), 0);
  };
  const submit = () => {
    if (!text.trim()) {
      setErr('Write the line first');
      return;
    }
    if (editing) {
      updateLine(editing, text, source);
      setCur(editing);
    } else { setCur(addLine(text, source).id); window.dispatchEvent(new Event('tempo-line-added')); }
    setShown(true);
    setForm(false);
    setEditing(null);
    setText('');
    setSource('');
  };

  const line = lines.find((l) => l.id === cur);
  const icon = (on: boolean) => `p-1 cursor-pointer transition-colors ${on ? 'text-[var(--text-primary)]' : 'text-[#AEAEB2] hover:text-[var(--text-primary)]'}`;

  return (
    <section className="py-2 mb-2">
      <div className="flex items-center gap-1.5">
        {!quiet && (
          <span className="text-[24px] font-bold tracking-tight leading-tight" style={{ color: COLOR }}>
            Lines I keep
          </span>
        )}
        <span className="flex-1" />
        <button type="button" title="Add a line" aria-label="Add a line" onClick={() => (form && !editing ? setForm(false) : openForm())} className={icon(form)}>
          <Plus className="w-[18px] h-[18px]" />
        </button>
        <button type="button" title="Another line" aria-label="Another line" onClick={another} className={icon(false)}>
          <Shuffle className="w-[17px] h-[17px]" />
        </button>
        <button type="button" title="All lines" aria-label="All lines" onClick={() => setList((v) => !v)} className={icon(list)}>
          <List className="w-[18px] h-[18px]" />
        </button>
      </div>

      {!quiet && <div
        className="min-h-[170px] flex flex-col justify-center px-2 py-6 transition-opacity duration-300"
        style={{ opacity: shown ? 1 : 0 }}
        onDoubleClick={() => line && openForm(line)}
      >
        {line ? (
          <>
            <p className="text-[30px] leading-[1.3] font-semibold tracking-tight text-[var(--text-primary)] select-text">{line.text}</p>
            {line.source && <p className="mt-3 text-[14px] text-[var(--text-secondary)]">{line.source}</p>}
          </>
        ) : (
          <button type="button" onClick={() => openForm()} className="self-start text-[15px] text-[#AEAEB2] hover:text-[var(--text-primary)] cursor-pointer">
            Add the first line from a book you're reading
          </button>
        )}
      </div>}

      {form && (
        <div className="border-t border-[rgba(55,53,47,0.09)] dark:border-white/[0.09] pt-4 pb-2 space-y-2">
          <textarea
            ref={textRef}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setErr('');
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) submit();
              if (e.key === 'Escape') setForm(false);
            }}
            rows={3}
            placeholder=""
            className="w-full resize-none bg-transparent text-[16px] leading-relaxed text-[var(--text-primary)] placeholder:text-[#C7C7CC] focus:outline-none select-text"
          />
          <div className="flex items-center gap-3">
            <input
              value={source}
              onChange={(e) => setSource(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') submit();
                if (e.key === 'Escape') setForm(false);
              }}
              placeholder=""
              className="flex-1 bg-transparent text-[14px] text-[var(--text-primary)] placeholder:text-[#C7C7CC] focus:outline-none border-b border-[rgba(55,53,47,0.12)] dark:border-white/[0.12] py-1"
            />
            <button type="button" onClick={submit} className="text-[14px] font-semibold text-[var(--text-primary)] cursor-pointer">
              {editing ? 'Save' : 'Add'}
            </button>
          </div>
          {err && <p className="text-[12px] text-red-500">{err}</p>}
        </div>
      )}

      {list && lines.length > 0 && (
        <div className="mt-2">
          {lines.map((l) => (
            <div
              key={l.id}
              onClick={() => {
                setCur(l.id);
                setShown(true);
              }}
              onDoubleClick={() => openForm(l)}
              className="group flex items-start gap-4 py-2.5 border-b border-[rgba(55,53,47,0.08)] dark:border-white/[0.07] cursor-pointer"
            >
              <span className={`flex-1 text-[14px] leading-snug ${l.id === cur ? 'font-semibold text-[var(--text-primary)]' : 'text-[var(--text-primary)]'}`}>{l.text}</span>
              <span className="shrink-0 max-w-[40%] truncate text-[13px] text-[#8E8E93]">{l.source}</span>
              <button
                type="button"
                aria-label="Delete line"
                title="Delete"
                onClick={(e) => {
                  e.stopPropagation();
                  if (window.confirm('Delete this line?')) deleteLine(l.id);
                }}
                className="opacity-0 group-hover:opacity-100 text-[#AEAEB2] hover:text-red-500 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
};
