import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  Circle,
  Copy,
  Diamond,
  Hand,
  Maximize,
  Minus,
  MousePointer2,
  Pencil,
  Redo2,
  Square,
  StickyNote,
  Trash2,
  Type,
  Undo2,
} from '../lib/icons';
import { Board, BoardItem, BoardTool, Side } from '../lib/boardStore';

type Tool = 'select' | 'hand' | BoardTool;
type Guide = { x?: number; y?: number; a: number; b: number };
const SIDES: Side[] = ['n', 'e', 's', 'w'];
const CLIP_PREFIX = 'tempo-board:';
const COLORS = ['#1C1C1E', '#E5484D', '#F5A524', '#30A46C', '#0A84FF', '#8E4EC6'];
/** Soft fill for shapes (no borders) */
const FILL: Record<string, string> = {
  '#1C1C1E': '#EDEDEC',
  '#E5484D': '#FBDADB',
  '#F5A524': '#FDEBC8',
  '#30A46C': '#D3F0DE',
  '#0A84FF': '#D6E8FD',
  '#8E4EC6': '#E9DDF7',
};
const STICKY_BG: Record<string, string> = {
  '#1C1C1E': '#F1F1EF',
  '#E5484D': '#FDE2E2',
  '#F5A524': '#FFF1B8',
  '#30A46C': '#DDF3E4',
  '#0A84FF': '#DCEBFE',
  '#8E4EC6': '#EDE3F8',
};
const TOOLS: { id: Tool; label: string; key: string; icon: React.ReactNode }[] = [
  { id: 'select', label: 'Select (V)', key: 'v', icon: <MousePointer2 className="w-4 h-4" /> },
  { id: 'hand', label: 'Move the board (H, or hold Space)', key: 'h', icon: <Hand className="w-4 h-4" /> },
  { id: 'rect', label: 'Rectangle (R)', key: 'r', icon: <Square className="w-4 h-4" /> },
  { id: 'ellipse', label: 'Circle (O)', key: 'o', icon: <Circle className="w-4 h-4" /> },
  { id: 'diamond', label: 'Diamond (D)', key: 'd', icon: <Diamond className="w-4 h-4" /> },
  { id: 'arrow', label: 'Arrow (A)', key: 'a', icon: <ArrowUpRight className="w-4 h-4" /> },
  { id: 'line', label: 'Line (L)', key: 'l', icon: <Minus className="w-4 h-4" /> },
  { id: 'pen', label: 'Pen (P)', key: 'p', icon: <Pencil className="w-4 h-4" /> },
  { id: 'text', label: 'Text (T)', key: 't', icon: <Type className="w-4 h-4" /> },
  { id: 'sticky', label: 'Sticky note (S)', key: 's', icon: <StickyNote className="w-4 h-4" /> },
];
const uid = () => Math.random().toString(36).slice(2, 10);
const isLine = (t: BoardTool) => t === 'arrow' || t === 'line';
const holdsText = (t: BoardTool) => t === 'rect' || t === 'ellipse' || t === 'diamond' || t === 'sticky' || t === 'text';

type Drag =
  | { kind: 'pan'; sx: number; sy: number; vx: number; vy: number }
  | { kind: 'move'; ids: string[]; sx: number; sy: number; orig: Record<string, { x: number; y: number }> }
  | { kind: 'resize'; id: string; sx: number; sy: number; orig: BoardItem }
  | { kind: 'create'; id: string; sx: number; sy: number }
  | { kind: 'marquee'; sx: number; sy: number; x: number; y: number };

