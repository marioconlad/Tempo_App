import { useEffect, useRef } from 'react';
import { useApp } from '../context/AppContext';
import { calendarAvailable, syncCalendar, useCalendar } from '../lib/appleCalendar';

/** Keeps Tempo and Apple Calendar in step: on start, every 3 minutes, on focus, and a few seconds after you change items. */
export const CalendarSync: React.FC = () => {
  const { tasks, categories, updateTask, addTask } = useApp();
  const { settings } = useCalendar();
  const deps = useRef({ tasks, categories, updateTask, addTask });
  deps.current = { tasks, categories, updateTask, addTask };
  const on = calendarAvailable() && settings.enabled;

  useEffect(() => {
    if (!on) return;
    const run = () => syncCalendar(deps.current);
    run();
    const id = window.setInterval(run, 3 * 60 * 1000);
    window.addEventListener('focus', run);
    return () => {
      window.clearInterval(id);
      window.removeEventListener('focus', run);
    };
  }, [on]);

  useEffect(() => {
    if (!on) return;
    const t = window.setTimeout(() => syncCalendar(deps.current), 4000);
    return () => window.clearTimeout(t);
  }, [on, tasks]);

  return null;
};
