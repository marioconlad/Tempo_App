/** Free-text notes per course (category), stored on this device only. */
const KEY = 'tempo_course_notes';
const EVT = 'tempo-course-notes';

function readAll(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(KEY) || '{}') || {};
  } catch {
    return {};
  }
}

export function getCourseNotes(categoryId: string): string {
  return readAll()[categoryId] || '';
}

export function setCourseNotes(categoryId: string, text: string) {
  const all = readAll();
  if (text.trim()) all[categoryId] = text;
  else delete all[categoryId];
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {}
  window.dispatchEvent(new Event(EVT));
}

export function appendCourseNotes(categoryId: string, lines: string[]) {
  const cur = getCourseNotes(categoryId).trimEnd();
  setCourseNotes(categoryId, (cur ? cur + '\n' : '') + lines.join('\n'));
}

export const COURSE_NOTES_EVENT = EVT;
