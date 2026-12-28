import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { modelForErrorCount } from './planner';
import { claudeText, isClaudeKey } from './llm';
import { getClaudeBackupKey } from './apiKey';
import { EXTRACT_SYSTEM_PROMPT } from './extractPrompt';
import { getEuropeBerlinDateTime } from './snapshot';
import {
  AmbiguousItem,
  CheckedItem,
  checkExtraction,
  ExtractionOutput,
} from './extractCheck';

export interface ExtractResult {
  fileName: string;
  items: CheckedItem[];
  ambiguous: AmbiguousItem[];
  unverifiedCount: number;
}

function cleanJson(raw: string): string {
  let c = (raw || '').trim();
  if (c.startsWith('```')) c = c.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
  return c;
}

/**
 * Sends ONLY the page-tagged document text and today's date to the model.
 * No tasks, events or other app data are included.
 */
export async function extractCommitments(
  fileName: string,
  taggedText: string,
  plainText: string,
  apiKey: string,
  hint = ''
): Promise<ExtractResult> {
  const key = (apiKey || '').trim();
  if (!key) throw new Error('An API key (Gemini or Claude) is required. Please set it in Settings.');
  if (!plainText.trim()) throw new Error('No readable text to send.');

  const primaryClaude = isClaudeKey(key);
  const claudeBackup = primaryClaude ? '' : getClaudeBackupKey();
  const ai = new GoogleGenAI({
    apiKey: primaryClaude ? 'unused' : key,
    httpOptions: { baseUrl: 'https://generativelanguage.googleapis.com' },
  });
  const today = getEuropeBerlinDateTime();

  const prompt = `today: ${today.date} (${today.dayOfWeek}), timezone Europe/Berlin
document: ${fileName}
${hint.trim() ? `user_hint (written by the student, describes this document):\n${hint.trim().slice(0, 1500)}\n` : ''}text (tagged by page):
${taggedText}`;

  let lastErr: any = null;
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      let text = '';
      if (primaryClaude) {
        text = await claudeText(key, EXTRACT_SYSTEM_PROMPT, [{ role: 'user', content: prompt }], { temperature: 0, maxTokens: 16000 });
      } else {
        try {
          const response = await ai.models.generateContent({
            model: modelForErrorCount(attempt - 1),
            contents: prompt,
            config: {
              systemInstruction: EXTRACT_SYSTEM_PROMPT,
              responseMimeType: 'application/json',
              temperature: 0,
              // First attempt: low thinking for speed. If the model rejects it, the retry runs without.
              ...(attempt === 1 ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}),
            },
          });
          text = response.text || '';
        } catch (gemErr: any) {
          if (!claudeBackup) throw gemErr;
          text = await claudeText(claudeBackup, EXTRACT_SYSTEM_PROMPT, [{ role: 'user', content: prompt }], { temperature: 0, maxTokens: 16000 });
        }
      }
      const parsed = JSON.parse(cleanJson(text)) as ExtractionOutput;
      const checked = checkExtraction(parsed, fileName, plainText, today.date);
      return { fileName, ...checked };
    } catch (err: any) {
      lastErr = err;
      // Back off longer on overload (503/429): 2s, 5s, 10s
      await new Promise((r) => setTimeout(r, [2000, 5000, 10000][attempt - 1] ?? 10000));
    }
  }
  throw lastErr || new Error('Extraction failed.');
}
