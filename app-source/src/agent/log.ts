/**
 * Local audit log for the planning agent.
 * Stored in localStorage under 'tempo_agent_log'.
 * Never stores snapshot contents, tasks details, or the API key.
 */

export interface AgentLogEntry {
  id: string;
  timestamp: string; // ISO string
  request: string;
  attempts: number;
  validationFailures: string[];
  proposedCount: number;
  appliedCount: number;
  rejectedIds: string[];
  // Optional fields for document imports (never stores document text)
  kind?: 'plan' | 'week_plan' | 'import';
  documentsUploaded?: number;
  itemsExtracted?: number;
  itemsFailingVerification?: number;
  rowsEdited?: number;
  itemsCreated?: number;
  notes?: string[]; // short system messages only, e.g. "No readable text found"
}

const STORAGE_KEY = 'tempo_agent_log';
const MAX_LOG_ENTRIES = 50;

export function getAgentLogs(): AgentLogEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    console.warn('Failed to parse agent logs from localStorage', e);
    return [];
  }
}

export function appendAgentLog(entry: Omit<AgentLogEntry, 'id'>): AgentLogEntry {
  const newEntry: AgentLogEntry = {
    ...entry,
    id: 'agent_log_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
  };

  try {
    const current = getAgentLogs();
    const updated = [newEntry, ...current].slice(0, MAX_LOG_ENTRIES);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  } catch (e) {
    console.warn('Failed to append to agent log in localStorage', e);
  }

  return newEntry;
}

export function updateAgentLog(
  id: string,
  updates: Partial<Omit<AgentLogEntry, 'id'>>
): void {
  try {
    const current = getAgentLogs();
    const updated = current.map((item) => (item.id === id ? { ...item, ...updates } : item));
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  } catch (e) {
    console.warn('Failed to update agent log in localStorage', e);
  }
}

export function clearAgentLogs(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch (e) {
    console.warn('Failed to clear agent logs', e);
  }
}

export function exportAgentLogs(): void {
  try {
    const logs = getAgentLogs();
    const jsonStr = JSON.stringify(logs, null, 2);
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const dateStr = new Date().toISOString().split('T')[0];
    a.href = url;
    a.download = `tempo-agent-log-${dateStr}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  } catch (err) {
    console.error('Failed to export agent logs', err);
  }
}
