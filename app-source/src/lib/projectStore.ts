import { useEffect, useState } from 'react';

/**
 * Project pages (a small Notion/SharePoint inside Tempo).
 * - Pages, checklists and notes: localStorage (small, included in the JSON backup).
 * - Dropped files and their extracted text: IndexedDB on this device (room for real documents).
 * Nothing here is synced to Firebase. Text is only sent to the AI when you ask the agent a question,
 * and then only the few snippets that match.
 */
export interface CheckItem {
  id: string;
  text: string;
  done: boolean;
}
export interface DocMeta {
  id: string;
  name: string;
  type: string;
  size: number;
  addedAt: string;
  textChars: number; // 0 = no readable text (image, scan, unknown format)
}
export interface Note {
  id: string;
  title: string;
  html: string;
  updatedAt: string;
}
export interface ProjectPage {
  id: string; // 'cat:<categoryId>' for a category's page, 'p_<…>' for a free page
  categoryId?: string;
  title: string;
  icon: string; // emoji or '' (category pages use the category icon)
  checklist: CheckItem[];
  docs: DocMeta[];
  notes: Note[];
  createdAt: string;
  updatedAt: string;
}

const KEY = 'tempo_projects_v1';
const EVT = 'tempo-projects-changed';
export const uid = (p: string) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const now = () => new Date().toISOString();

const norm = (p: any): ProjectPage | null => {
  if (!p || typeof p !== 'object' || !p.id) return null;
  return {
    id: String(p.id),
    categoryId: p.categoryId ? String(p.categoryId) : undefined,
    title: String(p.title ?? 'Untitled'),
    icon: String(p.icon ?? ''),
    checklist: Array.isArray(p.checklist) ? p.checklist.filter((x: any) => x && x.id).map((x: any) => ({ id: String(x.id), text: String(x.text ?? ''), done: !!x.done })) : [],
    docs: Array.isArray(p.docs) ? p.docs.filter((x: any) => x && x.id) : [],
    notes: Array.isArray(p.notes) ? p.notes.filter((x: any) => x && x.id).map((n: any) => ({ id: String(n.id), title: String(n.title ?? ''), html: String(n.html ?? ''), updatedAt: String(n.updatedAt ?? now()) })) : [],
    createdAt: String(p.createdAt ?? now()),
    updatedAt: String(p.updatedAt ?? now()),
  };
};

export const loadPages = (): ProjectPage[] => {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(v) ? (v.map(norm).filter(Boolean) as ProjectPage[]) : [];
  } catch {
    return [];
  }
};
const savePages = (pages: ProjectPage[]) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(pages));
  } catch {
    alert('Tempo could not save: local storage is full. Remove some notes or export a backup.');
  }
  window.dispatchEvent(new Event(EVT));
};
export const replacePages = (raw: any) => {
  if (Array.isArray(raw)) savePages(raw.map(norm).filter(Boolean) as ProjectPage[]);
};

export function usePages() {
  const [p, setP] = useState(loadPages);
  useEffect(() => {
    const f = () => setP(loadPages());
    window.addEventListener(EVT, f);
    window.addEventListener('storage', f);
    return () => {
      window.removeEventListener(EVT, f);
      window.removeEventListener('storage', f);
    };
  }, []);
  return p;
}

/** Get the page, creating a category's page on first use. */
export const ensurePage = (id: string, init: Partial<ProjectPage>): ProjectPage => {
  const pages = loadPages();
  const found = pages.find((p) => p.id === id);
  if (found) return found;
  const page: ProjectPage = { id, title: 'Untitled', icon: '', checklist: [], docs: [], notes: [], createdAt: now(), updatedAt: now(), ...init };
  savePages([...pages, page]);
  return page;
};
export const updatePage = (id: string, fn: (p: ProjectPage) => ProjectPage) => {
  const pages = loadPages();
  if (!pages.some((p) => p.id === id)) return;
  savePages(pages.map((p) => (p.id === id ? { ...fn(p), updatedAt: now() } : p)));
};
export const createPage = (title: string, icon = '📁'): string => {
  const id = uid('p_');
  ensurePage(id, { title: title.trim() || 'Untitled', icon });
  return id;
};
export const deletePage = async (id: string) => {
  const page = loadPages().find((p) => p.id === id);
  if (page) for (const d of page.docs) await idbDel(d.id).catch(() => {});
  savePages(loadPages().filter((p) => p.id !== id));
};

// ---------------- IndexedDB for files + extracted text ------------------------
const DB = 'tempo_projects_files';
const STORE = 'files';
let dbp: Promise<IDBDatabase> | null = null;
const db = () =>
  (dbp ??= new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  }));
