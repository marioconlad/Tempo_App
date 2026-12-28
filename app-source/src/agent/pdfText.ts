import * as pdfjsLib from 'pdfjs-dist';
// Inline worker (blob): works under file:// in Electron and on the web, no separate worker file to resolve.
import PdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?worker&inline';

let workerReady = false;
function ensureWorker() {
  if (workerReady) return;
  (pdfjsLib.GlobalWorkerOptions as any).workerPort = new (PdfWorker as any)();
  workerReady = true;
}

export const MAX_PAGES = 60;

export interface PdfTextResult {
  fileName: string;
  pageCount: number;
  pagesUsed: number;
  truncated: boolean;
  /** Text tagged by page: "[Page 3]\n..." */
  taggedText: string;
  /** Plain text without tags, used for quote verification */
  plainText: string;
  /** True when the PDF has (almost) no extractable text, e.g. a scan */
  noReadableText: boolean;
}

export async function extractPdfText(file: File): Promise<PdfTextResult> {
  ensureWorker();
  const data = new Uint8Array(await file.arrayBuffer());
  const pdf = await pdfjsLib.getDocument({ data }).promise;
  const pageCount = pdf.numPages;
  const pagesUsed = Math.min(pageCount, MAX_PAGES);

  const tagged: string[] = [];
  const plain: string[] = [];
  for (let p = 1; p <= pagesUsed; p++) {
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
    // Rebuild lines from coordinates so table columns stay apart.
    // Each segment gets its horizontal centre: "<x=330>text". Plain text (for quote checks) has no tags.
    type Seg = { x0: number; x1: number; text: string };
    const rows: { y: number; segs: Seg[] }[] = [];
    for (const it of content.items as any[]) {
      if (typeof it.str !== 'string' || !it.str.trim()) continue;
      const x = it.transform[4] as number;
      const y = it.transform[5] as number;
      const w = (it.width as number) || it.str.length * 4;
      let row = rows.find((r) => Math.abs(r.y - y) <= 5);
      if (!row) {
        row = { y, segs: [] };
        rows.push(row);
      }
      row.segs.push({ x0: x, x1: x + w, text: it.str });
    }
    rows.sort((r1, r2) => r2.y - r1.y);
    const lines: string[] = [];
    const plainLines: string[] = [];
    for (const r of rows) {
      r.segs.sort((s1, s2) => s1.x0 - s2.x0);
      const merged: Seg[] = [];
      for (const sg of r.segs) {
        const last = merged[merged.length - 1];
        if (last && sg.x0 - last.x1 < 10) {
          last.text += (sg.x0 - last.x1 > 1.5 ? ' ' : '') + sg.text;
          last.x1 = sg.x1;
        } else merged.push({ ...sg });
      }
      lines.push(merged.map((m) => `<x=${Math.round((m.x0 + m.x1) / 20) * 10}>${m.text.trim()}`).join(' '));
      plainLines.push(merged.map((m) => m.text.trim()).join(' '));
    }
    const pageText = lines.join('\n').trim();
    const plainPage = plainLines.join('\n').trim();
    tagged.push(`[Page ${p}]\n${pageText}`);
    plain.push(plainPage);
  }

  const plainText = plain.join('\n');
  return {
    fileName: file.name,
    pageCount,
    pagesUsed,
    truncated: pageCount > MAX_PAGES,
    taggedText: tagged.join('\n\n'),
    plainText,
    noReadableText: plainText.replace(/\s+/g, '').length < 40,
  };
}
