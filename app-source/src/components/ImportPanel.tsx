import React, { useEffect, useState } from 'react';
import { isArchived } from '../lib/archive';
import { FileText, X, Loader2, AlertTriangle, Check } from '../lib/icons';
import { useApp } from '../context/AppContext';
import { getAgentApiKey } from '../agent/apiKey';
import { extractPdfText, MAX_PAGES } from '../agent/pdfText';
import { extractCommitments } from '../agent/extract';
import { AmbiguousItem, CheckedItem, defaultSelected, ItemStatus, isValidIsoDate, normaliseTime } from '../agent/extractCheck';
import { appendAgentLog, updateAgentLog } from '../agent/log';
import { parseIcs } from '../agent/icsImport';
import { appendCourseNotes } from '../agent/courseNotes';
import { friendlyGeminiError } from '../agent/planner';
import { extractFromImages, ImageMode, MAX_IMAGES } from '../agent/extractImages';

interface Row extends CheckedItem {
  key: string;
  selected: boolean;
  origTitle: string;
  origDate: string | null;
  origTime: string | null;
}

interface Props {
  open: boolean;
  onClose: () => void;
  /** Files the user attached in the main box (PDF, images, .ics) */
  files: File[];
  /** What the user typed next to the files: describes the documents */
  hint: string;
  /** Long pasted text without files, read as a document */
  pastedText: string;
  /** Increase to start reading the files */
  runId: number;
  onCreated: (runId: string, count: number) => void;
}