const tx = async <T,>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
  const d = await db();
  return new Promise((res, rej) => {
    const r = fn(d.transaction(STORE, mode).objectStore(STORE));
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
};
export interface StoredFile {
  blob: Blob;
  text: string;
}
export const idbPut = (id: string, v: StoredFile) => tx('readwrite', (s) => s.put(v, id));
export const idbGet = (id: string) => tx<StoredFile | undefined>('readonly', (s) => s.get(id));
export const idbDel = (id: string) => tx('readwrite', (s) => s.delete(id));

const textCache = new Map<string, string>();
export const docText = async (id: string): Promise<string> => {
  if (textCache.has(id)) return textCache.get(id)!;
  const v = await idbGet(id).catch(() => undefined);
  const t = v?.text || '';
  textCache.set(id, t);
  return t;
};

// ---------------- text extraction -------------------------------------------
const MAX_TEXT = 300_000;

/** Minimal ZIP reader (Office files are ZIPs). Uses the browser's built-in deflate. */
async function unzipEntries(buf: ArrayBuffer, want: (name: string) => boolean): Promise<{ name: string; text: string }[]> {
  const v = new DataView(buf);
  let eocd = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 66000); i--) {
    if (v.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return [];
  const count = v.getUint16(eocd + 10, true);
  let off = v.getUint32(eocd + 16, true);
  const out: { name: string; text: string }[] = [];
  const dec = new TextDecoder();
  for (let n = 0; n < count && off + 46 <= buf.byteLength; n++) {
    if (v.getUint32(off, true) !== 0x02014b50) break;
    const method = v.getUint16(off + 10, true);
    const csize = v.getUint32(off + 20, true);
    const nlen = v.getUint16(off + 28, true);
    const xlen = v.getUint16(off + 30, true);
    const clen = v.getUint16(off + 32, true);
    const local = v.getUint32(off + 42, true);
    const name = dec.decode(new Uint8Array(buf, off + 46, nlen));
    off += 46 + nlen + xlen + clen;
    if (!want(name)) continue;
    const lnlen = v.getUint16(local + 26, true);
    const lxlen = v.getUint16(local + 28, true);
    const data = new Uint8Array(buf, local + 30 + lnlen + lxlen, csize);
    let bytes: Uint8Array;
    if (method === 0) bytes = data;
    else if (method === 8) {
      const ds = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw' as any));
      bytes = new Uint8Array(await new Response(ds).arrayBuffer());
    } else continue;
    out.push({ name, text: dec.decode(bytes) });
  }
  return out;
}
const xmlText = (xml: string, paraTag: RegExp) =>
  xml
    .replace(paraTag, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();

export async function extractText(file: File): Promise<string> {
  const name = file.name.toLowerCase();
  try {
    if (name.endsWith('.pdf')) {
      const { extractPdfText } = await import('../agent/pdfText');
      return (await extractPdfText(file)).plainText.slice(0, MAX_TEXT);
    }
    if (/\.(txt|md|markdown|csv|tsv|json|html?|xml|ts|tsx|js|py|sql)$/.test(name) || file.type.startsWith('text/')) {
      const t = await file.text();
      return (/\.html?$/.test(name) ? t.replace(/<[^>]+>/g, ' ') : t).slice(0, MAX_TEXT);
    }
    if (name.endsWith('.docx')) {
      const e = await unzipEntries(await file.arrayBuffer(), (n) => n === 'word/document.xml');
      return e.map((x) => xmlText(x.text, /<\/w:p>/g)).join('\n').slice(0, MAX_TEXT);
    }
    if (name.endsWith('.pptx')) {
      const e = await unzipEntries(await file.arrayBuffer(), (n) => /^ppt\/slides\/slide\d+\.xml$/.test(n));
      e.sort((a, b) => parseInt(a.name.replace(/\D/g, ''), 10) - parseInt(b.name.replace(/\D/g, ''), 10));
      return e.map((x, i) => `[Slide ${i + 1}]\n` + xmlText(x.text, /<\/a:p>/g)).join('\n\n').slice(0, MAX_TEXT);
    }
    if (name.endsWith('.xlsx')) {
      const e = await unzipEntries(await file.arrayBuffer(), (n) => n === 'xl/sharedStrings.xml');
      return e.map((x) => xmlText(x.text, /<\/si>/g)).join('\n').slice(0, MAX_TEXT);
    }
  } catch (err) {
    console.warn('[Tempo] could not read text of', file.name, err);
  }
  return '';
}

export async function addFiles(pageId: string, files: File[]): Promise<number> {
  let n = 0;
  for (const f of files) {
    if (f.size > 50 * 1024 * 1024) {
      alert(`${f.name} is larger than 50 MB and was skipped.`);
      continue;
    }
    const id = uid('d_');
    const text = await extractText(f);
    await idbPut(id, { blob: f, text });
    textCache.set(id, text);
    const meta: DocMeta = { id, name: f.name, type: f.type, size: f.size, addedAt: now(), textChars: text.length };
    updatePage(pageId, (p) => ({ ...p, docs: [...p.docs, meta] }));
    n++;
  }
  return n;
}
export async function removeDoc(pageId: string, docId: string) {
  await idbDel(docId).catch(() => {});
  textCache.delete(docId);
  updatePage(pageId, (p) => ({ ...p, docs: p.docs.filter((d) => d.id !== docId) }));
}
export async function openDoc(docId: string, name: string) {
  const v = await idbGet(docId);
  if (!v) return alert('This file is no longer stored on this device.');
  // Mac app: hand the file to the system (Preview, Word, ...); a blob link can't open inside the app window
  const api = (window as any).electronAPI;
  if (api && typeof api.openFile === 'function') {
    const ok = await api.openFile(name, await v.blob.arrayBuffer()).catch(() => false);
    if (ok) return;
  }
  const url = URL.createObjectURL(v.blob);
  const a = document.createElement('a');
  a.href = url;
  if (!/\.(pdf|png|jpe?g|gif|webp|txt|md)$/i.test(name)) a.download = name;
  else a.target = '_blank';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

// ---------------- search (local, no AI) -------------------------------------
export const htmlToText = (html: string) => {
  const d = document.createElement('div');
  d.innerHTML = html.replace(/<(\/p|br|\/h[1-6]|\/li|\/blockquote|\/div)>/gi, '\n$&');
  return (d.textContent || '').replace(/\n{3,}/g, '\n\n').trim();
};

export interface Hit {
  pageId: string;
  pageTitle: string;
  kind: 'page' | 'checklist' | 'note' | 'doc' | 'task';
  itemId?: string;
  itemTitle: string;
  snippet: string;
  score: number;
}

const STOP = new Set('the a an and or of in on to for is are was what which who where when how do does did my me i it this that with from about any there have has find search show tell look up project projects page pages notes note docs doc documents document file files folder say says said'.split(' '));
export const terms = (q: string) =>
  q
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s.-]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1 && !STOP.has(w));

/** Splits text into ~600-char chunks and scores each by query-term hits. */
function bestChunks(text: string, ts: string[], max = 2): { snippet: string; score: number }[] {
  if (!text || !ts.length) return [];
  const paras = text.split(/\n+/);
  const chunks: string[] = [];
  let cur = '';
  for (const p of paras) {
    if ((cur + '\n' + p).length > 600 && cur) {
      chunks.push(cur);
      cur = p;
    } else cur = cur ? cur + '\n' + p : p;
  }
  if (cur) chunks.push(cur);
  return chunks
    .map((c) => {
      const l = c.toLowerCase();
      let s = 0;
      for (const t of ts) {
        const m = l.split(t).length - 1;
        if (m) s += 2 + Math.min(m, 5);
      }
      return { snippet: c.trim(), score: s };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, max);
}

export async function searchPages(query: string, pages: ProjectPage[] = loadPages(), limit = 12): Promise<Hit[]> {
  const ts = terms(query);
  if (!ts.length) return [];
  const hits: Hit[] = [];
  for (const p of pages) {
    const titleL = p.title.toLowerCase();
    const titleBoost = ts.some((t) => titleL.includes(t)) ? 3 : 0;
    if (titleBoost) hits.push({ pageId: p.id, pageTitle: p.title, kind: 'page', itemTitle: p.title, snippet: `Page "${p.title}"`, score: titleBoost });
    const cl = p.checklist.map((c) => `${c.done ? '[x]' : '[ ]'} ${c.text}`).join('\n');
    bestChunks(cl, ts, 1).forEach((c) => hits.push({ pageId: p.id, pageTitle: p.title, kind: 'checklist', itemTitle: 'Checklist', snippet: c.snippet, score: c.score + titleBoost }));
    for (const n of p.notes) {
      const body = (n.title ? n.title + '\n' : '') + htmlToText(n.html);
      bestChunks(body, ts).forEach((c) => hits.push({ pageId: p.id, pageTitle: p.title, kind: 'note', itemId: n.id, itemTitle: n.title || 'Untitled note', snippet: c.snippet, score: c.score + titleBoost }));
    }
    for (const d of p.docs) {
      const nameHit = ts.some((t) => d.name.toLowerCase().includes(t)) ? 3 : 0;
      const txt = await docText(d.id);
      const ch = bestChunks(txt, ts);
      if (ch.length) ch.forEach((c) => hits.push({ pageId: p.id, pageTitle: p.title, kind: 'doc', itemId: d.id, itemTitle: d.name, snippet: c.snippet, score: c.score + nameHit + titleBoost }));
      else if (nameHit) hits.push({ pageId: p.id, pageTitle: p.title, kind: 'doc', itemId: d.id, itemTitle: d.name, snippet: txt.slice(0, 400) || '(no readable text)', score: nameHit + titleBoost });
    }
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, limit);
}

/** Overview of a page for the agent: what's in it. */
export const pageOutline = (p: ProjectPage) =>
  [
    `Page: ${p.title}`,
    p.checklist.length ? `Checklist: ${p.checklist.map((c) => (c.done ? '✓ ' : '• ') + c.text).join('; ')}` : 'Checklist: empty',
    p.notes.length ? `Notes: ${p.notes.map((n) => n.title || 'Untitled').join('; ')}` : 'Notes: none',
    p.docs.length ? `Documents: ${p.docs.map((d) => d.name).join('; ')}` : 'Documents: none',
  ].join('\n');
