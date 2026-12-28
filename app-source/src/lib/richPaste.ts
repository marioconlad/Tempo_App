/**
 * Paste for notes: keeps headings, lists, tables, links, bold/italic, colours and fonts
 * (e.g. text copied from a Claude doc), but strips scripts, event handlers and page chrome.
 * Near-black and near-white text/background colours are dropped so text stays readable in light and dark mode.
 */
import { addNoteTag, loadNoteTags } from './noteTags';

const KEEP = new Set(['P', 'DIV', 'SPAN', 'BR', 'H1', 'H2', 'H3', 'H4', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'STRIKE', 'DEL', 'CODE', 'PRE', 'BLOCKQUOTE', 'UL', 'OL', 'LI', 'A', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TH', 'TD', 'HR', 'SUB', 'SUP', 'MARK', 'FONT']);
const DROP = new Set(['SCRIPT', 'STYLE', 'META', 'LINK', 'IFRAME', 'OBJECT', 'EMBED', 'FORM', 'INPUT', 'BUTTON', 'SELECT', 'TEXTAREA', 'SVG', 'CANVAS', 'VIDEO', 'AUDIO', 'NOSCRIPT', 'TITLE', 'HEAD', 'IMG']);
// Font family is not kept: notes use the app font (Helvetica)
const STYLE_KEEP = ['color', 'background-color', 'font-weight', 'font-style', 'text-decoration', 'text-decoration-line', 'font-size', 'text-align'];

/** Real bold only: 600+ or "bold". Copied pages often carry 400–500 on every span. */
const isBold = (w: string) => /^(bold|bolder)$/i.test(w.trim()) || (parseInt(w, 10) >= 600);

const rgb = (c: string): [number, number, number] | null => {
  const d = document.createElement('span');
  d.style.color = c;
  const m = d.style.color.match(/rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?/);
  if (!m) return null;
  if (m[4] !== undefined && parseFloat(m[4]) < 0.05) return null; // transparent
  return [+m[1], +m[2], +m[3]];
};
const isNeutralExtreme = (c: string) => {
  const v = rgb(c);
  if (!v) return true;
  const [r, g, b] = v;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const grey = max - min < 24;
  return grey && (max < 70 || min > 215); // near black or near white
};

function cleanStyle(el: HTMLElement): string {
  const out: string[] = [];
  for (const prop of STYLE_KEEP) {
    let v = el.style.getPropertyValue(prop).trim();
    if (!v) continue;
    if ((prop === 'color' || prop === 'background-color') && isNeutralExtreme(v)) continue;
    if (prop === 'color' && baseColor && v.replace(/\s+/g, '') === baseColor) continue; // the app's normal text colour
    if (prop === 'font-size') {
      const px = v.endsWith('pt') ? parseFloat(v) * 1.333 : v.endsWith('px') ? parseFloat(v) : NaN;
      if (isNaN(px)) continue;
      v = `${Math.max(11, Math.min(32, Math.round(px)))}px`;
    }
    if (prop === 'font-weight') continue; // bold is rebuilt from the real weights (see markBold)
    if (prop === 'font-style' && !/italic/i.test(v)) continue;
    if ((prop === 'text-decoration' || prop === 'text-decoration-line') && !/(underline|line-through)/i.test(v)) continue;
    out.push(`${prop}: ${v}`);
  }
  return out.join('; ');
}

function walk(node: Node) {
  for (const child of Array.from(node.childNodes)) {
    if (child.nodeType === Node.COMMENT_NODE) {
      child.remove();
      continue;
    }
    if (child.nodeType !== Node.ELEMENT_NODE) continue;
    const el = child as HTMLElement;
    const tag = el.tagName.toUpperCase();
    // Coloured tag chips: ours, or a short inline label that matches a tag name / has a coloured background
    const label = (el.textContent || '').trim();
    if (['SPAN', 'MARK', 'A', 'BUTTON', 'DIV'].includes(tag) && label && label.length <= 30 && !el.querySelector('p,div,li,br,table')) {
      const known = loadNoteTags().find((t) => t.name.toLowerCase() === label.toLowerCase());
      const ownChip = el.classList.contains('tchip');
      const bg = el.style.backgroundColor;
      const pill = !!bg && !isNeutralExtreme(bg) && /radius/i.test(el.getAttribute('style') || '');
      if (known || ownChip || pill) {
        const color = ownChip ? el.style.getPropertyValue('--tc') || undefined : known?.color || (pill ? el.style.color && !isNeutralExtreme(el.style.color) ? el.style.color : bg : undefined);
        const t = known || addNoteTag(label, color) || { name: label, color: '#8E8E93' };
        const chip = el.ownerDocument.createElement('span');
        chip.className = 'tchip';
        chip.setAttribute('contenteditable', 'false');
        chip.setAttribute('data-tag', t.name);
        chip.setAttribute('style', `--tc: ${t.color}`);
        chip.textContent = t.name;
        el.replaceWith(chip);
        continue;
      }
    }
    if (DROP.has(tag)) {
      el.remove();
      continue;
    }
    walk(el);
    // <b>/<strong> that is not bold (e.g. a wrapper around the whole copy, or font-weight: normal) or wraps whole blocks: keep only its content
    if (tag === 'B' || tag === 'STRONG') {
      el.replaceWith(...Array.from(el.childNodes));
      continue;
    }
    if (!KEEP.has(tag)) {
      // unknown wrapper (section, article, label…): keep its content
      el.replaceWith(...Array.from(el.childNodes));
      continue;
    }
    const style = cleanStyle(el);
    const href = tag === 'A' ? el.getAttribute('href') || '' : '';
    const span = { colspan: el.getAttribute('colspan'), rowspan: el.getAttribute('rowspan') };
    const fontColor = tag === 'FONT' ? el.getAttribute('color') : null;
    for (const a of Array.from(el.attributes)) el.removeAttribute(a.name);
    if (style) el.setAttribute('style', style);
    if (fontColor && !isNeutralExtreme(fontColor)) el.style.color = fontColor;
    if (href && /^(https?:|mailto:)/i.test(href)) {
      el.setAttribute('href', href);
      el.setAttribute('target', '_blank');
      el.setAttribute('rel', 'noopener noreferrer');
    }
    if (span.colspan) el.setAttribute('colspan', span.colspan);
    if (span.rowspan) el.setAttribute('rowspan', span.rowspan);
    // empty spans add nothing
    if (tag === 'SPAN' && !el.getAttribute('style')) el.replaceWith(...Array.from(el.childNodes));
  }
}

/**
 * Some apps mark everything as bold when copying (a wrapper <b>, or font-weight on every span).
 * If more than half of the plain text is bold, the bold is not meaningful: remove it all.
 * Headings and table headers keep their own weight from the note style.
 */
function dropBlanketBold(root: HTMLElement) {
  const total = (root.textContent || '').replace(/\s+/g, '').length;
  if (!total) return;
  const boldEls = Array.from(root.querySelectorAll<HTMLElement>('b, strong, [style*="font-weight"]')).filter((el) => !el.closest('h1,h2,h3,h4,th'));
  const outer = boldEls.filter((el) => !boldEls.some((o) => o !== el && o.contains(el)));
  const bold = outer.reduce((n, el) => n + (el.textContent || '').replace(/\s+/g, '').length, 0);
  if (bold / total <= 0.5) return;
  for (const el of boldEls) {
    if (el.tagName === 'B' || el.tagName === 'STRONG') el.replaceWith(...Array.from(el.childNodes));
    else {
      el.style.removeProperty('font-weight');
      if (!el.getAttribute('style')) el.removeAttribute('style');
    }
  }
}

/**
 * Work out which words are really bold. Apps often put a weight on a wrapper around everything
 * (the weight of the first heading you selected, or 500/600 as their normal text): so the normal weight is
 * the one most of the text has, and only text clearly heavier than that counts as bold.
 */
const weightOf = (v: string, inherited: number): number => {
  const t = (v || '').trim().toLowerCase();
  if (!t) return inherited;
  if (t === 'bold') return 700;
  if (t === 'normal') return 400;
  if (t === 'bolder') return Math.max(700, inherited + 300);
  if (t === 'lighter') return Math.min(400, inherited - 300);
  const n = parseInt(t, 10);
  return isNaN(n) ? inherited : n;
};
let baseColor = '';
/** The colour most of the text has is the source app's normal colour, not a highlight: drop it. */
function findBaseColor(root: HTMLElement): string {
  const hist = new Map<string, number>();
  const visit = (n: Node, c: string) => {
    if (n.nodeType === Node.TEXT_NODE) {
      const len = (n.textContent || '').trim().length;
      if (len) hist.set(c, (hist.get(c) || 0) + len);
      return;
    }
    if (n.nodeType !== Node.ELEMENT_NODE) return;
    const el = n as HTMLElement;
    const cc = el.style?.color ? el.style.color.replace(/\s+/g, '') : c;
    el.childNodes.forEach((x) => visit(x, cc));
  };
  visit(root, '');
  let best = '';
  let most = -1;
  hist.forEach((n, c) => {
    if (n > most) {
      most = n;
      best = c;
    }
  });
  return best;
}

function markBold(root: HTMLElement): Set<Text> {
  const runs: { node: Text; w: number; head: boolean }[] = [];
  const visit = (n: Node, w: number, head: boolean) => {
    if (n.nodeType === Node.TEXT_NODE) {
      if ((n.textContent || '').trim()) runs.push({ node: n as Text, w, head });
      return;
    }
    if (n.nodeType !== Node.ELEMENT_NODE) return;
    const el = n as HTMLElement;
    const tag = el.tagName;
    let ww = w;
    let hh = head;
    if (/^(H[1-6]|TH)$/.test(tag)) {
      hh = true;
      ww = 700;
    }
    if (tag === 'B' || tag === 'STRONG') ww = Math.max(700, w + 300);
    if (el.style?.fontWeight) ww = weightOf(el.style.fontWeight, ww);
    el.childNodes.forEach((c) => visit(c, ww, hh));
  };
  visit(root, 400, false);
  const hist = new Map<number, number>();
  runs.filter((r) => !r.head).forEach((r) => hist.set(r.w, (hist.get(r.w) || 0) + (r.node.textContent || '').trim().length));
  let base = 400;
  let most = -1;
  hist.forEach((n, w) => {
    if (n > most) {
      most = n;
      base = w;
    }
  });
  const thr = Math.max(600, base + 100);
  return new Set(runs.filter((r) => !r.head && r.w >= thr).map((r) => r.node));
}

export function sanitizeHtml(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const body = doc.body;
  const bold = markBold(body);
  baseColor = findBaseColor(body);
  walk(body);
  baseColor = '';
  // put bold back on exactly the words that were bold
  bold.forEach((t) => {
    if (!t.isConnected || !body.contains(t) || t.parentElement?.closest('h1,h2,h3,h4,th,b')) return;
    const b = doc.createElement('b');
    t.replaceWith(b);
    b.appendChild(t);
  });
  body.querySelectorAll('b + b').forEach((b) => {
    const prev = b.previousSibling as HTMLElement;
    if (prev && prev.tagName === 'B') {
      prev.append(...Array.from(b.childNodes));
      b.remove();
    }
  });
  dropBlanketBold(body);
  return body.innerHTML.replace(/<!--[\s\S]*?-->/g, '').trim();
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const inline = (s: string) =>
  esc(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<i>$2</i>')
    .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');

/** Plain text that looks like Markdown (e.g. copied from a chat) becomes formatted HTML. */
export function markdownToHtml(md: string): string | null {
  const lines = md.replace(/\r/g, '').split('\n');
  if (!lines.some((l) => /^(#{1,3} |[-*] |\d+\. |> |```|\|)/.test(l.trim()) || /\*\*[^*]+\*\*/.test(l))) return null;
  const out: string[] = [];
  let list: 'ul' | 'ol' | null = null;
  let code: string[] | null = null;
  const close = () => {
    if (list) out.push(`</${list}>`);
    list = null;
  };
  const cells = (l: string) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => inline(c.trim()));
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const l = raw.trimEnd();
    // Markdown table: | a | b | followed by | --- | --- |
    if (!code && /^\s*\|.*\|\s*$/.test(l) && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1] || '')) {
      close();
      const head = cells(l);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) rows.push(cells(lines[i++]));
      i--;
      out.push(`<table><thead><tr>${head.map((c) => `<th>${c}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`);
      continue;
    }
    if (l.trim().startsWith('```')) {
      if (code) {
        out.push(`<pre><code>${esc(code.join('\n'))}</code></pre>`);
        code = null;
      } else {
        close();
        code = [];
      }
      continue;
    }
    if (code) {
      code.push(raw);
      continue;
    }
    let m: RegExpMatchArray | null;
    if ((m = l.match(/^(#{1,3})\s+(.*)$/))) {
      close();
      out.push(`<h${m[1].length}>${inline(m[2])}</h${m[1].length}>`);
    } else if ((m = l.match(/^\s*[-*]\s+(.*)$/))) {
      if (list !== 'ul') {
        close();
        out.push('<ul>');
        list = 'ul';
      }
      out.push(`<li>${inline(m[1])}</li>`);
    } else if ((m = l.match(/^\s*\d+\.\s+(.*)$/))) {
      if (list !== 'ol') {
        close();
        out.push('<ol>');
        list = 'ol';
      }
      out.push(`<li>${inline(m[1])}</li>`);
    } else if ((m = l.match(/^>\s?(.*)$/))) {
      close();
      out.push(`<blockquote>${inline(m[1])}</blockquote>`);
    } else if (/^\s*(-{3,}|\*{3,})\s*$/.test(l)) {
      close();
      out.push('<hr>');
    } else if (!l.trim()) {
      close();
    } else {
      close();
      out.push(`<p>${inline(l)}</p>`);
    }
  }
  close();
  if (code) out.push(`<pre><code>${esc((code as string[]).join('\n'))}</code></pre>`);
  return out.join('');
}
