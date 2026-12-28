import { Task } from '../types';

/**
 * Local alerts for dated items, computed on this device.
 * - Timed events (two alerts): 09:00 on the day (the evening before at 18:00 if the event starts before 10:00) and 15 minutes before the start.
 * - Deadlines (date only, high priority or titled "Deadline"): the evening before at 18:00 and the day itself at 09:00.
 * An alert that is overdue by up to 3 hours still fires (for example right after the app is opened).
 * Items with their own reminder switched on are skipped, so nothing fires twice.
 */
const ENABLED_KEY = 'tempo_deadline_alerts';
const SENT_KEY = 'tempo_alerts_sent';

export const alertsEnabled = (): boolean => {
  try {
    return localStorage.getItem(ENABLED_KEY) !== 'off';
  } catch {
    return true;
  }
};
export const setAlertsEnabled = (on: boolean) => {
  try {
    localStorage.setItem(ENABLED_KEY, on ? 'on' : 'off');
  } catch {}
};

const readSent = (): Record<string, number> => {
  try {
    return JSON.parse(localStorage.getItem(SENT_KEY) || '{}') || {};
  } catch {
    return {};
  }
};
const writeSent = (v: Record<string, number>) => {
  try {
    localStorage.setItem(SENT_KEY, JSON.stringify(v));
  } catch {}
};

const isDeadline = (t: Task) => !t.dueTime && (t.priority === 'high' || /^deadline\b/i.test(t.title || ''));

function at(dateIso: string, hh: number, mm: number): number {
  const [y, m, d] = dateIso.split('-').map(Number);
  return new Date(y, m - 1, d, hh, mm).getTime();
}

function minusDay(dateIso: string): string {
  const [y, m, d] = dateIso.split('-').map(Number);
  const dt = new Date(y, m - 1, d - 1);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

export interface DueAlert {
  key: string;
  title: string;
  body: string;
  taskId: string;
}

export function collectDueAlerts(tasks: Task[], now = Date.now()): DueAlert[] {
  if (!alertsEnabled()) return [];
  const sent = readSent();
  const out: DueAlert[] = [];
  const GRACE = 3 * 3600 * 1000;

  for (const t of tasks) {
    if (!t.dueDate || t.completed || t.status === 'completed' || t.wellbeing) continue;
    if (t.frequency && t.frequency !== 'once') continue;
    if (t.reminderEnabled && t.dueTime) continue;

    const candidates: { key: string; when: number; title: string; body: string }[] = [];
    if (t.dueTime) {
      const [hh, mm] = t.dueTime.split(':').map(Number);
      const early = hh >= 10;
      candidates.push({
        key: `${t.id}|${t.dueDate}|${t.dueTime}|early`,
        when: early ? at(t.dueDate, 9, 0) : at(minusDay(t.dueDate), 18, 0),
        title: `${early ? 'Today' : 'Tomorrow'} ${t.dueTime}: ${t.title}`,
        body: `Starts at ${t.dueTime}${early ? ' today' : ' tomorrow'}.`,
      });
      candidates.push({
        key: `${t.id}|${t.dueDate}|${t.dueTime}|pre`,
        when: at(t.dueDate, hh, mm) - 15 * 60000,
        title: `In 15 min: ${t.title}`,
        body: `Starts at ${t.dueTime}.`,
      });
    } else if (isDeadline(t)) {
      candidates.push({
        key: `${t.id}|${t.dueDate}|eve`,
        when: at(minusDay(t.dueDate), 18, 0),
        title: `Due tomorrow: ${t.title}`,
        body: `Deadline on ${t.dueDate}.`,
      });
      candidates.push({
        key: `${t.id}|${t.dueDate}|day`,
        when: at(t.dueDate, 9, 0),
        title: `Due today: ${t.title}`,
        body: t.description ? t.description.slice(0, 120) : `Deadline today (${t.dueDate}).`,
      });
    }
    for (const c of candidates) {
      if (sent[c.key]) continue;
      if (now >= c.when && now - c.when <= GRACE) out.push({ key: c.key, title: c.title, body: c.body, taskId: t.id });
    }
  }
  return out;
}

export function markAlertsSent(keys: string[], now = Date.now()) {
  const sent = readSent();
  keys.forEach((k) => (sent[k] = now));
  // drop records older than 30 days
  Object.keys(sent).forEach((k) => {
    if (now - sent[k] > 30 * 86400000) delete sent[k];
  });
  writeSent(sent);
}
