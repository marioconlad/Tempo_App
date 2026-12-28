import { claudeText, isClaudeKey } from './llm';
import { getClaudeBackupKey } from './apiKey';
import { GoogleGenAI } from '@google/genai';
import { modelForErrorCount } from './planner';
import { IMAGE_EXTRACT_SYSTEM_PROMPT } from './extractImagePrompt';
import { getEuropeBerlinDateTime } from './snapshot';
import { CheckedItem, resolveKind, normaliseKind, findWeekday, isValidIsoDate, normaliseTime, weekdayOf, ItemStatus } from './extractCheck';

export type ImageMode = 'deadlines' | 'content';
export const MAX_IMAGES = 8;

export interface ImageExtractResult {
  items: CheckedItem[];
  notes: string[];
}

function cleanJson(raw: string): string {
  let c = (raw || '').trim();
  if (c.startsWith('```')) c = c.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
  return c;
}

/** Downscale large screenshots to keep requests small, return base64 JPEG/PNG data. */
async function toInlineData(file: File): Promise<{ mimeType: string; data: string }> {
  const bmp = await createImageBitmap(file);
  const maxSide = 1800;
  const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas not available');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  const url = canvas.toDataURL('image/jpeg', 0.88);
  return { mimeType: 'image/jpeg', data: url.split(',')[1] };
}

/**
 * Sends only the screenshots and today's date to the model. Nothing from the app is included.
 * Every item is flagged "from_image": the text cannot be matched against a source, so the user checks it.
 */
export async function extractFromImages(
  files: File[],
  mode: ImageMode,
  apiKey: string,
  hint = ''
): Promise<ImageExtractResult> {
  const key = (apiKey || '').trim();
  if (!key) throw new Error('An API key (Gemini or Claude) is required. Please set it in Settings.');
  if (files.length === 0) throw new Error('No images.');
  const imgs = files.slice(0, MAX_IMAGES);

  const primaryClaude = isClaudeKey(key);
  const claudeBackup = primaryClaude ? '' : getClaudeBackupKey();
  const ai = new GoogleGenAI({
    apiKey: primaryClaude ? 'unused' : key,
    httpOptions: { baseUrl: 'https://generativelanguage.googleapis.com' },
  });
  const today = getEuropeBerlinDateTime();
  const parts: any[] = [
    { text: `today: ${today.date} (${today.dayOfWeek}), timezone Europe/Berlin\nmode: ${mode}\nimages: ${imgs.length}, numbered in the order given (image 1 first).${hint.trim() ? `\nuser_hint (written by the student, describes these images):\n${hint.trim().slice(0, 1500)}` : ''}` },
  ];
  const claudeBlocks: any[] = [{ type: 'text', text: parts[0].text }];
  for (const f of imgs) {
    const inl = await toInlineData(f);
    parts.push({ inlineData: inl });
    claudeBlocks.push({ type: 'image', source: { type: 'base64', media_type: inl.mimeType, data: inl.data } });
  }

  let lastErr: any = null;
  let parsed: any = null;
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      let text = '';
      if (primaryClaude) {
        text = await claudeText(key, IMAGE_EXTRACT_SYSTEM_PROMPT, [{ role: 'user', content: claudeBlocks }], { temperature: 0, maxTokens: 16000 });
      } else {
        try {
          const response = await ai.models.generateContent({
            model: modelForErrorCount(attempt - 1),
            contents: [{ role: 'user', parts }],
            config: {
              systemInstruction: IMAGE_EXTRACT_SYSTEM_PROMPT,
              responseMimeType: 'application/json',
              temperature: 0,
            },
          });
          text = response.text || '';
        } catch (gemErr: any) {
          if (!claudeBackup) throw gemErr;
          text = await claudeText(claudeBackup, IMAGE_EXTRACT_SYSTEM_PROMPT, [{ role: 'user', content: claudeBlocks }], { temperature: 0, maxTokens: 16000 });
        }
      }
      parsed = JSON.parse(cleanJson(text));
      break;
    } catch (err: any) {
      lastErr = err;
      await new Promise((r) => setTimeout(r, [2000, 5000, 10000][attempt - 1] ?? 10000));
    }
  }
  if (!parsed) throw lastErr || new Error('Image extraction failed.');

  const items: CheckedItem[] = [];
  const notes: string[] = Array.isArray(parsed.notes) ? parsed.notes.map(String) : [];
  (Array.isArray(parsed.items) ? parsed.items : []).forEach((raw: any, idx: number) => {
    if (!raw || typeof raw !== 'object') return;
    const date = isValidIsoDate(raw.date) ? raw.date : null;
    if (!date && mode !== 'content') {
      notes.push(`No usable date, skipped: ${raw.title || 'untitled'} (${raw.date_text || 'no date text'})`);
      return;
    }
    const statuses: ItemStatus[] = ['from_image'];
    const named = findWeekday(String(raw.date_text || '') + ' ' + String(raw.source_quote || '').slice(0, 120));
    const real = date ? weekdayOf(date) : null;
    if (named !== null && real !== null && named !== real) statuses.push('weekday_mismatch');
    if (date && date < today.date) statuses.push('past');
    const img = typeof raw.image === 'number' ? raw.image : null;
    items.push({
      id: raw.id || `img${idx + 1}`,
      course: String(raw.course || ''),
      title: String(raw.title || '').slice(0, 200),
      type: normaliseKind(raw.type),
      date,
      time: normaliseTime(raw.time),
      date_text: String(raw.date_text || ''),
      source_quote: String(raw.source_quote || '').slice(0, 200),
      page: img,
      estimated_effort_hours: null,
      kind: resolveKind(raw.kind, String(raw.type || 'other')),
      work_type: raw.work_type === 'group' || raw.work_type === 'individual' ? raw.work_type : null,
      work_type_stated: raw.work_type_stated === true,
      weight_percent: typeof raw.weight_percent === 'number' ? raw.weight_percent : null,
      confidence: String(raw.confidence || 'low'),
      statuses,
      fileName: img && imgs[img - 1] ? imgs[img - 1].name || `image ${img}` : 'screenshot',
    });
  });
  return { items, notes };
}
