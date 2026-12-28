import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, Bold, Code, ChevronDown, ChevronUp, Highlighter, MessageSquare, MessageSquarePlus, SquareArrowOutUpRight, Heading1, ImagePlus, Printer, Heading2, Italic, List, ListOrdered, Minus, Quote, Search, Table, Tag, Trash2, Type, X } from '../lib/icons';
import { NoteTag, NOTE_TAG_COLORS, addNoteTag, chipHtml, deleteNoteTag, loadNoteTags, recolorNoteTag, setNoteTagColor, syncChipColors, useNoteTags } from '../lib/noteTags';
import { Note } from '../lib/projectStore';
import { markdownToHtml, sanitizeHtml } from '../lib/richPaste';
import { htmlForSave, hydrateImages, storeImage } from '../lib/noteImages';
import { printNote } from '../lib/printNote';

/** Document-style note: title + rich text body. Saves as you type. Markdown shortcuts: "# ", "## ", "- ", "1. ", "> ". */
export const NoteEditor: React.FC<{
  note: Note;
  pageTitle: string;
  onChange: (patch: Partial<Note>) => void;
  onBack: () => void;
  onDelete: () => void;
  /** Open this note in its own window */
  onPopOut?: () => void;
  /** Shown in its own window: no back link */
  standalone?: boolean;
}> = ({ note, pageTitle, onChange, onBack, onDelete, onPopOut, standalone }) => {
  const body = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = titleRef.current;
    if (el) el.style.height = el.scrollHeight + 'px';
  }, [note.id]);

  // ---------- word count ----------
  const [words, setWords] = useState(0);
  const [selWords, setSelWords] = useState(0);
  const countOf = (t: string) => (t.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu) || []).length;
  const countSoon = useRef<number | null>(null);
  const recount = () => {
    if (countSoon.current) window.clearTimeout(countSoon.current);
    countSoon.current = window.setTimeout(() => setWords(countOf(body.current?.innerText || '')), 250);
  };
  useEffect(() => {
    const f = () => {
      const sel = window.getSelection();
      setSelWords(sel && !sel.isCollapsed && body.current?.contains(sel.anchorNode) ? countOf(sel.toString()) : 0);
    };
    document.addEventListener('selectionchange', f);
    return () => document.removeEventListener('selectionchange', f);
  }, []);
  const timer = useRef<number | null>(null);
  // tag picker: insert at the caret, or replace a clicked chip
  const [picker, setPicker] = useState<{ x: number; y: number; chip?: HTMLElement } | null>(null);
  const savedRange = useRef<Range | null>(null);

  // Load content once per note (not on every save, so the caret never jumps)
  useEffect(() => {
    if (body.current) {
      body.current.innerHTML = note.html || '<p><br></p>';
      syncChipColors(body.current);
      hydrateImages(body.current);
      renumber();
      setWords(countOf(body.current.innerText || ''));
    }
    if (!note.title && !note.html) setTimeout(() => (document.getElementById('note-title') as HTMLTextAreaElement | null)?.focus(), 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note.id]);

  const flush = () => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = null;
    if (body.current) onChange({ html: htmlForSave(body.current) });
  };
  const scheduleSave = () => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(flush, 400);
  };
  useEffect(() => () => flush(), []); // save on unmount

  // Numbered lists keep counting across everything in between (text, headings, bullets), like Word. Only a divider line or table, or a list started by typing "1.", restarts at 1
  function renumber() {
    const root = body.current;
    if (!root) return;
    // top-level numbered lists in reading order (not the ones inside a list item)
    const ols = Array.from(root.querySelectorAll('ol')).filter((o) => !o.parentElement?.closest('li'));
    let prev: HTMLOListElement | null = null;
    for (const ol of ols) {
      let start = 0;
      if (prev) {
        const r = document.createRange();
        r.setStartAfter(prev);
        r.setEndBefore(ol);
        const between = r.cloneContents();
        const empty = !ol.hasAttribute('data-restart') && !between.querySelector('hr,table');
        if (empty) start = (prev.hasAttribute('start') ? prev.start : 1) + Array.from(prev.children).filter((c) => c.tagName === 'LI').length;
      }
      if (start > 1) {
        if (ol.getAttribute('start') !== String(start)) ol.setAttribute('start', String(start));
      } else if (ol.hasAttribute('start')) ol.removeAttribute('start');
      prev = ol;
    }
  }

  // ---------- pictures ----------
  const fileInput = useRef<HTMLInputElement>(null);
  const insertImages = async (files: File[] | FileList) => {
    const list = Array.from(files).filter((f) => f.type.startsWith('image/'));
    if (!list.length) return false;
    body.current?.focus();
    for (const f of list) {
      const { id, url } = await storeImage(f);
      document.execCommand('insertHTML', false, `<p><img data-img="${id}" src="${url}" alt=""></p><p><br></p>`);
    }
    scheduleSave();
    return true;
  };
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (picker) {
          setPicker(null);
          return;
        }
        if (findOpen) {
          closeFind();
          return;
        }
        flush();
        onBack();
      }
    };
    window.addEventListener('keydown', f);
    return () => window.removeEventListener('keydown', f);
  });

  // ---------- find & replace (⌘F) ----------
  const scroller = useRef<HTMLDivElement>(null);
  const findInput = useRef<HTMLInputElement>(null);
  const [findOpen, setFindOpen] = useState(false);
  const [showReplace, setShowReplace] = useState(false);
  const [fq, setFq] = useState('');
  const [rq, setRq] = useState('');
  const [hits, setHits] = useState<Range[]>([]);
  const [hi, setHi] = useState(0);
  const hasHL = typeof (window as any).CSS !== 'undefined' && !!(CSS as any).highlights;
  const paint = (list: Range[], cur: number) => {
    if (!hasHL) return;
    const H = (window as any).Highlight;
    (CSS as any).highlights.set('tfind', new H(...list));
    (CSS as any).highlights.set('tfind-cur', list[cur] ? new H(list[cur]) : new H());
  };
  const findAll = (q: string): Range[] => {
    const root = body.current;
    if (!root || !q) return [];
    const nodes: Text[] = [];
    const starts: number[] = [];
    let all = '';
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let n: Node | null;
    while ((n = w.nextNode())) {
      nodes.push(n as Text);
      starts.push(all.length);
      all += (n as Text).data;
    }
    const hay = all.toLowerCase();
    const needle = q.toLowerCase();
    const at = (pos: number, end = false): [Text, number] => {
      let i = nodes.length - 1;
      while (i > 0 && (end ? starts[i] >= pos : starts[i] > pos)) i--;
      return [nodes[i], pos - starts[i]];
    };
    const out: Range[] = [];
    let i = hay.indexOf(needle);
    while (i >= 0 && out.length < 2000) {
      const r = document.createRange();
      const [sn, so] = at(i);
      const [en, eo] = at(i + needle.length, true);
      r.setStart(sn, so);
      r.setEnd(en, eo);
      out.push(r);
      i = hay.indexOf(needle, i + needle.length);
    }
    return out;
  };
  const reveal = (r?: Range) => {
    const sc = scroller.current;
    if (!r || !sc) return;
    const b = r.getBoundingClientRect();
    const v = sc.getBoundingClientRect();
    if (b.top < v.top + 60 || b.bottom > v.bottom - 40) sc.scrollBy({ top: b.top - v.top - v.height / 3, behavior: 'smooth' });
  };
  const runFind = (q: string, keep = hi) => {
    const list = findAll(q);
    const cur = list.length ? Math.min(keep, list.length - 1) : 0;
    setHits(list);
    setHi(cur);
    paint(list, cur);
    return { list, cur };
  };
  const step = (d: number) => {
    const { list } = runFind(fq);
    if (!list.length) return;
    const cur = (hi + d + list.length) % list.length;
    setHi(cur);
    paint(list, cur);
    reveal(list[cur]);
  };
  const openFind = (withReplace = false) => {
    const sel = window.getSelection();
    const picked = sel && !sel.isCollapsed && body.current?.contains(sel.anchorNode) ? sel.toString().trim() : '';
    setFindOpen(true);
    if (withReplace) setShowReplace(true);
    if (picked && picked.length < 80 && !picked.includes('\n')) {
      setFq(picked);
      const { list, cur } = runFind(picked, 0);
      reveal(list[cur]);
    }
    setTimeout(() => {
      findInput.current?.focus();
      findInput.current?.select();
    }, 0);
  };
  const closeFind = () => {
    setFindOpen(false);
    if (hasHL) {
      (CSS as any).highlights.delete('tfind');
      (CSS as any).highlights.delete('tfind-cur');
    }
    setHits([]);
  };
  const replaceRange = (r: Range, text: string) => {
    const sel = window.getSelection();
    if (!sel) return;
    sel.removeAllRanges();
    sel.addRange(r);
    if (text) document.execCommand('insertText', false, text);
    else document.execCommand('delete');
  };
  const replaceOne = () => {
    const { list, cur } = runFind(fq);
    if (!list[cur]) return;
    body.current?.focus({ preventScroll: true });
    replaceRange(list[cur], rq);
    scheduleSave();
    const again = runFind(fq, cur);
    reveal(again.list[again.cur]);
    findInput.current?.focus({ preventScroll: true });
  };
  const replaceAll = () => {
    const list = findAll(fq);
    if (!list.length) return;
    body.current?.focus({ preventScroll: true });
    for (let i = list.length - 1; i >= 0; i--) replaceRange(list[i], rq);
    window.getSelection()?.removeAllRanges();
    scheduleSave();
    runFind(fq, 0);
  };
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      const k = e.key.toLowerCase();
      if (k === 'f' && !e.shiftKey) {
        e.preventDefault();
        openFind(e.altKey);
      } else if ((k === 'h' && e.shiftKey) || (k === 'f' && e.shiftKey)) {
        e.preventDefault();
        openFind(true);
      } else if (k === 'g' && findOpen) {
        e.preventDefault();
        step(e.shiftKey ? -1 : 1);
      }
    };
    window.addEventListener('keydown', f);
    return () => window.removeEventListener('keydown', f);
  });
  useEffect(() => () => {
    if (hasHL) {
      (CSS as any).highlights.delete('tfind');
      (CSS as any).highlights.delete('tfind-cur');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---------- margin notes panel: collapsed by default ----------
  const [showNotes, setShowNotes] = useState(() => {
    try {
      return localStorage.getItem('tempo_note_margin_v1') === '1';
    } catch {
      return false;
    }
  });
  const showNotesRef = useRef(showNotes);
  showNotesRef.current = showNotes;
  const toggleNotes = () =>
    setShowNotes((v) => {
      try {
        localStorage.setItem('tempo_note_margin_v1', v ? '0' : '1');
      } catch {
        /* ignore */
      }
      setTimeout(scanNotes, 30);
      return !v;
    });

  // ---------- text size ----------
  const SIZES = [
    ['Small', '13px'],
    ['Normal', ''],
    ['Large', '20px'],
    ['Huge', '28px'],
  ] as const;
  const [sizeOpen, setSizeOpen] = useState(false);
  const setSize = (px: string) => {
    setSizeOpen(false);
    const root = body.current;
    const sel = window.getSelection();
    if (!root || !sel || !sel.rangeCount || !root.contains(sel.anchorNode)) return;
    if (sel.isCollapsed) {
      // no selection: size the whole paragraph
      const n = sel.anchorNode!;
      const block = ((n.nodeType === Node.ELEMENT_NODE ? (n as HTMLElement) : n.parentElement)?.closest('p,div,li,h1,h2,h3,blockquote,td,th') as HTMLElement | null) || null;
      if (block && block !== root) {
        block.style.fontSize = px;
        block.querySelectorAll<HTMLElement>('[style*="font-size"]').forEach((x) => x.style.removeProperty('font-size'));
        if (!block.getAttribute('style')) block.removeAttribute('style');
      }
    } else {
      document.execCommand('styleWithCSS', false, 'false');
      document.execCommand('fontSize', false, '7');
      root.querySelectorAll('font[size="7"]').forEach((f) => {
        const span = document.createElement('span');
        if (px) span.style.fontSize = px;
        span.append(...Array.from(f.childNodes));
        span.querySelectorAll<HTMLElement>('[style*="font-size"]').forEach((x) => x.style.removeProperty('font-size'));
        if (!span.getAttribute('style')) f.replaceWith(...Array.from(span.childNodes));
        else f.replaceWith(span);
      });
    }
    scheduleSave();
  };

  const cmd = (c: string, v?: string) => {
    body.current?.focus();
    // heading / text / quote on a list line: take the line out of the list first
    if (c === 'formatBlock') {
      const n = window.getSelection()?.anchorNode;
      const li = (n?.nodeType === Node.TEXT_NODE ? n.parentElement : (n as HTMLElement | null))?.closest('li');
      const list = li?.parentElement;
      if (li && list && body.current?.contains(li) && /^(OL|UL)$/.test(list.tagName)) {
        document.execCommand(list.tagName === 'OL' ? 'insertOrderedList' : 'insertUnorderedList');
      }
    }
    document.execCommand(c, false, v);
    renumber();
    scheduleSave();
  };

  // ---------- highlighter ----------
  const HIGHLIGHTS = ['#FFF1A8', '#D5F2C8', '#FBD5E3', '#D3E6FB'];
  const [hlOpen, setHlOpen] = useState(false);
  const highlight = (color: string | null) => {
    setHlOpen(false);
    body.current?.focus();
    document.execCommand('styleWithCSS', false, 'true');
    document.execCommand('hiliteColor', false, color || 'transparent');
    document.execCommand('styleWithCSS', false, 'false');
    if (!color) body.current?.querySelectorAll<HTMLElement>('[style*="background-color: transparent"]').forEach((x) => x.style.removeProperty('background-color'));
    scheduleSave();
  };

  // ---------- margin notes (what you reference) ----------
  // A note is stored in the text itself: <span class="tnote" data-nid=".." data-note="..">quoted words</span>
  interface MNote { id: string; text: string; quote: string; top: number }
  const [mnotes, setMnotes] = useState<MNote[]>([]);
  const [activeNote, setActiveNote] = useState<string | null>(null);
  const [focusNote, setFocusNote] = useState<string | null>(null);
  // clicking the underlined words opens the note right there
  const [pop, setPop] = useState<{ id: string; x: number; y: number } | null>(null);
  useEffect(() => {
    if (!pop) return;
    const close = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('.tnote-pop') || t.closest('span.tnote')) return;
      setPop(null);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && (e.stopImmediatePropagation(), setPop(null));
    // listen from the next tick, so the click that opened it does not close it
    const t = window.setTimeout(() => document.addEventListener('mousedown', close), 0);
    window.addEventListener('keydown', esc, true);
    return () => {
      window.clearTimeout(t);
      document.removeEventListener('mousedown', close);
      window.removeEventListener('keydown', esc, true);
    };
  }, [pop]);
  const row = useRef<HTMLDivElement>(null);
  const scanNotes = () => {
    const root = body.current;
    const r0 = row.current?.getBoundingClientRect().top ?? 0;
    if (!root) return;
    const seen = new Map<string, MNote>();
    root.querySelectorAll<HTMLElement>('span.tnote[data-nid]').forEach((el) => {
      const id = el.dataset.nid!;
      const n = seen.get(id);
      if (n) n.quote += el.textContent || '';
      else seen.set(id, { id, text: el.dataset.note || '', quote: el.textContent || '', top: el.getBoundingClientRect().top - r0 });
    });
    // stack cards so they do not overlap
    let last = -Infinity;
    const list = Array.from(seen.values()).sort((a, b) => a.top - b.top);
    list.forEach((n) => {
      n.top = Math.max(n.top, last + 8);
      last = n.top + 64 + Math.min(4, Math.ceil(n.text.length / 32)) * 18;
    });
    setMnotes((prev) =>
      prev.length === list.length && prev.every((p, i) => p.id === list[i].id && p.text === list[i].text && p.quote === list[i].quote && Math.abs(p.top - list[i].top) < 1) ? prev : list
    );
  };
  const scanSoon = useRef<number | null>(null);
  const rescan = () => {
    if (scanSoon.current) window.clearTimeout(scanSoon.current);
    scanSoon.current = window.setTimeout(scanNotes, 400);
  };
  useEffect(() => {
    const t = window.setTimeout(scanNotes, 50);
    window.addEventListener('resize', rescan);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('resize', rescan);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note.id]);
  const spansOf = (id: string) => Array.from(body.current?.querySelectorAll<HTMLElement>(`span.tnote[data-nid="${id}"]`) || []);
  const addMarginNote = () => {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !body.current?.contains(sel.anchorNode)) {
      window.alert('Select the words you want to note first.');
      return;
    }
    const id = 'n' + Date.now().toString(36);
    body.current.focus();
    // createLink wraps any selection (also across paragraphs) and can be undone; then turn the links into note spans
    document.execCommand('createLink', false, 'tnote:' + id);
    body.current.querySelectorAll<HTMLAnchorElement>(`a[href="tnote:${id}"]`).forEach((a) => {
      const span = document.createElement('span');
      span.className = 'tnote';
      span.dataset.nid = id;
      span.dataset.note = '';
      span.append(...Array.from(a.childNodes));
      a.replaceWith(span);
    });
    sel.removeAllRanges();
    scheduleSave();
    scanNotes();
    setActiveNote(id);
    if (showNotesRef.current) setFocusNote(id);
    else {
      // notes panel is closed: write the note in a small box under the words
      const el = spansOf(id).pop();
      const r = el?.getBoundingClientRect();
      if (r) setPop({ id, x: Math.min(r.left, window.innerWidth - 300), y: r.bottom + 6 });
    }
  };
  const setNoteText = (id: string, text: string) => {
    spansOf(id).forEach((el) => (el.dataset.note = text));
    if (mnotes.some((n) => n.id === id)) setMnotes((l) => l.map((n) => (n.id === id ? { ...n, text } : n)));
    else scanNotes();
    scheduleSave();
  };
  const removeMarginNote = (id: string) => {
    spansOf(id).forEach((el) => el.replaceWith(...Array.from(el.childNodes)));
    body.current?.normalize();
    setActiveNote(null);
    scheduleSave();
    scanNotes();
  };
  useEffect(() => {
    body.current?.querySelectorAll('span.tnote.on').forEach((el) => el.classList.remove('on'));
    if (activeNote) spansOf(activeNote).forEach((el) => el.classList.add('on'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeNote, mnotes]);

  // ---------- tables ----------
  const [cell, setCell] = useState<HTMLTableCellElement | null>(null);
  useEffect(() => {
    const f = () => {
      const n = window.getSelection()?.anchorNode;
      const el = (n && (n.nodeType === Node.ELEMENT_NODE ? (n as HTMLElement) : n.parentElement)) || null;
      const td = el?.closest('td,th') as HTMLTableCellElement | null;
      setCell(td && body.current?.contains(td) ? td : null);
    };
    document.addEventListener('selectionchange', f);
    return () => document.removeEventListener('selectionchange', f);
  }, []);
  const caretIn = (el: HTMLElement) => {
    const r = document.createRange();
    r.selectNodeContents(el);
    r.collapse(true);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(r);
  };
  const copyOut = (e: React.ClipboardEvent, cut: boolean) => {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount || !body.current?.contains(sel.anchorNode)) return;
    const div = document.createElement('div');
    for (let i = 0; i < sel.rangeCount; i++) div.appendChild(sel.getRangeAt(i).cloneContents());
    e.preventDefault();
    e.clipboardData.setData('text/html', `<div data-tempo-note="1">${div.innerHTML}</div>`);
    e.clipboardData.setData('text/plain', sel.toString());
    if (cut) { document.execCommand('delete'); scheduleSave(); }
  };
  // code look: monospace, red, bold. Select text (or just click in a word) and press the button or ⌘E; again to undo.
  const toggleCode = () => {
    body.current?.focus();
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount) return;
    const at = (n: Node | null) => ((n && (n.nodeType === Node.ELEMENT_NODE ? (n as HTMLElement) : n.parentElement)) as HTMLElement | null)?.closest('code') as HTMLElement | null;
    const inCode = at(sel.anchorNode);
    if (inCode && body.current?.contains(inCode)) {
      const t = document.createTextNode(inCode.textContent || '');
      inCode.replaceWith(t);
      const r = document.createRange();
      r.selectNodeContents(t);
      sel.removeAllRanges();
      sel.addRange(r);
      scheduleSave();
      return;
    }
    if (sel.isCollapsed) sel.modify('extend', 'backward', 'word'); // a click inside a word: take that word
    const txt = sel.toString();
    if (!txt.trim()) return;
    const esc2 = txt.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    document.execCommand('insertHTML', false, `<code>${esc2}</code>&#8203;`);
    scheduleSave();
  };
  const insertTable = () => {
    // plain cells only: no grey header row that can't take rows or turns text bold
    const row = '<tr>' + '<td><br></td>'.repeat(3) + '</tr>';
    cmd('insertHTML', `<table><tbody>${row}${row}${row}</tbody></table><p><br></p>`);
  };
  const tableOp = (op: 'row' | 'col' | 'delRow' | 'delCol' | 'delTable') => {
    // use the live caret cell (the saved one can be a moment behind)
    const sn = window.getSelection()?.anchorNode;
    const live = ((sn && (sn.nodeType === Node.ELEMENT_NODE ? (sn as HTMLElement) : sn.parentElement)) as HTMLElement | null)?.closest('td,th') as HTMLTableCellElement | null;
    const td = live && body.current?.contains(live) ? live : cell;
    const table = td?.closest('table');
    if (!td || !table) return;
    const tr = td.parentElement as HTMLTableRowElement;
    const idx = td.cellIndex;
    if (op === 'row') {
      const nr = document.createElement('tr');
      for (let i = 0; i < tr.cells.length; i++) nr.appendChild(Object.assign(document.createElement('td'), { innerHTML: '<br>' }));
      if (tr.parentElement?.tagName === 'THEAD') {
        const tb = table.tBodies[0] || table.appendChild(document.createElement('tbody'));
        tb.insertBefore(nr, tb.firstChild);
      } else tr.after(nr);
      caretIn(nr.cells[Math.min(idx, nr.cells.length - 1)]);
    } else if (op === 'col') {
      Array.from(table.rows).forEach((r) => {
        const ref = r.cells[idx];
        const c = document.createElement(r.parentElement?.tagName === 'THEAD' ? 'th' : 'td');
        c.innerHTML = '<br>';
        ref ? ref.after(c) : r.appendChild(c);
      });
      caretIn(tr.cells[idx + 1]);
    } else if (op === 'delRow') {
      if (table.rows.length <= 1) table.remove();
      else {
        const next = (tr.nextElementSibling || tr.previousElementSibling) as HTMLTableRowElement | null;
        tr.remove();
        if (next?.cells[0]) caretIn(next.cells[Math.min(idx, next.cells.length - 1)]);
      }
    } else if (op === 'delCol') {
      if (tr.cells.length <= 1) table.remove();
      else {
        Array.from(table.rows).forEach((r) => r.cells[idx]?.remove());
        caretIn(tr.cells[Math.max(0, idx - 1)]);
      }
    } else table.remove();
    setCell(op === 'delTable' ? null : cell);
    scheduleSave();
  };

  /** Put a chip at the caret (replacing any selection), with a space after it, and leave the caret after that space. */
  const insertChip = (t: NoteTag): HTMLElement | null => {
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount || !body.current) return null;
    const range = sel.getRangeAt(0);
    range.deleteContents();
    const tpl = document.createElement('template');
    tpl.innerHTML = chipHtml(t);
    const chip = tpl.content.firstChild as HTMLElement;
    const space = document.createTextNode('\u00A0');
    range.insertNode(space);
    range.insertNode(chip);
    const after = document.createRange();
    after.setStart(space, 1);
    after.collapse(true);
    sel.removeAllRanges();
    sel.addRange(after);
    return chip;
  };

  const openTagPicker = (anchor: DOMRect, chip?: HTMLElement) => {
    const sel = window.getSelection();
    if (!chip && sel && sel.rangeCount && body.current?.contains(sel.anchorNode)) savedRange.current = sel.getRangeAt(0).cloneRange();
    else if (!chip) savedRange.current = null;
    setPicker({ x: Math.min(anchor.left, window.innerWidth - 300), y: anchor.bottom + 6, chip });
  };
  const applyTag = (t: NoteTag) => {
    const chipEl = picker?.chip;
    setPicker(null);
    if (chipEl) {
      const tpl = document.createElement('template');
      tpl.innerHTML = chipHtml(t);
      chipEl.replaceWith(tpl.content.firstChild as Node);
      scheduleSave();
      return;
    }
    body.current?.focus();
    const sel = window.getSelection();
    if (sel) {
      sel.removeAllRanges();
      if (savedRange.current) sel.addRange(savedRange.current);
      else if (body.current) {
        const r = document.createRange();
        r.selectNodeContents(body.current);
        r.collapse(false);
        sel.addRange(r);
      }
    }
    insertChip(t);
    scheduleSave();
  };
  const removeChip = () => {
    picker?.chip?.remove();
    setPicker(null);
    scheduleSave();
  };

  const shiftDown = useRef(false);
  useEffect(() => {
    const f = (e: KeyboardEvent) => (shiftDown.current = e.shiftKey);
    window.addEventListener('keydown', f, true);
    window.addEventListener('keyup', f, true);
    return () => {
      window.removeEventListener('keydown', f, true);
      window.removeEventListener('keyup', f, true);
    };
  }, []);

  const onKeyDown = (e: React.KeyboardEvent) => {
    const sn0 = window.getSelection()?.anchorNode;
    const liveCell = ((sn0 && (sn0.nodeType === Node.ELEMENT_NODE ? (sn0 as HTMLElement) : sn0.parentElement)) as HTMLElement | null)?.closest('td,th') as HTMLTableCellElement | null;
    const tabCell = liveCell && body.current?.contains(liveCell) ? liveCell : cell;
    if ((e.key === 'Backspace' || e.key === 'Delete') && window.getSelection()?.isCollapsed) {
      // an empty table (no text anywhere) goes away with Backspace/Delete
      const emptyTable = (t: Element | null) => !!t && t.tagName === 'TABLE' && !(t.textContent || '').trim() && !t.querySelector('img,.tchip');
      let tbl: Element | null = tabCell ? tabCell.closest('table') : null;
      if (!tbl) {
        const blk = ((sn0 && (sn0.nodeType === Node.ELEMENT_NODE ? (sn0 as HTMLElement) : sn0.parentElement)) as HTMLElement | null)?.closest('p,div,li,h1,h2,h3') as HTMLElement | null;
        const atStart = !!blk && window.getSelection()!.anchorOffset === 0;
        const prev = blk?.previousElementSibling || null;
        if (atStart && e.key === 'Backspace' && prev && emptyTable(prev)) tbl = prev;
      }
      if (emptyTable(tbl)) {
        e.preventDefault();
        const next = (tbl!.nextElementSibling || tbl!.previousElementSibling) as HTMLElement | null;
        tbl!.remove();
        if (next) caretIn(next);
        setCell(null);
        scheduleSave();
        return;
      }
    }
    if (e.key === 'Tab' && tabCell) {
      e.preventDefault();
      const cells = Array.from(tabCell.closest('table')!.querySelectorAll('th,td')) as HTMLElement[];
      const i = cells.indexOf(tabCell) + (e.shiftKey ? -1 : 1);
      if (i >= cells.length) tableOp('row');
      else if (i >= 0) caretIn(cells[i]);
      return;
    }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'e') {
      e.preventDefault();
      toggleCode();
      return;
    }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      flush();
      return;
    }
    if (e.key === ' ' || e.key === 'Enter') {
      const sel0 = window.getSelection();
      const n0 = sel0?.anchorNode;
      if (sel0 && n0 && n0.nodeType === Node.TEXT_NODE) {
        const upto = (n0.textContent || '').slice(0, sel0.anchorOffset);
        const m = upto.match(/(^|\s)#([\p{L}\p{N}][\p{L}\p{N}_-]{0,29}(?:\(\*?\))?|[*=<>%_+\/|&^~!(),;:\[\]-]{1,6})$/u); // words, COUNT(*), or SQL symbols like * = <> %
        if (m) {
          e.preventDefault();
          const word = m[2];
          const isNew = !loadNoteTags().some((t) => t.name.toLowerCase() === word.toLowerCase());
          const tag = addNoteTag(word);
          if (tag) {
            const r = document.createRange();
            r.setStart(n0, sel0.anchorOffset - word.length - 1);
            r.setEnd(n0, sel0.anchorOffset);
            sel0.removeAllRanges();
            sel0.addRange(r);
            const chip = insertChip({ ...tag, name: word });
            if (isNew && chip) openTagPicker(chip.getBoundingClientRect(), chip);
            scheduleSave();
          }
          return;
        }
      }
    }
    if (e.key !== ' ') return;
    const sel = window.getSelection();
    let node = sel?.anchorNode;
    if (!sel || !node || node.nodeType !== Node.TEXT_NODE) return;
    let before = (node.textContent || '').slice(0, sel.anchorOffset);
    if (!/^(#|##|-|\*|1\.|>)$/.test(before)) return;
    let block = (node.parentElement?.closest('p,div,h1,h2,h3,li,blockquote') as HTMLElement | null) || null;
    // pasted text often sits loose in the note (lines split by line breaks): give this line its own paragraph first
    if (!block || block === body.current) {
      e.preventDefault();
      document.execCommand('formatBlock', false, 'p');
      const s2 = window.getSelection();
      if (!s2?.anchorNode || s2.anchorNode.nodeType !== Node.TEXT_NODE) return;
      node = s2.anchorNode;
      before = (node.textContent || '').slice(0, s2.anchorOffset);
      if (!/^(#|##|-|\*|1\.|>)$/.test(before)) return;
      block = (node.parentElement?.closest('p,div,h1,h2,h3,li,blockquote') as HTMLElement | null) || null;
      if (!block || block === body.current) return;
    }
    if ((block.textContent || '').indexOf(before) !== 0) return;
    e.preventDefault();
    // select the typed prefix and delete it through the editor, so the caret stays in this block
    const r = document.createRange();
    r.setStart(node, 0);
    r.setEnd(node, before.length);
    sel.removeAllRanges();
    sel.addRange(r);
    document.execCommand('delete');
    if (before === '#') cmd('formatBlock', 'h1');
    else if (before === '##') cmd('formatBlock', 'h2');
    else if (before === '>') cmd('formatBlock', 'blockquote');
    else if (before === '1.') {
      cmd('insertOrderedList');
      // typing "1." yourself starts a fresh count (like Word); the Numbers button continues the previous one
      const n2 = window.getSelection()?.anchorNode;
      const ol2 = (n2?.nodeType === Node.TEXT_NODE ? n2.parentElement : (n2 as HTMLElement | null))?.closest('ol');
      if (ol2) { ol2.setAttribute('data-restart', '1'); renumber(); }
    }
    else cmd('insertUnorderedList');
  };

  const Btn: React.FC<{ label: string; onDo: () => void; children: React.ReactNode }> = ({ label, onDo, children }) => (
    <button
      type="button"
      title={label}
      aria-label={label}
      onMouseDown={(e) => {
        e.preventDefault();
        onDo();
      }}
      className="p-1.5 rounded-lg text-[#6E6E73] dark:text-[#A1A1A6] hover:bg-black/5 dark:hover:bg-white/10 hover:text-[var(--text-primary)] cursor-pointer"
    >
      {children}
    </button>
  );

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="flex items-center gap-2 pb-3">
        {standalone ? (
          <span className="text-[13px] text-[#8E8E93]">{pageTitle}</span>
        ) : (
          <button
            type="button"
            onClick={() => {
              flush();
              onBack();
            }}
            className="inline-flex items-center gap-1 text-[13px] text-[#0A84FF] cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" /> {pageTitle}
          </button>
        )}
        <span className="ml-auto text-[11px] text-[#8E8E93] tabular-nums">
          {selWords ? `${selWords.toLocaleString('en-GB')} of ` : ''}
          {words.toLocaleString('en-GB')} words · Saved automatically
        </span>
        <button
          type="button"
          onClick={() => {
            flush();
            if (body.current) printNote((document.getElementById('note-title') as HTMLTextAreaElement | null)?.value || note.title, body.current);
          }}
          aria-label="Print"
          title="Print"
          className="p-1.5 rounded-lg text-[#8E8E93] hover:text-[var(--text-primary)] cursor-pointer"
        >
          <Printer className="w-4 h-4" />
        </button>
        {onPopOut && (
          <button
            type="button"
            onClick={() => {
              flush();
              onPopOut();
            }}
            aria-label="Open in new window"
            title="Open in new window"
            className="p-1.5 rounded-lg text-[#8E8E93] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <SquareArrowOutUpRight className="w-4 h-4" />
          </button>
        )}
        <button type="button" onClick={onDelete} aria-label="Delete note" title="Delete note" className="p-1.5 rounded-lg text-[#8E8E93] hover:text-red-500 cursor-pointer">
          <Trash2 className="w-4 h-4" />
        </button>
      </div>
      <div className="relative z-40 flex items-center gap-0.5 pb-2 border-b border-[rgba(55,53,47,0.09)] dark:border-white/[0.09]">
        <Btn label="Heading" onDo={() => cmd('formatBlock', 'h1')}><Heading1 className="w-4 h-4" /></Btn>
        <Btn label="Subheading" onDo={() => cmd('formatBlock', 'h2')}><Heading2 className="w-4 h-4" /></Btn>
        <Btn label="Text (plain)" onDo={() => { cmd('formatBlock', 'p'); document.execCommand('removeFormat'); scheduleSave(); }}><span className="text-[13px] font-medium px-0.5">Text</span></Btn>
        <span className="relative">
          <button
            type="button"
            title="Text size"
            aria-label="Text size"
            onMouseDown={(e) => {
              e.preventDefault();
              setSizeOpen((o) => !o);
            }}
            className="px-1.5 py-1 rounded-lg text-[13px] font-medium text-[#6E6E73] dark:text-[#A1A1A6] hover:bg-black/5 dark:hover:bg-white/10 hover:text-[var(--text-primary)] cursor-pointer"
          >
            Aa
          </button>
          {sizeOpen && (
            <span className="absolute left-0 top-full mt-1 z-30 w-32 py-1 rounded-lg bg-white dark:bg-[#252525] shadow-[0_8px_30px_rgba(0,0,0,0.18)] ring-1 ring-black/5 dark:ring-white/10 flex flex-col">
              {SIZES.map(([label, px]) => (
                <button
                  key={label}
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    setSize(px);
                  }}
                  className="text-left px-3 py-1.5 hover:bg-black/5 dark:hover:bg-white/[0.06] cursor-pointer text-[var(--text-primary)]"
                  style={{ fontSize: ({ Small: '12.5px', Normal: '14px', Large: '17px', Huge: '20px' } as Record<string, string>)[label] }}
                >
                  {label}
                </button>
              ))}
            </span>
          )}
        </span>
        <span className="w-px h-4 bg-black/10 dark:bg-white/10 mx-1" />
        <Btn label="Bold (⌘B)" onDo={() => cmd('bold')}><Bold className="w-4 h-4" /></Btn>
        <Btn label="Code (⌘E)" onDo={toggleCode}><Code className="w-4 h-4" /></Btn>
        <Btn label="Italic (⌘I)" onDo={() => cmd('italic')}><Italic className="w-4 h-4" /></Btn>
        <span className="relative">
          <button
            type="button"
            title="Highlight"
            aria-label="Highlight"
            onMouseDown={(e) => {
              e.preventDefault();
              setHlOpen((o) => !o);
            }}
            className="p-1.5 rounded-lg text-[#6E6E73] dark:text-[#A1A1A6] hover:bg-black/5 dark:hover:bg-white/10 hover:text-[var(--text-primary)] cursor-pointer"
          >
            <Highlighter className="w-4 h-4" />
          </button>
          {hlOpen && (
            <span className="absolute left-0 top-full mt-1 z-30 p-1.5 rounded-lg bg-white dark:bg-[#252525] shadow-[0_8px_30px_rgba(0,0,0,0.18)] ring-1 ring-black/5 dark:ring-white/10 flex items-center gap-1.5">
              {HIGHLIGHTS.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-label="Highlight colour"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    highlight(c);
                  }}
                  className="w-5 h-5 rounded-full ring-1 ring-black/10 cursor-pointer"
                  style={{ backgroundColor: c }}
                />
              ))}
              <button
                type="button"
                title="Remove highlight"
                onMouseDown={(e) => {
                  e.preventDefault();
                  highlight(null);
                }}
                className="w-5 h-5 rounded-full ring-1 ring-black/15 cursor-pointer text-[11px] leading-none text-[#8E8E93]"
              >
                ✕
              </button>
            </span>
          )}
        </span>
        <Btn label="Add a note to the selected words" onDo={addMarginNote}><MessageSquarePlus className="w-4 h-4" /></Btn>
        <span className="w-px h-4 bg-black/10 dark:bg-white/10 mx-1" />
        <Btn label="Bullets" onDo={() => cmd('insertUnorderedList')}><List className="w-4 h-4" /></Btn>
        <Btn label="Numbers" onDo={() => cmd('insertOrderedList')}><ListOrdered className="w-4 h-4" /></Btn>
        <Btn label="Quote" onDo={() => cmd('formatBlock', 'blockquote')}><Quote className="w-4 h-4" /></Btn>
        <Btn label="Divider" onDo={() => cmd('insertHorizontalRule')}><Minus className="w-4 h-4" /></Btn>
        <Btn label="Table" onDo={insertTable}><Table className="w-4 h-4" /></Btn>
        <Btn label="Add picture" onDo={() => fileInput.current?.click()}><ImagePlus className="w-4 h-4" /></Btn>
        <input
          ref={fileInput}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => {
            if (e.target.files) insertImages(e.target.files);
            e.target.value = '';
          }}
        />
        <span className="w-px h-4 bg-black/10 dark:bg-white/10 mx-1" />
        <button
          type="button"
          title="Colour tag"
          aria-label="Colour tag"
          onMouseDown={(e) => {
            e.preventDefault();
            openTagPicker((e.currentTarget as HTMLElement).getBoundingClientRect());
          }}
          className="inline-flex items-center gap-1 px-1.5 py-1.5 rounded-lg text-[#6E6E73] dark:text-[#A1A1A6] hover:bg-black/5 dark:hover:bg-white/10 hover:text-[var(--text-primary)] cursor-pointer text-[13px]"
        >
          <Tag className="w-4 h-4" /> Tag
        </button>
        {cell && (
          <span className="ml-2 flex items-center gap-0.5 text-[12.5px]">
            {([
              ['row', '+ Row'],
              ['col', '+ Column'],
              ['delRow', '− Row'],
              ['delCol', '− Column'],
              ['delTable', 'Delete table'],
            ] as const).map(([op, label]) => (
              <button
                key={op}
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  tableOp(op);
                }}
                className={`px-1.5 py-1 rounded-md hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer ${op === 'delTable' ? 'text-[#8E8E93] hover:text-red-500' : 'text-[#6E6E73] dark:text-[#A1A1A6] hover:text-[var(--text-primary)]'}`}
              >
                {label}
              </button>
            ))}
          </span>
        )}
        <span className="ml-auto flex items-center gap-0.5">
          <button
            type="button"
            title="Find and replace (⌘F)"
            aria-label="Find and replace"
            onMouseDown={(e) => {
              e.preventDefault();
              findOpen ? closeFind() : openFind();
            }}
            className={`p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer ${findOpen ? 'text-[var(--text-primary)]' : 'text-[#6E6E73] dark:text-[#A1A1A6] hover:text-[var(--text-primary)]'}`}
          >
            <Search className="w-4 h-4" />
          </button>
          {mnotes.length > 0 && (
            <button
              type="button"
              title={showNotes ? 'Hide notes' : 'Show notes'}
              onMouseDown={(e) => {
                e.preventDefault();
                toggleNotes();
              }}
              className={`inline-flex items-center gap-1 px-1.5 py-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer text-[13px] tabular-nums ${showNotes ? 'text-[var(--text-primary)] font-semibold' : 'text-[#6E6E73] dark:text-[#A1A1A6] hover:text-[var(--text-primary)]'}`}
            >
              <MessageSquare className="w-4 h-4" /> {mnotes.length}
            </button>
          )}
        </span>
      </div>
      {findOpen && (
        <div className="relative z-30 flex flex-wrap items-center gap-2 py-2 border-b border-[rgba(55,53,47,0.09)] dark:border-white/[0.09] text-[13px]">
          <input
            ref={findInput}
            value={fq}
            onChange={(e) => {
              setFq(e.target.value);
              const { list, cur } = runFind(e.target.value, 0);
              reveal(list[cur]);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                step(e.shiftKey ? -1 : 1);
              }
            }}
            placeholder="Find"
            className="w-56 px-2.5 py-1 rounded-md bg-black/[0.04] dark:bg-white/[0.07] text-[var(--text-primary)] placeholder:text-[#8E8E93] focus:outline-none"
          />
          <span className="w-16 text-[12px] text-[#8E8E93] tabular-nums">{fq ? (hits.length ? `${hi + 1} of ${hits.length}` : 'No results') : ''}</span>
          <button type="button" title="Previous (⇧Enter)" onClick={() => step(-1)} className="p-1 rounded-md text-[#6E6E73] hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer">
            <ChevronUp className="w-4 h-4" />
          </button>
          <button type="button" title="Next (Enter)" onClick={() => step(1)} className="p-1 rounded-md text-[#6E6E73] hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer">
            <ChevronDown className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setShowReplace((v) => !v)}
            className={`px-1.5 py-1 rounded-md hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer ${showReplace ? 'text-[var(--text-primary)] font-semibold' : 'text-[#6E6E73]'}`}
          >
            Replace
          </button>
          <button type="button" title="Close (Esc)" onClick={closeFind} className="ml-auto p-1 rounded-md text-[#8E8E93] hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
          {showReplace && (
            <div className="basis-full flex items-center gap-2">
              <input
                value={rq}
                onChange={(e) => setRq(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    replaceOne();
                  }
                }}
                placeholder="Replace with"
                className="w-56 px-2.5 py-1 rounded-md bg-black/[0.04] dark:bg-white/[0.07] text-[var(--text-primary)] placeholder:text-[#8E8E93] focus:outline-none"
              />
              <button type="button" onClick={replaceOne} disabled={!hits.length} className="px-2 py-1 rounded-md text-[var(--text-primary)] hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer disabled:opacity-40">
                Replace
              </button>
              <button type="button" onClick={replaceAll} disabled={!hits.length} className="px-2 py-1 rounded-md font-semibold text-[var(--text-primary)] hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer disabled:opacity-40">
                Replace all
              </button>
            </div>
          )}
        </div>
      )}
      <div ref={scroller} className="flex-1 min-h-0 overflow-y-auto pt-5">
        <div ref={row} className="relative flex justify-center gap-8 px-10">
        <div className="w-full max-w-[720px] min-w-0">
          <textarea
            id="note-title"
            defaultValue={note.title}
            key={note.id}
            rows={1}
            placeholder=""
            ref={titleRef}
            onChange={(e) => {
              e.target.style.height = 'auto';
              e.target.style.height = e.target.scrollHeight + 'px';
              onChange({ title: e.target.value.replace(/\n/g, ' ') });
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                body.current?.focus();
              }
            }}
            className="w-full block resize-none overflow-hidden bg-transparent text-[40px] font-bold tracking-tight leading-tight text-[var(--text-primary)] placeholder:text-[#D3D1CB] dark:placeholder:text-[#4A4A4A] focus:outline-none"
          />
          <div
            ref={body}
            contentEditable
            suppressContentEditableWarning
            onInput={() => {
              scheduleSave();
              recount();
              renumber();
              if (mnotes.length) rescan();
              if (findOpen && fq) runFind(fq);
            }}
            onBlur={flush}
            onFocus={() => document.execCommand('defaultParagraphSeparator', false, 'p')}
            onKeyDown={onKeyDown}
            onClick={(e) => {
              const chip = (e.target as HTMLElement).closest('.tchip') as HTMLElement | null;
              if (chip) openTagPicker(chip.getBoundingClientRect(), chip);
              const tn = (e.target as HTMLElement).closest('span.tnote') as HTMLElement | null;
              setActiveNote(tn?.dataset.nid || null);
              if (tn?.dataset.nid) {
                if (!mnotes.some((m) => m.id === tn.dataset.nid)) scanNotes();
                const r = tn.getBoundingClientRect();
                setPop({ id: tn.dataset.nid, x: Math.min(r.left, window.innerWidth - 300), y: r.bottom + 6 });
              } else setPop(null);
            }}
            onDrop={(e) => {
              if (e.dataTransfer.files?.length && Array.from(e.dataTransfer.files).some((f) => f.type.startsWith('image/'))) {
                e.preventDefault();
                const pos = (document as any).caretRangeFromPoint?.(e.clientX, e.clientY) as Range | null;
                if (pos) {
                  const sel = window.getSelection();
                  sel?.removeAllRanges();
                  sel?.addRange(pos);
                }
                insertImages(e.dataTransfer.files);
              }
            }}
            onCopy={(e) => copyOut(e, false)}
            onCut={(e) => copyOut(e, true)}
            onPaste={(e) => {
              e.preventDefault();
              const files = Array.from(e.clipboardData.files || []).filter((f) => f.type.startsWith('image/'));
              if (files.length && !e.clipboardData.getData('text/plain').trim()) {
                insertImages(files);
                return;
              }
              const text = e.clipboardData.getData('text/plain');
              // ⌘⇧V pastes plain text
              const html = shiftDown.current ? '' : e.clipboardData.getData('text/html');
              // copied from a Tempo note: put it back exactly as it was (bold, lists, tables, chips)
              if (html.includes('data-tempo-note="1"')) {
                const inner = html.replace(/^[\s\S]*?<div data-tempo-note="1">/i, '').replace(/<\/div>\s*(<!--[\s\S]*?-->)?\s*$/i, '');
                document.execCommand('insertHTML', false, inner);
                renumber();
                scheduleSave();
                return;
              }
              const rich = shiftDown.current ? null : html ? sanitizeHtml(html) : markdownToHtml(text);
              if (rich) document.execCommand('insertHTML', false, rich);
              else document.execCommand('insertText', false, text);
              scheduleSave();
            }}
            className="tempo-note relative mt-4 min-h-[50vh] pb-24 text-[16px] leading-[1.6] text-[var(--text-primary)] focus:outline-none"
          />
        </div>
        {mnotes.length > 0 && showNotes && (
          <aside className="relative w-[230px] shrink-0 hidden md:block">
            {mnotes.map((n) => (
              <div
                key={n.id}
                onMouseDown={() => setActiveNote(n.id)}
                className={`group absolute inset-x-0 pl-3 border-l-2 transition-colors ${activeNote === n.id ? 'border-[#F5B800]' : 'border-[rgba(120,120,128,0.25)]'}`}
                style={{ top: n.top }}
              >
                <button
                  type="button"
                  onClick={() => spansOf(n.id)[0]?.scrollIntoView({ block: 'center', behavior: 'smooth' })}
                  className="block w-full text-left text-[11.5px] text-[#8E8E93] truncate cursor-pointer"
                  title={n.quote}
                >
                  “{n.quote.trim()}”
                </button>
                <textarea
                  value={n.text}
                  autoFocus={focusNote === n.id}
                  onFocus={() => {
                    setActiveNote(n.id);
                    setFocusNote(null);
                  }}
                  onChange={(e) => setNoteText(n.id, e.target.value)}
                  onBlur={() => {
                    flush();
                    rescan();
                  }}
                  placeholder=""
                  rows={Math.min(6, Math.max(2, Math.ceil(n.text.length / 30) + 1))}
                  className="w-full mt-0.5 bg-transparent resize-none text-[13px] leading-snug text-[var(--text-primary)] placeholder:text-[#C7C7CC] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => removeMarginNote(n.id)}
                  className="absolute -right-1 top-0 hidden group-hover:block text-[11px] text-[#8E8E93] hover:text-red-500 cursor-pointer"
                  title="Remove note"
                >
                  ✕
                </button>
              </div>
            ))}
          </aside>
        )}
        </div>
      </div>
      {pop &&
        (() => {
          const n = mnotes.find((m) => m.id === pop.id);
          const text = n ? n.text : spansOf(pop.id)[0]?.dataset.note || '';
          return (
            <div
              className="tnote-pop fixed z-50 w-[280px] p-3 rounded-lg bg-white dark:bg-[#252525] shadow-[0_8px_30px_rgba(0,0,0,0.18)] ring-1 ring-black/5 dark:ring-white/10"
              style={{ left: pop.x, top: Math.min(pop.y, window.innerHeight - 180) }}
            >
              <textarea
                autoFocus
                onFocus={(e) => e.currentTarget.setSelectionRange(e.currentTarget.value.length, e.currentTarget.value.length)}
                value={text}
                onChange={(e) => setNoteText(pop.id, e.target.value)}
                onBlur={flush}
                placeholder=""
                rows={Math.min(8, Math.max(3, Math.ceil(text.length / 34) + 1))}
                className="w-full bg-transparent resize-none text-[13.5px] leading-snug text-[var(--text-primary)] placeholder:text-[#C7C7CC] focus:outline-none"
              />
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    removeMarginNote(pop.id);
                    setPop(null);
                  }}
                  className="text-[11.5px] text-[#8E8E93] hover:text-red-500 cursor-pointer"
                >
                  Remove note
                </button>
              </div>
            </div>
          );
        })()}
      {picker && (
        <TagPicker
          x={picker.x}
          y={picker.y}
          current={picker.chip?.dataset.tag}
          onPick={applyTag}
          onRemove={picker.chip ? removeChip : undefined}
          onColor={
            picker.chip
              ? (c) => {
                  const name = picker.chip?.dataset.tag || '';
                  setNoteTagColor(name, c);
                  syncChipColors(body.current);
                  scheduleSave();
                }
              : undefined
          }
          onClose={() => setPicker(null)}
        />
      )}
    </div>
  );
};

