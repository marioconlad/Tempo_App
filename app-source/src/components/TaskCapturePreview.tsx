import React, { useEffect, useRef } from 'react';
import { Calendar, Check, Clock, Flag, Folder, Link2, Timer, X, Zap } from '../lib/icons';
import type { Category, EnergyType, Priority, Task } from '../types';
import type { CaptureDraft } from '../agent/parseTask';

const field = 'bg-transparent text-[13px] text-[var(--text-primary)] focus:outline-hidden cursor-pointer';
const Slot: React.FC<{ icon: React.ReactNode; title: string; children: React.ReactNode }> = ({ icon, title, children }) => (
  <label title={title} className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md hover:bg-black/[0.04] dark:hover:bg-white/[0.06]">
    <span className="text-[#8E8E93]">{icon}</span>
    {children}
  </label>
);

/** The parsed task, every field editable. Enter saves, Esc cancels. */
export const TaskCapturePreview: React.FC<{
  draft: CaptureDraft;
  categories: Category[];
  openTasks: Task[];
  onChange: (d: CaptureDraft) => void;
  onSave: () => void;
  onCancel: () => void;
}> = ({ draft, categories, openTasks, onChange, onSave, onCancel }) => {
  const set = (p: Partial<CaptureDraft>) => onChange({ ...draft, ...p });
  const titleRef = useRef<HTMLInputElement>(null);
  useEffect(() => titleRef.current?.focus(), []);
  const keys = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !(e.target as HTMLElement).matches('select')) {
      e.preventDefault();
      onSave();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onCancel();
    }
  };
  const depTitle = (id: string) => openTasks.find((t) => t.id === id)?.title || id;
  return (
    <div onKeyDown={keys} className="pl-9 pt-1 pb-2 space-y-1.5" data-capture-preview>
      <div className="flex items-center gap-2">
        <input
          ref={titleRef}
          value={draft.title}
          onChange={(e) => set({ title: e.target.value })}
          aria-label="Title"
          className="flex-1 bg-transparent text-[15px] font-semibold text-[var(--text-primary)] focus:outline-hidden"
        />
        <span className="text-[11px] text-[#AEAEB2]" title={draft.source === 'ai' ? 'Read by the AI' : 'Read by the built-in rules (no AI)'}>
          {draft.source === 'ai' ? 'AI' : 'rules'}
        </span>
        <button type="button" onClick={onSave} title="Save (Enter)" aria-label="Save" className="p-1 text-[#30D158] hover:bg-black/[0.04] rounded-md cursor-pointer">
          <Check className="w-4 h-4" />
        </button>
        <button type="button" onClick={onCancel} title="Cancel (Esc)" aria-label="Cancel" className="p-1 text-[#8E8E93] hover:text-red-500 hover:bg-black/[0.04] rounded-md cursor-pointer">
          <X className="w-4 h-4" />
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-x-1 gap-y-1 -ml-2">
        <Slot icon={<Calendar className="w-3.5 h-3.5" />} title="Due date">
          <input type="date" aria-label="Due date" value={draft.dueDate || ''} onChange={(e) => set({ dueDate: e.target.value || undefined, dueTime: e.target.value ? draft.dueTime : undefined })} className={field} />
        </Slot>
        {draft.dueDate && (
          <Slot icon={<Clock className="w-3.5 h-3.5" />} title="Time">
            <input type="time" aria-label="Time" value={draft.dueTime || ''} onChange={(e) => set({ dueTime: e.target.value || undefined })} className={field} />
          </Slot>
        )}
        <Slot icon={<Timer className="w-3.5 h-3.5" />} title="Estimated duration (minutes)">
          <input
            type="number"
            aria-label="Duration in minutes"
            min={5}
            max={720}
            step={5}
            value={draft.duration ?? ''}
            onChange={(e) => set({ duration: e.target.value ? Math.max(5, Math.min(720, Number(e.target.value))) : undefined })}
            className={`${field} w-12 tabular-nums`}
          />
          <span className="text-[12px] text-[#8E8E93]">min</span>
        </Slot>
        <Slot icon={<Folder className="w-3.5 h-3.5" />} title="Project">
          <select aria-label="Project" value={draft.categoryId || ''} onChange={(e) => set({ categoryId: e.target.value || undefined })} className={field}>
            <option value="">—</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </Slot>
        <Slot icon={<Flag className="w-3.5 h-3.5" />} title="Priority">
          <select aria-label="Priority" value={draft.priority || ''} onChange={(e) => set({ priority: (e.target.value || undefined) as Priority | undefined })} className={field}>
            <option value="">—</option>
            <option value="high">high</option>
            <option value="medium">medium</option>
            <option value="low">low</option>
          </select>
        </Slot>
        <Slot icon={<Zap className="w-3.5 h-3.5" />} title="Energy: deep = hard thinking, shallow = admin, light = errands and sport">
          <select aria-label="Energy" value={draft.energyType || ''} onChange={(e) => set({ energyType: (e.target.value || undefined) as EnergyType | undefined })} className={field}>
            <option value="">—</option>
            <option value="deep">deep</option>
            <option value="shallow">shallow</option>
            <option value="light">light</option>
          </select>
        </Slot>
        <Slot icon={<Link2 className="w-3.5 h-3.5" />} title="Starts after">
          {draft.dependencies.map((id) => (
            <span key={id} className="inline-flex items-center gap-0.5 text-[13px] text-[var(--text-primary)]">
              {depTitle(id)}
              <button type="button" aria-label={`Remove ${depTitle(id)}`} onClick={() => set({ dependencies: draft.dependencies.filter((x) => x !== id) })} className="text-[#AEAEB2] hover:text-red-500 cursor-pointer">
                <X className="w-3 h-3" />
              </button>
            </span>
          ))}
          <select
            aria-label="Add a task this one waits for"
            value=""
            onChange={(e) => e.target.value && set({ dependencies: [...draft.dependencies, e.target.value] })}
            className={`${field} max-w-[160px] text-[#8E8E93]`}
          >
            <option value="">{draft.dependencies.length ? '+' : '—'}</option>
            {openTasks
              .filter((t) => !draft.dependencies.includes(t.id))
              .slice(0, 200)
              .map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
          </select>
        </Slot>
      </div>
      {draft.unmatchedDeps.length > 0 && <div className="text-[12px] text-[#FF9F0A]">No open task found for: {draft.unmatchedDeps.join(', ')}</div>}
    </div>
  );
};
