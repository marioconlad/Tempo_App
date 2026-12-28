import React, { useState } from 'react';
import { useApp } from '../context/AppContext';
import { calendarAvailable, connectCalendar, disconnectCalendar, syncCalendar, useCalendar } from '../lib/appleCalendar';

const ago = (iso?: string) => {
  if (!iso) return '';
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
};

/** Settings block: connect Apple Calendar (two-way). */
export const CalendarSettings: React.FC = () => {
  const { tasks, categories, updateTask, addTask } = useApp();
  const { settings, events } = useCalendar();
  const [busy, setBusy] = useState(false);
  const available = calendarAvailable();
  const cals = Array.from(new Set(events.filter((e) => !e.tempo).map((e) => e.calendar)));

  const connect = async () => {
    setBusy(true);
    try {
      const s = await connectCalendar();
      if (s.enabled) await syncCalendar({ tasks, categories, updateTask, addTask });
    } finally {
      setBusy(false);
    }
  };
  const syncNow = async () => {
    setBusy(true);
    try {
      await syncCalendar({ tasks, categories, updateTask, addTask });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="p-4 rounded-xl apple-subpanel space-y-2.5">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">📅 Apple Calendar</span>
        {available && settings.enabled && (
          <button type="button" onClick={disconnectCalendar} className="text-[11px] text-[#8E8E93] hover:text-[var(--text-primary)] cursor-pointer">
            Disconnect
          </button>
        )}
      </div>
      {!available ? null : settings.enabled ? (
        <>
          <p className="text-[11px] text-[#6E6E73] dark:text-[#A1A1A6] leading-relaxed">
            Connected{settings.lastSync ? ` · synced ${ago(settings.lastSync)}` : ''}
            {cals.length ? ` · reading ${cals.join(', ')}` : ''}
          </p>
          <button
            type="button"
            onClick={syncNow}
            disabled={busy}
            className="px-3 py-1.5 rounded-lg bg-black/5 dark:bg-white/10 text-xs font-medium text-[#1C1C1E] dark:text-[#F5F5F7] hover:bg-black/10 cursor-pointer disabled:opacity-50"
          >
            {busy ? 'Syncing…' : 'Sync now'}
          </button>
        </>
      ) : (
        <button
          type="button"
          onClick={connect}
          disabled={busy}
          className="px-3 py-1.5 rounded-lg bg-black/5 dark:bg-white/10 text-xs font-semibold text-[#1C1C1E] dark:text-[#F5F5F7] hover:bg-black/10 cursor-pointer disabled:opacity-50"
        >
          {busy ? 'Waiting for macOS…' : 'Connect Apple Calendar'}
        </button>
      )}
      {settings.lastError && <p className="text-[11px] text-red-500 leading-relaxed">{settings.lastError}</p>}
    </div>
  );
};