/** Find-or-add list of coloured options, as in Claude docs. Click a dot to change its colour. */
const TagPicker: React.FC<{ x: number; y: number; current?: string; onPick: (t: NoteTag) => void; onRemove?: () => void; onColor?: (c: string) => void; onClose: () => void }> = ({ x, y, current, onPick, onRemove, onColor, onClose }) => {
  const tags = useNoteTags();
  const [q, setQ] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const f = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && onClose();
    const t = window.setTimeout(() => document.addEventListener('mousedown', f), 0);
    return () => {
      window.clearTimeout(t);
      document.removeEventListener('mousedown', f);
    };
  }, [onClose]);
  // keep the whole menu inside the window (it used to run off the bottom and couldn't be reached)
  const [pos, setPos] = useState({ left: x, top: y });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const h = el.offsetHeight;
    const w = el.offsetWidth;
    const top = y + h > window.innerHeight - 10 ? Math.max(10, window.innerHeight - 10 - h) : y;
    const left = Math.max(10, Math.min(x, window.innerWidth - 10 - w));
    setPos((p) => (p.top === top && p.left === left ? p : { left, top }));
  }, [x, y, tags.length, q]);
  const list = tags.filter((t) => t.name.toLowerCase().includes(q.trim().toLowerCase()));
  const exact = tags.some((t) => t.name.toLowerCase() === q.trim().toLowerCase());
  const create = () => {
    const t = addNoteTag(q);
    if (t) onPick(t);
  };
  return (
    <div ref={ref} style={{ left: pos.left, top: pos.top }} className="fixed z-50 w-[280px] rounded-xl bg-white dark:bg-[#252525] shadow-[0_10px_40px_rgba(0,0,0,0.22)] ring-1 ring-black/5 dark:ring-white/10 py-1.5 text-[14px]">
      <div className="flex items-center gap-2 px-3 pb-1.5 border-b border-black/[0.06] dark:border-white/[0.08]">
        <Search className="w-4 h-4 text-[#8E8E93]" />
        <input
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              const hit = list.find((t) => t.name.toLowerCase() === q.trim().toLowerCase()) || list[0];
              if (hit) onPick(hit);
              else if (q.trim()) create();
            }
          }}
          placeholder=""
          className="flex-1 py-1.5 bg-transparent focus:outline-none text-[var(--text-primary)]"
        />
      </div>
      <div style={{ maxHeight: Math.max(120, Math.min(260, window.innerHeight - 140)) }} className="overflow-y-auto overscroll-contain py-1">
        {list.map((t) => (
          <div key={t.name} className="group flex items-center gap-2.5 mx-1 px-2 py-1.5 rounded-md hover:bg-black/[0.04] dark:hover:bg-white/[0.06] cursor-pointer" onClick={() => onPick(t)}>
            <button
              type="button"
              title="Change colour"
              onClick={(e) => {
                e.stopPropagation();
                recolorNoteTag(t.name);
              }}
              className="w-3 h-3 rounded-full shrink-0 cursor-pointer"
              style={{ backgroundColor: t.color }}
            />
            <span className="flex-1 truncate text-[var(--text-primary)]">{t.name}</span>
            {current === t.name && <span className="text-[#0A84FF]">✓</span>}
            <button
              type="button"
              title="Delete option"
              onClick={(e) => {
                e.stopPropagation();
                if (window.confirm(`Delete the option "${t.name}"? Tags already in notes stay.`)) deleteNoteTag(t.name);
              }}
              className="opacity-0 group-hover:opacity-100 text-[#8E8E93] hover:text-red-500 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
        {q.trim() && !exact && (
          <div className="mx-1 px-2 py-1.5 rounded-md hover:bg-black/[0.04] dark:hover:bg-white/[0.06] cursor-pointer text-[var(--text-primary)]" onClick={create}>
            Add “{q.trim()}”
          </div>
        )}
      </div>
      {onColor && current && (
        <div className="flex items-center gap-1.5 px-3 py-2 border-t border-black/[0.06] dark:border-white/[0.08]">
          {NOTE_TAG_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              aria-label={`Colour ${c}`}
              onClick={() => onColor(c)}
              className="w-5 h-5 rounded-full cursor-pointer"
              style={{ backgroundColor: c, boxShadow: tags.find((t) => t.name === current)?.color === c ? `0 0 0 2px var(--canvas, #fff), 0 0 0 3.5px ${c}` : undefined }}
            />
          ))}
        </div>
      )}
      {onRemove && (
        <div className="border-t border-black/[0.06] dark:border-white/[0.08] pt-1">
          <div className="mx-1 px-2 py-1.5 rounded-md hover:bg-black/[0.04] dark:hover:bg-white/[0.06] cursor-pointer text-[#FF453A]" onClick={onRemove}>
            Remove tag
          </div>
        </div>
      )}
    </div>
  );
};