const BADGE: Record<ItemStatus, { label: string; cls: string }> = {
  verified: { label: 'verified', cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' },
  unverified: { label: 'unverified', cls: 'bg-red-500/15 text-red-700 dark:text-red-300' },
  weekday_mismatch: { label: 'weekday mismatch', cls: 'bg-amber-500/20 text-amber-700 dark:text-amber-300' },
  calendar: { label: 'from calendar', cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' },
  undated: { label: 'no date in document', cls: 'bg-sky-500/15 text-sky-700 dark:text-sky-300' },
  from_image: { label: 'from image, check manually', cls: 'bg-sky-500/15 text-sky-700 dark:text-sky-300' },
  past: { label: 'past', cls: 'bg-black/10 dark:bg-white/10 text-[#6E6E73] dark:text-[#A1A1A6]' },
};

export const ImportPanel: React.FC<Props> = ({ open, onClose, files, hint, pastedText: pasted, runId: startRun, onCreated }) => {
  const { categories, tasks, addTask, addCategory } = useApp();
  const imageMode: ImageMode = 'content';
  const isImage = (f: File) => /^image\//.test(f.type);
  const isPdf = (f: File) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
  const isIcs = (f: File) => /\.ics$/i.test(f.name) || f.type === 'text/calendar';
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState('');
  const [notices, setNotices] = useState<string[]>([]);
  const [rows, setRows] = useState<Row[]>([]);
  const [ambiguous, setAmbiguous] = useState<AmbiguousItem[]>([]);
  const [categoryId, setCategoryId] = useState('');
  const [logId, setLogId] = useState<string | null>(null);
  const [doneMsg, setDoneMsg] = useState<string | null>(null);

  const NEW = '__new__';
  const AUTO = '__auto__';
  /** "Entrepreneurial Strategy (EPS)" -> "EPS"; "EPS" -> "EPS" */
  const shortCourse = (course: string) => {
    const m = (course || '').trim().match(/\(([^()]{2,14})\)\s*$/);
    return (m ? m[1] : (course || '').trim()).slice(0, 40);
  };
  const findCategoryFor = (course: string) => {
    const code = shortCourse(course).toLowerCase();
    const full = (course || '').trim().toLowerCase();
    if (!code) return undefined;
    return categories.find((c) => String(c.name).trim().toLowerCase() === code) || categories.find((c) => String(c.name).trim().toLowerCase() === full);
  };
  const [newCatName, setNewCatName] = useState('');
  const effectiveCategory = categoryId === NEW ? '' : categoryId;
  const [pendingNotes, setPendingNotes] = useState<string[]>([]);
  const canTarget = categoryId === NEW ? !!newCatName.trim() : !!categoryId;
  const courseCodes = Array.from(new Set(rows.map((r) => shortCourse(r.course)).filter(Boolean)));

  useEffect(() => {
    if (startRun > 0) readDocuments();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startRun]);

  const reset = () => {
    setRows([]);
    setAmbiguous([]);
    setNotices([]);
    setDoneMsg(null);
    setLogId(null);
    setPendingNotes([]);
  };

  const readDocuments = async () => {
    const key = getAgentApiKey();
    const needsModel = files.some((f) => !isIcs(f)) || !!pasted.trim();
    if (needsModel && !key) {
      setNotices(['An API key (Gemini or Claude) is required. Add one above.']);
      return;
    }
    if (files.length === 0 && !pasted.trim()) return;

    reset();
    setBusy(true);
    const msgs: string[] = [];
    const allRows: Row[] = [];
    const allAmbiguous: AmbiguousItem[] = [];
    let docsSent = 0;
    let unverified = 0;

    try {
      const docs: { name: string; tagged: string; plain: string }[] = [];

      for (const f of files.filter(isPdf)) {
        setStep(`Reading ${f.name}...`);
        try {
          const r = await extractPdfText(f);
          if (r.truncated) msgs.push(`${f.name}: ${r.pageCount} pages, only the first ${MAX_PAGES} were used.`);
          if (r.noReadableText) {
            msgs.push(`${f.name}: No readable text found in this PDF. Skipped.`);
            continue;
          }
          docs.push({ name: f.name, tagged: r.taggedText, plain: r.plainText });
        } catch (e: any) {
          msgs.push(`${f.name}: could not be read (${e?.message || 'unknown error'}). Skipped.`);
        }
      }

      if (pasted.trim()) {
        docs.push({ name: 'Pasted text', tagged: `[Page 1]\n${pasted.trim()}`, plain: pasted.trim() });
      }

      for (const d of docs) {
        setStep(`Extracting commitments from ${d.name}...`);
        try {
          const res = await extractCommitments(d.name, d.tagged, d.plain, key, hint);
          docsSent++;
          unverified += res.unverifiedCount;
          res.items.forEach((it, i) => {
            allRows.push({
              ...it,
              key: `${d.name}-${it.id}-${i}`,
              selected: defaultSelected(it),
              origTitle: it.title,
              origDate: it.date,
              origTime: it.time,
            });
          });
          allAmbiguous.push(...res.ambiguous.map((a) => ({ ...a, detail: `${d.name}: ${a.detail}` })));
        } catch (e: any) {
          msgs.push(`${d.name}: extraction failed (${friendlyGeminiError(e) || 'unknown error'}).`);
        }
      }

      // Calendar files (.ics): parsed on this device, no model call
      const icsFiles = files.filter(isIcs);
      if (icsFiles.length > 0) {
        const todayIso = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Berlin' });
        const endD = new Date(Date.now() + 120 * 86400000).toLocaleDateString('en-CA', { timeZone: 'Europe/Berlin' });
        const known = new Set(tasks.map((t) => (t.description || '').match(/ics:[^\s\]]+/)?.[0]).filter(Boolean) as string[]);
        for (const f of icsFiles) {
          setStep(`Reading calendar ${f.name}...`);
          try {
            const res = parseIcs(await f.text(), todayIso, endD);
            let dup = 0;
            res.events.forEach((ev, i) => {
              const marker = `ics:${ev.uid}@${ev.date}`;
              if (known.has(marker)) {
                dup++;
                return;
              }
              const deadlineish = /\b(deadline|due|submission|submit|abgabe|scadenza|exam|klausur)\b/i.test(ev.title);
              const kind = ev.time ? (deadlineish ? 'deadline' : 'event') : deadlineish ? 'deadline' : 'reminder';
              allRows.push({
                id: `ics${i}`,
                key: `ics-${f.name}-${i}`,
                course: res.calendarName || f.name.replace(/\.ics$/i, ''),
                title: ev.title,
                type: kind,
                kind,
                date: ev.date,
                time: ev.time,
                date_text: '',
                source_quote: [ev.location, ev.description].filter(Boolean).join(' | ').slice(0, 200),
                page: null,
                estimated_effort_hours: null,
                duration_minutes: ev.durationMinutes,
                location: ev.location,
                confidence: 'high',
                statuses: ['calendar'],
                fileName: `${f.name}|${marker}`,
                selected: true,
                origTitle: ev.title,
                origDate: ev.date,
                origTime: ev.time,
              } as Row);
            });
            msgs.push(`${f.name}: ${res.events.length - dup} upcoming events (next 120 days)${dup ? `, ${dup} already imported and skipped` : ''}.`);
            res.notes.forEach((n) => msgs.push(`${f.name}: ${n}`));
          } catch (e: any) {
            msgs.push(`${f.name}: could not be read as a calendar (${e?.message || 'unknown error'}).`);
          }
        }
      }

      const imageFiles = files.filter(isImage);
      if (imageFiles.length > 0) {
        setStep(`Reading ${imageFiles.length} screenshot${imageFiles.length === 1 ? '' : 's'}...`);
        try {
          if (imageFiles.length > MAX_IMAGES) msgs.push(`Only the first ${MAX_IMAGES} screenshots were used.`);
          docsSent++;
          const res = await extractFromImages(imageFiles, imageMode, key, hint);
          res.items.forEach((it, i) => {
            allRows.push({
              ...it,
              key: `img-${it.id}-${i}`,
              selected: false,
              origTitle: it.title,
              origDate: it.date,
              origTime: it.time,
            });
          });
          res.notes.forEach((n) => msgs.push(`Screenshots: ${n}`));
        } catch (e: any) {
          msgs.push(`Screenshots: extraction failed (${friendlyGeminiError(e) || 'unknown error'}).`);
        }
      }

      const entry = appendAgentLog({
        timestamp: new Date().toISOString(),
        request: 'Document import',
        kind: 'import',
        attempts: 1,
        validationFailures: [],
        proposedCount: allRows.length,
        appliedCount: 0,
        rejectedIds: [],
        documentsUploaded: files.length + (pasted.trim() ? 1 : 0),
        itemsExtracted: allRows.length,
        itemsFailingVerification: unverified,
        rowsEdited: 0,
        itemsCreated: 0,
        notes: msgs.map((m) => m.replace(/^[^:]+: /, '')),
      });
      setLogId(entry.id);
      const codes = Array.from(new Set(allRows.map((r) => shortCourse(r.course)).filter(Boolean)));
      const course = (allRows[0]?.course || '').trim();
      if (codes.length > 1) {
        setCategoryId(AUTO);
      } else if (course) {
        const match = findCategoryFor(course);
        if (match) setCategoryId(match.id);
        else {
          setCategoryId(NEW);
          setNewCatName(shortCourse(course));
        }
      }
      if (!course && allAmbiguous.length > 0 && files.length > 0) {
        setCategoryId(NEW);
        setNewCatName(files[0].name.replace(/\.[^.]+$/, '').slice(0, 40));
      }
      setRows(allRows);
      setAmbiguous(allAmbiguous);
      setNotices(msgs);
    } finally {
      setBusy(false);
      setStep('');
    }
  };

  const patchRow = (key: string, patch: Partial<Row>) =>
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  const addAmbiguousAsRow = (a: AmbiguousItem, i: number) => {
    const title = a.detail
      .replace(/^[^:]+\.pdf:\s*/i, '')
      .replace(/^No usable date:\s*/i, '')
      .replace(/\s*\((no date text|[^)]*)\)\s*$/i, '')
      .slice(0, 120);
    setRows((prev) => [
      ...prev,
      {
        id: `amb${i}`,
        key: `amb-${Date.now()}-${i}`,
        course: prev[0]?.course || '',
        title,
        type: 'other',
        date: null,
        time: null,
        date_text: '',
        source_quote: a.source_quote,
        page: a.page,
        estimated_effort_hours: null,
        confidence: 'low',
        statuses: ['undated'],
        fileName: a.detail.split(':')[0],
        selected: true,
        origTitle: title,
        origDate: null,
        origTime: null,
      } as Row,
    ]);
    setAmbiguous((prev) => prev.filter((_, j) => j !== i));
  };

  const resolveCategory = async (): Promise<string> => {
    if (categoryId === NEW) {
      const name = newCatName.trim();
      if (!name) return '';
      const id = await addCategory({ name, type: 'custom', color: '#FF9500' });
      setCategoryId(id);
      return id;
    }
    return categoryId;
  };

  const addAmbiguousAsNote = (a: AmbiguousItem, i: number) => {
    const title = a.detail
      .replace(/^[^:]+\.pdf:\s*/i, '')
      .replace(/^No usable date:\s*/i, '')
      .replace(/\s*\((no date text|[^)]*)\)\s*$/i, '');
    const line = `- ${title}${a.source_quote ? ` ("${a.source_quote}")` : ''}${a.page ? ` (p. ${a.page})` : ''}`;
    setPendingNotes((prev) => (prev.includes(line) ? prev : [...prev, line]));
    setAmbiguous((prev) => prev.filter((_, j) => j !== i));
  };

  const saveNotes = async () => {
    if (pendingNotes.length === 0) return;
    const id = await resolveCategory();
    if (!id) return;
    appendCourseNotes(id, pendingNotes);
    setDoneMsg(`Saved ${pendingNotes.length} ${pendingNotes.length === 1 ? 'note' : 'notes'} to the course notes.`);
    setPendingNotes([]);
    if (rows.length === 0 && ambiguous.length === 0) onClose();
  };

  const createSelected = async () => {
    const chosen = rows.filter((r) => r.selected && (r.date ? isValidIsoDate(r.date) : r.statuses.includes('from_image') || r.statuses.includes('undated')));
    if (chosen.length === 0) return;
    const catId = categoryId === AUTO ? 'auto' : await resolveCategory();
    if (!catId) return;
    const runId = 'run_' + Date.now();
    let created = 0;
    const autoCache = new Map<string, string>();
    const colors = ['#FF9500', '#5856D6', '#34C759', '#FF2D55', '#00C7BE'];
    const categoryForRow = async (course: string): Promise<string> => {
      if (categoryId !== AUTO) return catId;
      const code = shortCourse(course) || 'Imported';
      const key = code.toLowerCase();
      if (autoCache.has(key)) return autoCache.get(key)!;
      let id = findCategoryFor(code)?.id;
      if (!id) id = await addCategory({ name: code, type: 'custom', color: colors[autoCache.size % colors.length] });
      autoCache.set(key, id);
      return id;
    };
    for (const r of chosen) {
      const rowCat = await categoryForRow(r.course);
      const kind = r.kind || 'reminder';
      // Tempo has no separate item types: event = date + time, deadline = date only (high priority), reminder = date only
      const kindText = kind === 'event' ? 'Event' : kind === 'deadline' ? 'Deadline' : 'Reminder';
      // Tempo semantics: event = date + time; deadline = date only (time goes into the title); reminder = plain dated item
      const baseTitle = r.title.trim() || 'Untitled';
      const isDeadline = kind === 'deadline';
      const isEvent = kind === 'event';
      const title = isDeadline
        ? `${/^deadline\b/i.test(baseTitle) ? baseTitle : `Deadline: ${baseTitle}`}${r.time ? ` (by ${r.time})` : ''}`
        : baseTitle;
      await addTask({
        title,
        itemType: 'reminder',
        categoryId: rowCat,
        dueDate: r.date || undefined,
        dueTime: isEvent && r.time ? r.time : undefined,
        ...(isDeadline ? { priority: 'high' as const } : {}),
        ...(isEvent && r.time && r.duration_minutes ? { duration: r.duration_minutes } : {}),
        description: r.statuses.includes('calendar')
          ? `${kindText} from calendar${r.location ? `, ${r.location}` : ''}. [${r.fileName.split('|')[1] || ''}]`
          : `${kindText}. ` +
          (r.work_type && !isEvent ? `${r.work_type === 'group' ? 'Group' : 'Individual'} work${r.weight_percent != null ? `, ${r.weight_percent}% of grade` : ''}. ` : '') +
          `Created by agent: ${r.fileName}, page ${r.page ?? '?'} (run: ${runId})`,
      });
      created++;
    }
    const edited = rows.filter(
      (r) => r.title !== r.origTitle || r.date !== r.origDate || r.time !== r.origTime
    ).length;
    if (logId) updateAgentLog(logId, { itemsCreated: created, appliedCount: created, rowsEdited: edited });
    setDoneMsg(`Created ${created} ${created === 1 ? 'item' : 'items'} in your calendar${autoCache.size > 1 ? `, split across ${autoCache.size} categories` : ''}.`);
    setRows((prev) => prev.map((r) => ({ ...r, selected: false })));
    onCreated(runId, created);
    onClose();
  };

  const selectedCount = rows.filter((r) => r.selected).length;
  const inputCls =
    'px-2 py-1 text-xs rounded-lg bg-white/70 dark:bg-black/20 border border-[rgba(60,60,67,0.15)] dark:border-white/10 text-[#1C1C1E] dark:text-[#F5F5F7] focus:outline-none focus:border-[#0A84FF]';

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm" onClick={onClose}>
    <div
      className="relative w-full max-w-[96vw] max-h-[92vh] overflow-y-auto rounded-3xl bg-white dark:bg-[#1C1C1E] border border-black/10 dark:border-white/10 shadow-2xl p-5 space-y-3"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <FileText className="w-4 h-4 text-[#0A84FF]" />
          <h2 className="text-sm font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">Review what the agent found</h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="p-1.5 rounded-lg text-[#8E8E93] hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
      {busy && (
        <div className="flex items-center gap-2 text-xs text-[#1C1C1E] dark:text-[#F5F5F7]">
          <Loader2 className="w-4 h-4 animate-spin text-[#0A84FF]" />
          <span>{step || 'Working...'}</span>
        </div>
      )}

      {notices.map((n, i) => (
        <div key={i} className="flex items-start gap-2 text-[11px] p-2 rounded-lg bg-amber-500/10 text-[#1C1C1E] dark:text-[#F5F5F7]">
          <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0 mt-0.5" />
          <span>{n}</span>
        </div>
      ))}

      {rows.some((r) => r.work_type && (r.kind === 'deadline')) && (
        <div className="p-3 rounded-xl bg-black/5 dark:bg-white/5 space-y-1.5">
          <div className="flex items-center justify-between">
            <h3 className="text-[11px] font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">Deadlines flagged</h3>
            <span className="text-[10px] text-[#6E6E73] dark:text-[#A1A1A6]">
              {rows.filter((r) => r.work_type === 'group').length} group ·{' '}
              {rows.filter((r) => r.work_type === 'individual').length} individual
            </span>
          </div>
          {[...rows]
            .filter((r) => r.work_type)
            .sort((a, b) => (a.date || '').localeCompare(b.date || ''))
            .map((r) => (
              <div key={r.key} className="flex items-center gap-2 text-[11px] text-[#1C1C1E] dark:text-[#F5F5F7]">
                <span
                  className={`w-[72px] shrink-0 text-center px-1.5 py-0.5 rounded-full text-[10px] font-semibold ${
                    r.work_type === 'group'
                      ? 'bg-blue-500/15 text-blue-700 dark:text-blue-300'
                      : 'bg-blue-500/15 text-blue-700 dark:text-blue-300'
                  } ${r.work_type_stated ? '' : 'opacity-60'}`}
                  title={r.work_type_stated ? 'Stated in the document' : 'Assumed: the document does not mention group work'}
                >
                  {r.work_type === 'group' ? 'Group' : r.work_type_stated ? 'Individual' : 'Indiv. (assumed)'}
                </span>
                <span className="font-mono text-[#6E6E73] dark:text-[#A1A1A6]">{r.date || '-'}</span>
                <span className="truncate flex-1">{r.title}</span>
                {r.course && <span className="text-[10px] text-[#6E6E73] dark:text-[#A1A1A6]">{r.course}</span>}
                {r.weight_percent != null && <span className="text-[10px] font-semibold">{r.weight_percent}%</span>}
              </div>
            ))}
        </div>
      )}

      {(rows.length > 0 || pendingNotes.length > 0) && (
        <div className="space-y-3">
          {pendingNotes.length > 0 && (
            <div className="p-3 rounded-xl bg-black/5 dark:bg-white/5 space-y-1 text-[11px] text-[#1C1C1E] dark:text-[#F5F5F7]">
              <div className="font-semibold">Course notes to save ({pendingNotes.length})</div>
              {pendingNotes.map((n, i) => (
                <div key={i}>{n}</div>
              ))}
            </div>
          )}
          {rows.length > 0 && (
          <div className="overflow-x-auto rounded-xl border border-black/10 dark:border-white/10">
            <table className="w-full text-[11px] text-[#1C1C1E] dark:text-[#F5F5F7]">
              <thead className="bg-black/5 dark:bg-white/5 text-left">
                <tr>
                  <th className="p-2">
                    <input
                      type="checkbox"
                      title="Select all / none"
                      checked={rows.length > 0 && rows.every((r) => r.selected)}
                      onChange={(e) => setRows((prev) => prev.map((r) => ({ ...r, selected: e.target.checked })))}
                    />
                  </th>
                  <th className="p-2">Course</th>
                  <th className="p-2">Title</th>
                  <th className="p-2">Kind</th>
                  <th className="p-2">Work</th>
                  <th className="p-2">Weight</th>
                  <th className="p-2">Date</th>
                  <th className="p-2">Time</th>
                  <th className="p-2">Source quote</th>
                  <th className="p-2">Conf.</th>
                  <th className="p-2">Status</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.key} className="border-t border-black/5 dark:border-white/5 align-top">
                    <td className="p-2">
                      <input
                        type="checkbox"
                        checked={r.selected}
                        onChange={(e) => patchRow(r.key, { selected: e.target.checked })}
                      />
                    </td>
                    <td className="p-2 whitespace-nowrap">
                      <input
                        list="import-courses"
                        value={r.course}
                        placeholder=""
                        onChange={(e) => setRows((prev) => prev.map((x) => (x.key === r.key ? { ...x, course: e.target.value } : x)))}
                        className={`${inputCls} w-24 ${!r.course.trim() && r.selected ? 'border-red-500' : ''}`}
                      />
                    </td>
                    <td className="p-2">
                      <input
                        className={`${inputCls} w-40`}
                        value={r.title}
                        onChange={(e) => patchRow(r.key, { title: e.target.value })}
                      />
                    </td>
                    <td className="p-2">
                      <select
                        className={inputCls}
                        value={r.kind || 'reminder'}
                        onChange={(e) => patchRow(r.key, { kind: e.target.value })}
                      >
                        <option value="event">Event</option>
                        <option value="deadline">Deadline</option>
                        <option value="reminder">Reminder</option>
                      </select>
                    </td>
                    <td className="p-2">
                      <select
                        className={inputCls}
                        value={r.work_type || ''}
                        onChange={(e) => patchRow(r.key, { work_type: e.target.value || null, work_type_stated: true })}
                      >
                        <option value="">-</option>
                        <option value="group">Group</option>
                        <option value="individual">Individual</option>
                      </select>
                    </td>
                    <td className="p-2">{r.weight_percent != null ? `${r.weight_percent}%` : '-'}</td>
                    <td className="p-2">
                      <input
                        type="date"
                        className={inputCls}
                        value={r.date || ''}
                        onChange={(e) => patchRow(r.key, { date: e.target.value || null })}
                      />
                    </td>
                    <td className="p-2">
                      <input
                        type="time"
                        className={inputCls}
                        value={r.time || ''}
                        onChange={(e) => patchRow(r.key, { time: normaliseTime(e.target.value) })}
                      />
                    </td>
                    <td className="p-2 max-w-[200px] italic text-[#6E6E73] dark:text-[#A1A1A6]"><span className="line-clamp-2" title={r.source_quote}>"{r.source_quote}"</span></td>
                    <td className="p-2">{r.confidence}</td>
                    <td className="p-2 space-y-1">
                      {r.statuses.map((s) => (
                        <span key={s} className={`block w-fit px-1.5 py-0.5 rounded-full text-[10px] font-medium ${BADGE[s].cls}`}>
                          {BADGE[s].label}
                        </span>
                      ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          )}

          <datalist id="import-courses">
            {Array.from(new Set([...courseCodes, ...categories.map((c) => String(c.name))])).map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
          {categoryId === AUTO && rows.some((r) => r.selected && !r.course.trim()) && (
            <p className="text-[11px] text-red-600 dark:text-red-400">Some selected rows have no course. Type EPS or ENT in the Course column (red box) before creating.</p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <label className="text-[11px] text-[#6E6E73] dark:text-[#A1A1A6]">Course / category</label>
            <select
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className={inputCls}
            >
              <option value="" disabled>
                Choose a category...
              </option>
              {courseCodes.length > 1 && <option value={AUTO}>Auto: one category per course ({courseCodes.join(', ')})</option>}
              {categories.filter((c) => !isArchived('cat:' + c.id)).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
              <option value={NEW}>+ New category...</option>
            </select>
            {categoryId === NEW && (
              <input
                value={newCatName}
                onChange={(e) => setNewCatName(e.target.value)}
                placeholder=""
                className={`${inputCls} w-52`}
              />
            )}
            <button
              type="button"
              onClick={createSelected}
              disabled={selectedCount === 0 || !canTarget || (categoryId === AUTO && rows.some((r) => r.selected && !r.course.trim()))}
              className="ml-auto flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0A84FF] text-white text-xs font-semibold hover:bg-[#0071E3] transition cursor-pointer disabled:opacity-50"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Create selected ({selectedCount})</span>
            </button>
            {pendingNotes.length > 0 && (
              <button
                type="button"
                onClick={saveNotes}
                disabled={!canTarget || categoryId === AUTO}
                title={categoryId === AUTO ? 'Choose one category to save notes' : undefined}
                className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0A84FF] text-white text-xs font-semibold hover:bg-[#0071E3] transition cursor-pointer disabled:opacity-50"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Save {pendingNotes.length} to course notes</span>
              </button>
            )}
          </div>
        </div>
      )}

      {rows.length === 0 && !busy && logId && ambiguous.length === 0 && notices.length === 0 && (
        <p className="text-[11px] text-[#6E6E73] dark:text-[#A1A1A6]">No commitments found in the text.</p>
      )}

      {ambiguous.length > 0 && (
        <div className="space-y-1">
          <h3 className="text-[11px] font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
            Ambiguous (the document gives no usable date)
          </h3>
          {ambiguous.map((a, i) => (
            <div key={i} className="text-[11px] p-2 rounded-lg bg-black/5 dark:bg-white/5 text-[#1C1C1E] dark:text-[#F5F5F7]">
              <button
                type="button"
                onClick={() => addAmbiguousAsNote(a, i)}
                className="mr-1.5 px-1.5 py-0.5 rounded-md bg-[#0A84FF] text-white text-[10px] font-semibold hover:bg-[#0071E3] cursor-pointer"
                title="Save this as a note on the course instead of a task"
              >
                Add to course notes
              </button>
              <button
                type="button"
                onClick={() => addAmbiguousAsRow(a, i)}
                className="mr-2 px-1.5 py-0.5 rounded-md bg-[#0A84FF]/10 text-[#0A84FF] text-[10px] font-semibold hover:bg-[#0A84FF]/20 cursor-pointer"
                title="Add to the table above as an item without a date (you can set a date there)"
              >
                Add without date
              </button>
              {a.detail}
              {a.source_quote && <span className="italic text-[#6E6E73] dark:text-[#A1A1A6]"> "{a.source_quote}"</span>}
              {a.page ? <span> (p. {a.page})</span> : null}
            </div>
          ))}
        </div>
      )}

      {doneMsg && (
        <div className="text-xs p-2 rounded-lg bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">{doneMsg}</div>
      )}
    </div>
    </div>
  );
};