/** Freeform whiteboard: shapes, arrows, pen, text and sticky notes. */
export const Whiteboard: React.FC<{
  board: Board;
  pageTitle: string;
  onChange: (patch: Partial<Board>) => void;
  onBack: () => void;
  onDelete: () => void;
}> = ({ board, pageTitle, onChange, onBack, onDelete }) => {
  const [items, setItems] = useState<BoardItem[]>(board.items || []);
  const [title, setTitle] = useState(board.title);
  const [tool, setTool] = useState<Tool>('select');
  const [color, setColor] = useState(COLORS[0]);
  const [sel, setSel] = useState<string[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const [view, setView] = useState({ x: 0, y: 0, k: 1 });
  const [marquee, setMarquee] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [spaceHeld, setSpaceHeld] = useState(false);
  const [guides, setGuides] = useState<Guide[]>([]);
  const [hoverShape, setHoverShape] = useState<string | null>(null);
  const [snapAt, setSnapAt] = useState<[number, number] | null>(null);
  const clip = useRef<BoardItem[] | null>(null);
  const pasteN = useRef(0);
  const lastHist = useRef(0);
  const svg = useRef<SVGSVGElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const drag = useRef<Drag | null>(null);
  const past = useRef<BoardItem[][]>([]);
  const future = useRef<BoardItem[][]>([]);
  const itemsRef = useRef(items);
  itemsRef.current = items;

  // ---------- saving ----------
  const saveTimer = useRef<number | null>(null);
  useEffect(() => {
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => onChange({ items }), 400);
    return () => {
      if (saveTimer.current) window.clearTimeout(saveTimer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items]);
  useEffect(() => () => onChange({ items: itemsRef.current }), []); // eslint-disable-line react-hooks/exhaustive-deps

  const snapshot = () => {
    past.current.push(itemsRef.current);
    if (past.current.length > 100) past.current.shift();
    future.current = [];
  };
  const undo = useCallback(() => {
    if (Date.now() - lastHist.current < 120) return; // the Mac menu and the key can both fire
    lastHist.current = Date.now();
    const prev = past.current.pop();
    if (!prev) return;
    future.current.push(itemsRef.current);
    setItems(prev);
    setSel([]);
    setEditing(null);
  }, []);
  const redo = useCallback(() => {
    if (Date.now() - lastHist.current < 120) return;
    lastHist.current = Date.now();
    const next = future.current.pop();
    if (!next) return;
    past.current.push(itemsRef.current);
    setItems(next);
    setSel([]);
  }, []);
  // ⌘Z / ⇧⌘Z from the Mac menu go to the board while it is open
  useEffect(() => {
    (window as any).__tempoUndo = undo;
    (window as any).__tempoRedo = redo;
    return () => {
      delete (window as any).__tempoUndo;
      delete (window as any).__tempoRedo;
    };
  }, [undo, redo]);

  // ---------- coordinates ----------
  const toWorld = (cx: number, cy: number) => {
    const r = svg.current!.getBoundingClientRect();
    return { x: (cx - r.left - view.x) / view.k, y: (cy - r.top - view.y) / view.k };
  };
  // start with the drawing in view
  useLayoutEffect(() => {
    if (!items.length || !svg.current) return;
    fit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [board.id]);
  const fit = () => {
    const r = svg.current?.getBoundingClientRect();
    if (!r) return;
    const list = itemsRef.current;
    if (!list.length) return setView({ x: 0, y: 0, k: 1 });
    const x0 = Math.min(...list.map((i) => Math.min(i.x, i.x + i.w)));
    const y0 = Math.min(...list.map((i) => Math.min(i.y, i.y + i.h)));
    const x1 = Math.max(...list.map((i) => Math.max(i.x, i.x + i.w)));
    const y1 = Math.max(...list.map((i) => Math.max(i.y, i.y + i.h)));
    const k = Math.min(1.5, Math.max(0.2, Math.min((r.width - 120) / Math.max(1, x1 - x0), (r.height - 120) / Math.max(1, y1 - y0))));
    setView({ k, x: r.width / 2 - ((x0 + x1) / 2) * k, y: r.height / 2 - ((y0 + y1) / 2) * k });
  };

  // ---------- flow chart: arrows stick to the shapes they start and end on ----------
  const isShape = (i: BoardItem) => i.type === 'rect' || i.type === 'ellipse' || i.type === 'diamond' || i.type === 'sticky' || i.type === 'text';
  const shapeAt = (x: number, y: number, skip?: string) =>
    [...itemsRef.current].reverse().find((i) => {
      if (i.id === skip || !isShape(i)) return false;
      const b = bounds(i);
      return x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;
    });
  /** Point where the line from the shape's centre towards (tx, ty) leaves the shape. */
  const edge = (i: BoardItem, tx: number, ty: number): [number, number] => {
    const b = bounds(i);
    const cx = b.x + b.w / 2;
    const cy = b.y + b.h / 2;
    const dx = tx - cx;
    const dy = ty - cy;
    if (!dx && !dy) return [cx, cy];
    const a = b.w / 2 + 6;
    const c = b.h / 2 + 6;
    let t: number;
    if (i.type === 'ellipse') t = 1 / Math.sqrt((dx * dx) / (a * a) + (dy * dy) / (c * c));
    else if (i.type === 'diamond') t = 1 / (Math.abs(dx) / a + Math.abs(dy) / c);
    else t = Math.min(a / Math.abs(dx || 1e-9), c / Math.abs(dy || 1e-9));
    return [cx + dx * t, cy + dy * t];
  };
  const ends = (i: BoardItem): [number, number, number, number] => {
    const all = itemsRef.current;
    const from = i.from ? all.find((x) => x.id === i.from) : undefined;
    const to = i.to ? all.find((x) => x.id === i.to) : undefined;
    const center = (s: BoardItem) => {
      const b = bounds(s);
      return [b.x + b.w / 2, b.y + b.h / 2] as [number, number];
    };
    let p1: [number, number] = [i.x, i.y];
    let p2: [number, number] = [i.x + i.w, i.y + i.h];
    const c1 = from ? (i.fa ? anchor(from, i.fa, 0) : center(from)) : p1;
    const c2 = to ? (i.ta ? anchor(to, i.ta, 0) : center(to)) : p2;
    if (from) p1 = i.fa ? anchor(from, i.fa) : edge(from, c2[0], c2[1]);
    if (to) p2 = i.ta ? anchor(to, i.ta) : edge(to, c1[0], c1[1]);
    return [p1[0], p1[1], p2[0], p2[1]];
  };

  /** The four connection points of a shape (top, right, bottom, left), a little outside it. */
  function anchor(i: BoardItem, side: Side, gap = 6): [number, number] {
    const b = bounds(i);
    const cx = b.x + b.w / 2;
    const cy = b.y + b.h / 2;
    return side === 'n' ? [cx, b.y - gap] : side === 's' ? [cx, b.y + b.h + gap] : side === 'e' ? [b.x + b.w + gap, cy] : [b.x - gap, cy];
  }
  /** Shape under (or right next to) a point, and the connection point it is close to. */
  const connectAt = (x: number, y: number, skip?: string) => {
    const m = 14 / view.k;
    const s = [...itemsRef.current].reverse().find((i) => {
      if (i.id === skip || !isShape(i)) return false;
      const b = bounds(i);
      return x >= b.x - m && x <= b.x + b.w + m && y >= b.y - m && y <= b.y + b.h + m;
    });
    if (!s) return null;
    let side: Side | undefined;
    let best = 18 / view.k;
    SIDES.forEach((sd) => {
      const [ax, ay] = anchor(s, sd, 0);
      const dd = Math.hypot(ax - x, ay - y);
      if (dd < best) {
        best = dd;
        side = sd;
      }
    });
    const inside = (() => {
      const b = bounds(s);
      return x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;
    })();
    if (!side && !inside) return null;
    return { shape: s, side };
  };

  // ---------- smart guides: snap edges and centres to other shapes ----------
  const targets = (skip: string[]) => {
    const xs: { v: number; b: ReturnType<typeof bounds> }[] = [];
    const ys: { v: number; b: ReturnType<typeof bounds> }[] = [];
    itemsRef.current.forEach((i) => {
      if (skip.includes(i.id) || isLine(i.type)) return;
      const b = bounds(i);
      [b.x, b.x + b.w / 2, b.x + b.w].forEach((v) => xs.push({ v, b }));
      [b.y, b.y + b.h / 2, b.y + b.h].forEach((v) => ys.push({ v, b }));
    });
    // the centre of the visible canvas
    const r = svg.current?.getBoundingClientRect();
    if (r) {
      const cx = (r.width / 2 - view.x) / view.k;
      const cy = (r.height / 2 - view.y) / view.k;
      const vb = { x: -view.x / view.k, y: -view.y / view.k, w: r.width / view.k, h: r.height / view.k };
      xs.push({ v: cx, b: { x: cx, y: vb.y, w: 0, h: vb.h } });
      ys.push({ v: cy, b: { x: vb.x, y: cy, w: vb.w, h: 0 } });
    }
    return { xs, ys };
  };
  const nearest = (vals: number[], cands: { v: number }[]) => {
    const th = 5 / view.k; // snap within 5 screen px
    let best: number | null = null;
    vals.forEach((v) =>
      cands.forEach((c) => {
        const d = c.v - v;
        if (Math.abs(d) <= th && (best === null || Math.abs(d) < Math.abs(best))) best = d;
      })
    );
    return best;
  };
  const guideLines = (box: ReturnType<typeof bounds>, t: ReturnType<typeof targets>, only?: { x?: number[]; y?: number[] }): Guide[] => {
    const out: Guide[] = [];
    const gx = only?.x ?? [box.x, box.x + box.w / 2, box.x + box.w];
    const gy = only?.y ?? [box.y, box.y + box.h / 2, box.y + box.h];
    gx.forEach((v) => {
      const hits = t.xs.filter((c) => Math.abs(c.v - v) < 0.5);
      if (hits.length) out.push({ x: v, a: Math.min(box.y, ...hits.map((h) => h.b.y)) - 12, b: Math.max(box.y + box.h, ...hits.map((h) => h.b.y + h.b.h)) + 12 });
    });
    gy.forEach((v) => {
      const hits = t.ys.filter((c) => Math.abs(c.v - v) < 0.5);
      if (hits.length) out.push({ y: v, a: Math.min(box.x, ...hits.map((h) => h.b.x)) - 12, b: Math.max(box.x + box.w, ...hits.map((h) => h.b.x + h.b.w)) + 12 });
    });
    return out;
  };
  /** Snap a single point (a corner while drawing or resizing). */
  const snapPoint = (x: number, y: number, skip: string[]) => {
    const t = targets(skip);
    const dx = nearest([x], t.xs) ?? 0;
    const dy = nearest([y], t.ys) ?? 0;
    const nx = x + dx;
    const ny = y + dy;
    return { x: nx, y: ny, guides: guideLines({ x: nx, y: ny, w: 0, h: 0 }, t, { x: dx ? [nx] : [], y: dy ? [ny] : [] }) };
  };

  // ---------- copy / paste ----------
  /** Selected items plus lines whose both ends are selected. */
  const pickForCopy = (ids: string[]) => {
    const all = itemsRef.current;
    return all.filter((i) => ids.includes(i.id) || (isLine(i.type) && i.from && i.to && ids.includes(i.from) && ids.includes(i.to)));
  };
  const cloneItems = (list: BoardItem[], off: number) => {
    const map = new Map(list.map((i) => [i.id, uid()]));
    return list.map((i) => ({
      ...i,
      id: map.get(i.id)!,
      x: i.x + off,
      y: i.y + off,
      from: i.from ? map.get(i.from) : undefined,
      to: i.to ? map.get(i.to) : undefined,
      fa: i.from && map.get(i.from) ? i.fa : undefined,
      ta: i.to && map.get(i.to) ? i.ta : undefined,
      points: i.points ? i.points.map((q) => [q[0], q[1]] as [number, number]) : undefined,
    }));
  };
  const pasteItems = (list: BoardItem[]) => {
    if (!list.length) return;
    pasteN.current += 1;
    snapshot();
    const copies = cloneItems(list, 16 * pasteN.current);
    setItems((l) => [...l, ...copies]);
    setSel(copies.map((c) => c.id));
    setTool('select');
  };

  const update = (id: string, patch: Partial<BoardItem>) => setItems((l) => l.map((i) => (i.id === id ? { ...i, ...patch } : i)));
  const bounds = (i: BoardItem) => ({ x: Math.min(i.x, i.x + i.w), y: Math.min(i.y, i.y + i.h), w: Math.abs(i.w), h: Math.abs(i.h) });

  // ---------- pointer ----------
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 && e.button !== 1) return;
    (e.target as Element).setPointerCapture?.(e.pointerId);
    const p = toWorld(e.clientX, e.clientY);
    const hit = (e.target as Element).closest('[data-id]') as SVGElement | null;
    const handle = (e.target as Element).closest('[data-handle]') as SVGElement | null;
    const anc = (e.target as Element).closest('[data-anchor]') as SVGElement | null;
    const ae = document.activeElement as HTMLElement | null;
    if (ae && ae !== taRef.current && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName)) ae.blur(); // keys go to the board again
    if (editing) {
      taRef.current?.blur(); // saves the text
      setEditing(null);
    }

    if (tool === 'hand' || spaceHeld || e.button === 1) {
      drag.current = { kind: 'pan', sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y };
      return;
    }
    if (anc && (tool === 'select' || isLine(tool as BoardTool))) {
      // drag from a connection point: a new arrow from that side
      const [sid, side] = anc.getAttribute('data-anchor')!.split(':') as [string, Side];
      const s0 = items.find((i) => i.id === sid);
      if (s0) {
        snapshot();
        const id = uid();
        const [ax, ay] = anchor(s0, side);
        setItems((l) => [...l, { id, type: isLine(tool as BoardTool) ? (tool as BoardTool) : 'arrow', x: ax, y: ay, w: 0, h: 0, color: s0.color, from: sid, fa: side }]);
        drag.current = { kind: 'create', id, sx: ax, sy: ay };
        return;
      }
    }
    if (tool === 'select') {
      if (handle) {
        const id = handle.getAttribute('data-handle')!;
        const it = items.find((i) => i.id === id);
        if (it) {
          snapshot();
          drag.current = { kind: 'resize', id, sx: p.x, sy: p.y, orig: { ...it } };
        }
        return;
      }
      if (hit) {
        const id = hit.getAttribute('data-id')!;
        let ids = e.shiftKey ? (sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id]) : sel.includes(id) ? sel : [id];
        snapshot();
        let source = items;
        if (e.altKey) {
          // ⌥-drag: move a copy, leave the original
          const copies = cloneItems(pickForCopy(ids), 0);
          source = [...items, ...copies];
          setItems(source);
          ids = copies.filter((c) => !isLine(c.type) || !(c.from && c.to)).map((c) => c.id);
        }
        setSel(ids);
        const orig: Record<string, { x: number; y: number }> = {};
        source.filter((i) => ids.includes(i.id)).forEach((i) => (orig[i.id] = { x: i.x, y: i.y }));
        drag.current = { kind: 'move', ids, sx: p.x, sy: p.y, orig };
        return;
      }
      setSel([]);
      drag.current = { kind: 'marquee', sx: p.x, sy: p.y, x: p.x, y: p.y };
      return;
    }
    // drawing tools
    snapshot();
    const id = uid();
    const base: BoardItem = { id, type: tool, x: p.x, y: p.y, w: 0, h: 0, color };
    if (tool === 'pen') base.points = [[0, 0]];
    if (tool === 'text') base.size = 20;
    setItems((l) => [...l, base]);
    drag.current = { kind: 'create', id, sx: p.x, sy: p.y };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) {
      // show connection points on the shape under the pointer
      if ((tool === 'select' || isLine(tool as BoardTool)) && !spaceHeld) {
        const p = toWorld(e.clientX, e.clientY);
        const c = connectAt(p.x, p.y);
        const id = c?.shape.id ?? null;
        if (id !== hoverShape) setHoverShape(id);
      } else if (hoverShape) setHoverShape(null);
      return;
    }
    if (d.kind === 'pan') {
      setView((v) => ({ ...v, x: d.vx + e.clientX - d.sx, y: d.vy + e.clientY - d.sy }));
      return;
    }
    const p = toWorld(e.clientX, e.clientY);
    if (d.kind === 'move') {
      let dx = p.x - d.sx;
      let dy = p.y - d.sy;
      if (hoverShape) setHoverShape(null);
      if (e.shiftKey) Math.abs(dx) > Math.abs(dy) ? (dy = 0) : (dx = 0); // ⇧ keeps it straight
      const moving = itemsRef.current.filter((i) => d.orig[i.id] && !isLine(i.type));
      let g: Guide[] = [];
      if (moving.length && !e.metaKey) {
        const bs = moving.map((i) => bounds({ ...i, x: d.orig[i.id].x, y: d.orig[i.id].y }));
        const x0 = Math.min(...bs.map((b) => b.x));
        const y0 = Math.min(...bs.map((b) => b.y));
        const box = { x: x0 + dx, y: y0 + dy, w: Math.max(...bs.map((b) => b.x + b.w)) - x0, h: Math.max(...bs.map((b) => b.y + b.h)) - y0 };
        const t = targets(Object.keys(d.orig));
        const sx = nearest([box.x, box.x + box.w / 2, box.x + box.w], t.xs);
        const sy = nearest([box.y, box.y + box.h / 2, box.y + box.h], t.ys);
        if (sx !== null && !(e.shiftKey && dx === 0)) dx += sx;
        if (sy !== null && !(e.shiftKey && dy === 0)) dy += sy;
        g = guideLines({ ...box, x: x0 + dx, y: y0 + dy }, t);
      }
      setGuides(g);
      setItems((l) => l.map((i) => (d.orig[i.id] ? { ...i, x: d.orig[i.id].x + dx, y: d.orig[i.id].y + dy } : i)));
    } else if (d.kind === 'resize') {
      const o = d.orig;
      let ex = o.x + o.w + (p.x - d.sx);
      let ey = o.y + o.h + (p.y - d.sy);
      if (isLine(o.type)) {
        const c = connectAt(ex, ey, o.from);
        setHoverShape(c?.shape.id ?? null);
        if (c?.side) [ex, ey] = anchor(c.shape, c.side);
        setSnapAt(c?.side ? [ex, ey] : null);
      } else if (!e.metaKey) {
        const sp = snapPoint(ex, ey, [o.id]);
        ex = sp.x;
        ey = sp.y;
        setGuides(sp.guides);
      }
      let w = ex - o.x;
      let h = ey - o.y;
      if (e.shiftKey && !isLine(o.type)) w = h = Math.max(Math.abs(w), Math.abs(h));
      if (o.type === 'pen' && o.points && o.w && o.h) {
        const sx = w / o.w;
        const sy = h / o.h;
        update(o.id, { w, h, points: o.points.map(([a, b]) => [a * sx, b * sy]) });
      } else update(o.id, { w, h });
    } else if (d.kind === 'create') {
      setItems((l) =>
        l.map((i) => {
          if (i.id !== d.id) return i;
          if (i.type === 'pen') {
            const pts = [...(i.points || []), [p.x - i.x, p.y - i.y] as [number, number]];
            const xs = pts.map((q) => q[0]);
            const ys = pts.map((q) => q[1]);
            return { ...i, points: pts, w: Math.max(...xs), h: Math.max(...ys) };
          }
          let ex = p.x;
          let ey = p.y;
          if (isLine(i.type)) {
            const c = connectAt(ex, ey, i.from);
            setHoverShape(c?.shape.id ?? null);
            if (c?.side) [ex, ey] = anchor(c.shape, c.side);
            setSnapAt(c?.side ? [ex, ey] : null);
          } else if (!e.metaKey) {
            const sp = snapPoint(ex, ey, [i.id]);
            ex = sp.x;
            ey = sp.y;
            setGuides(sp.guides);
          }
          let w = ex - d.sx;
          let h = ey - d.sy;
          if (e.shiftKey && !isLine(i.type)) w = h = Math.max(Math.abs(w), Math.abs(h)) * Math.sign(w || 1);
          return { ...i, w, h };
        })
      );
    } else if (d.kind === 'marquee') {
      d.x = p.x;
      d.y = p.y;
      setMarquee({ x: Math.min(d.sx, p.x), y: Math.min(d.sy, p.y), w: Math.abs(p.x - d.sx), h: Math.abs(p.y - d.sy) });
    }
  };

  const onPointerUp = () => {
    const d = drag.current;
    drag.current = null;
    setGuides([]);
    setSnapAt(null);
    if (!d) return;
    if (d.kind === 'resize' && isLine(d.orig.type)) {
      const it = itemsRef.current.find((i) => i.id === d.id);
      if (it) {
        const c = connectAt(it.x + it.w, it.y + it.h, it.from);
        update(it.id, { to: c?.shape.id, ta: c?.side });
      }
      return;
    }
    if (d.kind === 'move') {
      // an arrow moved on its own lets go of its shapes
      d.ids.forEach((id) => {
        const it = itemsRef.current.find((i) => i.id === id);
        if (it && isLine(it.type) && (it.from || it.to) && !(d.ids.includes(it.from || '') && d.ids.includes(it.to || ''))) {
          if (!d.ids.includes(it.from || '') && !d.ids.includes(it.to || '')) {
            const [x1, y1, x2, y2] = ends(it);
            update(id, { from: undefined, to: undefined, x: x1, y: y1, w: x2 - x1, h: y2 - y1 });
          }
        }
      });
      return;
    }
    if (d.kind === 'marquee') {
      const m = marquee;
      setMarquee(null);
      if (m && m.w > 3 && m.h > 3) {
        setSel(items.filter((i) => {
          const b = bounds(i);
          return b.x >= m.x && b.y >= m.y && b.x + b.w <= m.x + m.w && b.y + b.h <= m.y + m.h;
        }).map((i) => i.id));
      }
      return;
    }
    if (d.kind === 'create') {
      const it = itemsRef.current.find((i) => i.id === d.id);
      if (!it) return;
      if (isLine(it.type) && it.from && Math.hypot(it.w, it.h) < 8) {
        // a click on a connection point without dragging: nothing to draw
        setItems((l) => l.filter((x) => x.id !== it.id));
        return;
      }
      // a click without dragging gives a default size
      if (it.type !== 'pen' && Math.abs(it.w) < 6 && Math.abs(it.h) < 6) {
        const def: Record<string, [number, number]> = { rect: [160, 100], ellipse: [140, 140], diamond: [150, 120], sticky: [180, 160], text: [220, 36], arrow: [140, 0], line: [140, 0] };
        const [w, h] = def[it.type] || [120, 80];
        update(it.id, { w, h });
      }
      if (it.type === 'pen' && (it.points?.length || 0) < 2) {
        setItems((l) => l.filter((i) => i.id !== it.id));
        return;
      }
      if (isLine(it.type)) {
        const a = it.from ? { shape: itemsRef.current.find((x) => x.id === it.from)!, side: it.fa } : connectAt(it.x, it.y);
        const z = connectAt(it.x + it.w, it.y + it.h, a?.shape?.id);
        if (a?.shape || z) update(it.id, { from: a?.shape?.id, fa: a?.side, to: z?.shape.id, ta: z?.side });
      }
      setSel([it.id]);
      if (it.type === 'text' || it.type === 'sticky') setEditing(it.id);
      if (it.type !== 'pen') setTool('select');
    }
  };

  const onWheel = (e: React.WheelEvent) => {
    if (e.ctrlKey || e.metaKey) {
      const r = svg.current!.getBoundingClientRect();
      const mx = e.clientX - r.left;
      const my = e.clientY - r.top;
      setView((v) => {
        const k = Math.min(4, Math.max(0.15, v.k * Math.exp(-e.deltaY * 0.01)));
        return { k, x: mx - ((mx - v.x) / v.k) * k, y: my - ((my - v.y) / v.k) * k };
      });
    } else setView((v) => ({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY }));
  };
  // stop the page from zooming while pinching on the board
  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const stop = (e: WheelEvent) => e.preventDefault();
    el.addEventListener('wheel', stop, { passive: false });
    return () => el.removeEventListener('wheel', stop);
  }, []);

  // ---------- keys ----------
  const removeSelected = () => {
    if (!sel.length) return;
    snapshot();
    setItems((l) => l.filter((i) => !sel.includes(i.id) && !(isLine(i.type) && (sel.includes(i.from || '') || sel.includes(i.to || '')))));
    setSel([]);
  };
  const duplicate = () => {
    if (!sel.length) return;
    snapshot();
    const copies = items.filter((i) => sel.includes(i.id)).map((i) => ({ ...i, id: uid(), x: i.x + 24, y: i.y + 24 }));
    setItems((l) => [...l, ...copies]);
    setSel(copies.map((c) => c.id));
  };
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const typing = editing || /^(INPUT|TEXTAREA)$/.test((document.activeElement as HTMLElement)?.tagName || '') || (document.activeElement as HTMLElement)?.isContentEditable;
      if (typing) return;
      if (e.key === ' ') {
        setSpaceHeld(true);
        e.preventDefault();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        e.shiftKey ? redo() : undo();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        duplicate();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        setSel(items.map((i) => i.id));
        return;
      }
      if (e.key === 'Backspace' || e.key === 'Delete') {
        e.preventDefault();
        removeSelected();
        return;
      }
      if (e.key === 'Enter' && sel.length === 1) {
        const it = items.find((i) => i.id === sel[0]);
        if (it && holdsText(it.type)) {
          e.preventDefault();
          setEditing(it.id);
        }
        return;
      }
      if (e.key.startsWith('Arrow') && sel.length && !e.metaKey) {
        e.preventDefault();
        const st = e.shiftKey ? 10 : 1;
        const dx = e.key === 'ArrowLeft' ? -st : e.key === 'ArrowRight' ? st : 0;
        const dy = e.key === 'ArrowUp' ? -st : e.key === 'ArrowDown' ? st : 0;
        if (!e.repeat) snapshot();
        setItems((l) => l.map((i) => (sel.includes(i.id) && !(isLine(i.type) && i.from && i.to) ? { ...i, x: i.x + dx, y: i.y + dy } : i)));
        return;
      }
      if (e.key === 'Escape') {
        if (sel.length) {
          e.preventDefault();
          setSel([]);
        }
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const t = TOOLS.find((x) => x.key === e.key.toLowerCase());
      if (t) setTool(t.id);
    };
    const up = (e: KeyboardEvent) => e.key === ' ' && setSpaceHeld(false);
    const typingNow = () => editing || /^(INPUT|TEXTAREA)$/.test((document.activeElement as HTMLElement)?.tagName || '') || (document.activeElement as HTMLElement)?.isContentEditable;
    // ⌘C / ⌘X / ⌘V: these come as clipboard events both from the keys and from the Mac Edit menu
    const onCopy = (e: ClipboardEvent) => {
      if (typingNow() || !sel.length) return;
      const list = pickForCopy(sel);
      clip.current = list;
      pasteN.current = 0;
      e.clipboardData?.setData('text/plain', CLIP_PREFIX + JSON.stringify(list));
      e.preventDefault();
      if (e.type === 'cut') {
        removeSelected();
        pasteN.current = -1; // paste back in the same place
      }
    };
    const onPaste = (e: ClipboardEvent) => {
      if (typingNow()) return;
      const text = e.clipboardData?.getData('text/plain') || '';
      if (text.startsWith(CLIP_PREFIX)) {
        e.preventDefault();
        try {
          const list = JSON.parse(text.slice(CLIP_PREFIX.length));
          if (Array.isArray(list)) pasteItems(list);
        } catch {
          if (clip.current) pasteItems(clip.current);
        }
        return;
      }
      if (text.trim()) {
        // plain text from elsewhere becomes a text box in the middle of the view
        e.preventDefault();
        const r = svg.current!.getBoundingClientRect();
        const c = toWorld(r.left + r.width / 2, r.top + r.height / 2);
        snapshot();
        const nid = uid();
        const lines = text.trim().split('\n');
        setItems((l) => [...l, { id: nid, type: 'text', x: c.x - 110, y: c.y - 18, w: Math.min(520, Math.max(220, Math.max(...lines.map((x) => x.length)) * 9)), h: Math.max(36, lines.length * 26), color, size: 20, text: text.trim() }]);
        setSel([nid]);
        setTool('select');
        return;
      }
      if (clip.current) {
        e.preventDefault();
        pasteItems(clip.current);
      }
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    document.addEventListener('copy', onCopy);
    document.addEventListener('cut', onCopy);
    document.addEventListener('paste', onPaste);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      document.removeEventListener('copy', onCopy);
      document.removeEventListener('cut', onCopy);
      document.removeEventListener('paste', onPaste);
    };
  });

  // colour change applies to the selection too
  const pickColor = (c: string) => {
    setColor(c);
    if (sel.length) {
      snapshot();
      setItems((l) => l.map((i) => (sel.includes(i.id) ? { ...i, color: c } : i)));
    }
  };

  // ---------- drawing ----------
  const renderItem = (i: BoardItem) => {
    const b = bounds(i);
    const stroke = i.color;
    const common = { 'data-id': i.id, style: { cursor: tool === 'select' ? 'move' : undefined } } as any;
    const label = (align: 'center' | 'left', pad = 10) =>
      editing === i.id ? null : (
        <foreignObject x={b.x} y={b.y} width={Math.max(b.w, 20)} height={Math.max(b.h, 20)} pointerEvents="none">
          <div
            style={{
              width: '100%',
              height: '100%',
              display: 'flex',
              alignItems: align === 'center' ? 'center' : 'flex-start',
              justifyContent: align === 'center' ? 'center' : 'flex-start',
              textAlign: align,
              padding: pad,
              boxSizing: 'border-box',
              fontSize: i.size || (i.type === 'sticky' ? 16 : 15),
              lineHeight: 1.3,
              color: i.type === 'text' ? i.color : '#1C1C1E',
              whiteSpace: 'pre-wrap',
              overflowWrap: 'anywhere',
              fontFamily: 'Helvetica Neue, Helvetica, Arial, sans-serif',
              overflow: 'hidden',
            }}
          >
            {i.text || ''}
          </div>
        </foreignObject>
      );
    switch (i.type) {
      case 'rect':
        return (
          <g key={i.id} {...common}>
            <rect x={b.x} y={b.y} width={b.w} height={b.h} rx={12} fill={FILL[i.color] || '#EDEDEC'} />
            {label('center')}
          </g>
        );
      case 'ellipse':
        return (
          <g key={i.id} {...common}>
            <ellipse cx={b.x + b.w / 2} cy={b.y + b.h / 2} rx={b.w / 2} ry={b.h / 2} fill={FILL[i.color] || '#EDEDEC'} />
            {label('center', 18)}
          </g>
        );
      case 'diamond':
        return (
          <g key={i.id} {...common}>
            <polygon
              points={`${b.x + b.w / 2},${b.y} ${b.x + b.w},${b.y + b.h / 2} ${b.x + b.w / 2},${b.y + b.h} ${b.x},${b.y + b.h / 2}`}
              fill={FILL[i.color] || '#EDEDEC'}
            />
            {label('center', 24)}
          </g>
        );
      case 'sticky':
        return (
          <g key={i.id} {...common}>
            <rect x={b.x} y={b.y} width={b.w} height={b.h} rx={4} fill={STICKY_BG[i.color] || '#FFF1B8'} />
            {label('left', 12)}
          </g>
        );
      case 'text':
        return (
          <g key={i.id} {...common}>
            <rect x={b.x} y={b.y} width={b.w} height={b.h} fill="transparent" />
            {label('left', 2)}
          </g>
        );
      case 'arrow':
      case 'line': {
        const [x1, y1, x2, y2] = ends(i);
        return (
          <g key={i.id} {...common}>
            <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="transparent" strokeWidth={14} />
            <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={stroke} strokeWidth={2} strokeLinecap="round" markerEnd={i.type === 'arrow' ? `url(#wb-arrow-${COLORS.indexOf(stroke) >= 0 ? COLORS.indexOf(stroke) : 0})` : undefined} />
          </g>
        );
      }
      case 'pen': {
        const d = (i.points || []).map(([a, bb], k) => `${k ? 'L' : 'M'}${i.x + a},${i.y + bb}`).join(' ');
        return (
          <g key={i.id} {...common}>
            <path d={d} stroke="transparent" strokeWidth={12} fill="none" />
            <path d={d} stroke={stroke} strokeWidth={2.5} fill="none" strokeLinecap="round" strokeLinejoin="round" />
          </g>
        );
      }
    }
  };

  const selected = items.filter((i) => sel.includes(i.id));
  const editItem = items.find((i) => i.id === editing);
  const cursor = tool === 'hand' || spaceHeld ? (drag.current?.kind === 'pan' ? 'grabbing' : 'grab') : tool === 'select' ? 'default' : 'crosshair';

  return (
    <div className="h-full flex flex-col min-h-0">
      {/* header */}
      <div className="flex items-center gap-3 pb-2">
        <button type="button" onClick={onBack} className="inline-flex items-center gap-1 text-[13px] text-[#0A84FF] cursor-pointer">
          <ArrowLeft className="w-4 h-4" /> {pageTitle}
        </button>
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={() => onChange({ title: title.trim() || 'Untitled' })}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
          placeholder=""
          className="flex-1 min-w-0 bg-transparent text-[22px] font-bold tracking-tight text-[var(--text-primary)] focus:outline-none"
        />
        <button type="button" title="Delete whiteboard" onClick={onDelete} className="p-1.5 text-[#8E8E93] hover:text-red-500 cursor-pointer">
          <Trash2 className="w-4 h-4" />
        </button>
      </div>

      {/* tools */}
      <div className="flex items-center gap-0.5 pb-2 border-b border-[rgba(55,53,47,0.09)] dark:border-white/[0.09]">
        {TOOLS.map((t) => (
          <button
            key={t.id}
            type="button"
            title={t.label}
            aria-label={t.label}
            onClick={() => setTool(t.id)}
            className={`p-1.5 rounded-lg cursor-pointer ${tool === t.id ? 'bg-black/[0.07] dark:bg-white/[0.12] text-[var(--text-primary)]' : 'text-[#6E6E73] dark:text-[#A1A1A6] hover:text-[var(--text-primary)] hover:bg-black/5 dark:hover:bg-white/10'}`}
          >
            {t.icon}
          </button>
        ))}
        <span className="w-px h-5 bg-black/10 dark:bg-white/10 mx-2" />
        {COLORS.map((c) => (
          <button
            key={c}
            type="button"
            aria-label="Colour"
            onClick={() => pickColor(c)}
            className="w-5 h-5 rounded-full mx-0.5 cursor-pointer"
            style={{ backgroundColor: c, boxShadow: color === c ? `0 0 0 2px var(--bg, #fff), 0 0 0 3.5px ${c}` : undefined }}
          />
        ))}
        <span className="w-px h-5 bg-black/10 dark:bg-white/10 mx-2" />
        <button type="button" title="Undo (⌘Z)" onClick={undo} className="p-1.5 rounded-lg text-[#6E6E73] hover:text-[var(--text-primary)] hover:bg-black/5 cursor-pointer">
          <Undo2 className="w-4 h-4" />
        </button>
        <button type="button" title="Redo (⇧⌘Z)" onClick={redo} className="p-1.5 rounded-lg text-[#6E6E73] hover:text-[var(--text-primary)] hover:bg-black/5 cursor-pointer">
          <Redo2 className="w-4 h-4" />
        </button>
        {sel.length > 0 && (
          <>
            <button type="button" title="Duplicate (⌘D)" onClick={duplicate} className="p-1.5 rounded-lg text-[#6E6E73] hover:text-[var(--text-primary)] hover:bg-black/5 cursor-pointer">
              <Copy className="w-4 h-4" />
            </button>
            <button type="button" title="Delete (⌫)" onClick={removeSelected} className="p-1.5 rounded-lg text-[#6E6E73] hover:text-red-500 hover:bg-black/5 cursor-pointer">
              <Trash2 className="w-4 h-4" />
            </button>
          </>
        )}
        <span className="ml-auto flex items-center gap-1 text-[12px] text-[#8E8E93] tabular-nums">
          <button type="button" title="Zoom out" onClick={() => setView((v) => ({ ...v, k: Math.max(0.15, v.k / 1.2) }))} className="px-1.5 py-1 rounded hover:bg-black/5 cursor-pointer">
            −
          </button>
          <button type="button" title="Reset zoom" onClick={() => setView((v) => ({ ...v, k: 1 }))} className="w-11 text-center cursor-pointer">
            {Math.round(view.k * 100)}%
          </button>
          <button type="button" title="Zoom in" onClick={() => setView((v) => ({ ...v, k: Math.min(4, v.k * 1.2) }))} className="px-1.5 py-1 rounded hover:bg-black/5 cursor-pointer">
            +
          </button>
          <button type="button" title="Show everything" onClick={fit} className="p-1.5 rounded hover:bg-black/5 cursor-pointer">
            <Maximize className="w-3.5 h-3.5" />
          </button>
        </span>
      </div>

      {/* board */}
      <div className="relative flex-1 min-h-[420px] overflow-hidden">
        <svg
          ref={svg}
          className="absolute inset-0 w-full h-full select-none touch-none"
          style={{ cursor }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onWheel={onWheel}
          onDoubleClick={(e) => {
            const hit = (e.target as Element).closest('[data-id]');
            const id = hit?.getAttribute('data-id');
            const it = items.find((i) => i.id === id);
            if (it && holdsText(it.type)) {
              setSel([it.id]);
              setEditing(it.id);
              return;
            }
            if (!hit && tool === 'select') {
              // double-click on empty space: new text
              const p = toWorld(e.clientX, e.clientY);
              snapshot();
              const nid = uid();
              setItems((l) => [...l, { id: nid, type: 'text', x: p.x, y: p.y - 14, w: 220, h: 36, color, size: 20 }]);
              setSel([nid]);
              setEditing(nid);
            }
          }}
        >
          <defs>
            <pattern id="wb-dots" width={24 * view.k} height={24 * view.k} patternUnits="userSpaceOnUse" x={view.x % (24 * view.k)} y={view.y % (24 * view.k)}>
              <circle cx={1} cy={1} r={1} fill="rgba(120,120,128,0.28)" />
            </pattern>
            {COLORS.map((c, k) => (
              <marker key={c} id={`wb-arrow-${k}`} viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M0,0 L10,5 L0,10 z" fill={c} />
              </marker>
            ))}
          </defs>
          <rect x={0} y={0} width="100%" height="100%" fill="url(#wb-dots)" />
          <g transform={`translate(${view.x},${view.y}) scale(${view.k})`}>
            {items.map(renderItem)}
            {/* selection */}
            {tool === 'select' &&
              selected.map((i) => {
                if (isLine(i.type)) {
                  const [x1, y1, x2, y2] = ends(i);
                  return (
                    <g key={'s' + i.id}>
                      <circle cx={x1} cy={y1} r={4 / view.k} fill="#fff" stroke="#0A84FF" strokeWidth={1.5 / view.k} />
                      {!i.to && <circle data-handle={i.id} cx={x2} cy={y2} r={5 / view.k} fill="#0A84FF" style={{ cursor: 'crosshair' }} />}
                    </g>
                  );
                }
                const b = bounds(i);
                const pad = 4 / view.k;
                return (
                  <g key={'s' + i.id}>
                    <rect x={b.x - pad} y={b.y - pad} width={b.w + pad * 2} height={b.h + pad * 2} fill="none" stroke="#0A84FF" strokeWidth={1.5 / view.k} strokeDasharray={`${4 / view.k} ${3 / view.k}`} pointerEvents="none" />
                    {sel.length === 1 && <rect data-handle={i.id} x={i.x + i.w - 5 / view.k} y={i.y + i.h - 5 / view.k} width={10 / view.k} height={10 / view.k} rx={2 / view.k} fill="#fff" stroke="#0A84FF" strokeWidth={1.5 / view.k} style={{ cursor: 'nwse-resize' }} />}
                  </g>
                );
              })}
            {/* connection points */}
            {(() => {
              const s0 = hoverShape && !editing ? items.find((i) => i.id === hoverShape) : null;
              if (!s0 || (tool !== 'select' && !isLine(tool as BoardTool))) return null;
              return SIDES.map((sd) => {
                const [ax, ay] = anchor(s0, sd, 0);
                const on = snapAt && Math.hypot(snapAt[0] - anchor(s0, sd)[0], snapAt[1] - anchor(s0, sd)[1]) < 0.5;
                return (
                  <g key={sd} data-anchor={`${s0.id}:${sd}`} style={{ cursor: 'crosshair' }}>
                    <circle cx={ax} cy={ay} r={12 / view.k} fill="transparent" />
                    <circle cx={ax} cy={ay} r={(on ? 6 : 4.5) / view.k} fill={on ? '#0A84FF' : '#fff'} stroke="#0A84FF" strokeWidth={1.5 / view.k} />
                  </g>
                );
              });
            })()}
            {/* alignment guides */}
            {guides.map((g, k) =>
              g.x !== undefined ? (
                <line key={'g' + k} x1={g.x} x2={g.x} y1={g.a} y2={g.b} stroke="#F0566F" strokeWidth={1 / view.k} pointerEvents="none" />
              ) : (
                <line key={'g' + k} x1={g.a} x2={g.b} y1={g.y} y2={g.y} stroke="#F0566F" strokeWidth={1 / view.k} pointerEvents="none" />
              )
            )}
            {marquee && <rect x={marquee.x} y={marquee.y} width={marquee.w} height={marquee.h} fill="rgba(10,132,255,0.08)" stroke="#0A84FF" strokeWidth={1 / view.k} />}
          </g>
        </svg>

        {/* text editing on top of the item */}
        {editItem &&
          (() => {
            const b = bounds(editItem);
            const centered = editItem.type !== 'text' && editItem.type !== 'sticky';
            return (
              <textarea
                ref={taRef}
                autoFocus
                defaultValue={editItem.text || ''}
                onFocus={(e) => e.currentTarget.setSelectionRange(e.currentTarget.value.length, e.currentTarget.value.length)}
                onBlur={(e) => {
                  const text = e.target.value;
                  if (text !== (editItem.text || '')) {
                    snapshot();
                    update(editItem.id, { text });
                  }
                  if (editItem.type === 'text' && !text.trim()) setItems((l) => l.filter((x) => x.id !== editItem.id));
                  setEditing(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    e.stopPropagation();
                    (e.target as HTMLTextAreaElement).blur();
                  }
                  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) (e.target as HTMLTextAreaElement).blur();
                }}
                onInput={(e) => {
                  if (editItem.type !== 'text') return;
                  const ta = e.currentTarget;
                  ta.style.height = 'auto';
                  ta.style.height = ta.scrollHeight + 'px';
                  const h = ta.scrollHeight / view.k;
                  if (h > Math.abs(editItem.h)) update(editItem.id, { h });
                }}
                className="absolute bg-transparent resize-none focus:outline-none"
                style={{
                  left: view.x + b.x * view.k,
                  top: view.y + b.y * view.k,
                  width: Math.max(b.w, 40) * view.k,
                  height: Math.max(b.h, 30) * view.k,
                  padding: (editItem.type === 'text' ? 2 : centered ? 14 : 12) * view.k,
                  fontSize: (editItem.size || (editItem.type === 'sticky' ? 16 : 15)) * view.k,
                  lineHeight: 1.3,
                  textAlign: centered ? 'center' : 'left',
                  color: editItem.type === 'text' ? editItem.color : '#1C1C1E',
                  fontFamily: 'Helvetica Neue, Helvetica, Arial, sans-serif',
                }}
              />
            );
          })()}

      </div>
    </div>
  );
};
