import { inlineImages } from './noteImages';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

/** Print a note (title, text, pictures; margin notes become numbered notes at the end). Mac app: opens a PDF in Preview to print or keep. */
export async function printNote(title: string, root: HTMLElement) {
  const c = root.cloneNode(true) as HTMLElement;
  await inlineImages(c);
  c.querySelectorAll('.tchip').forEach((x) => x.removeAttribute('contenteditable'));
  // margin notes → numbered notes
  const notes: string[] = [];
  const seen = new Map<string, number>();
  c.querySelectorAll<HTMLElement>('span.tnote[data-nid]').forEach((s) => {
    const id = s.dataset.nid!;
    const text = (s.dataset.note || '').trim();
    s.classList.remove('on');
    if (!text) return;
    let n = seen.get(id);
    const last = Array.from(c.querySelectorAll<HTMLElement>(`span.tnote[data-nid="${id}"]`)).pop();
    if (n === undefined) {
      notes.push(text);
      n = notes.length;
      seen.set(id, n);
    }
    if (s === last) s.insertAdjacentHTML('afterend', `<sup>${n}</sup>`);
  });
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title || 'Note')}</title><style>
  @page { margin: 22mm 20mm; }
  body { font-family: Helvetica, Arial, sans-serif; font-size: 11.5pt; line-height: 1.55; color: #111; }
  h1.t { font-size: 24pt; margin: 0 0 14pt; letter-spacing: -0.01em; }
  h1 { font-size: 17pt; } h2 { font-size: 13.5pt; }
  img { max-width: 100%; border-radius: 4px; page-break-inside: avoid; }
  table { border-collapse: collapse; width: 100%; margin: 8pt 0; } th, td { border: 0.5pt solid #bbb; padding: 4pt 6pt; vertical-align: top; } th { background: #f2f2f2; text-align: left; }
  blockquote { border-left: 2.5pt solid #ccc; margin-left: 0; padding-left: 10pt; color: #444; }
  span.tnote { border-bottom: 1pt solid #e5b800; }
  .tchip { border-radius: 3pt; padding: 0 3pt; }
  hr { border: 0; border-top: 0.5pt solid #ccc; }
  .notes { margin-top: 20pt; padding-top: 8pt; border-top: 0.5pt solid #ccc; font-size: 9.5pt; color: #333; }
  .notes ol { padding-left: 14pt; }
  </style></head><body><h1 class="t">${esc(title || '')}</h1>${c.innerHTML}${
    notes.length ? `<div class="notes"><ol>${notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ol></div>` : ''
  }</body></html>`;

  const api = (window as any).electronAPI;
  if (api?.printHtml) {
    const r = await api.printHtml(html);
    if (r && r.ok === false) window.alert('Could not make the PDF: ' + (r.error || 'unknown error'));
    return;
  }
  const f = document.createElement('iframe');
  f.style.cssText = 'position:fixed;width:0;height:0;border:0;right:0;bottom:0';
  document.body.appendChild(f);
  f.srcdoc = html;
  f.onload = () => {
    f.contentWindow?.focus();
    f.contentWindow?.print();
    setTimeout(() => f.remove(), 1000);
  };
}
