import { normalizeNewlines } from './fs-lock.js';
import { sanitizeSingleLine } from './text-utils.js';

export type HistoryCategory =
  | 'plan_completed'
  | 'plan_archived'
  | 'verification'
  | 'change'
  | 'decision'
  | 'handoff';

export interface HistoryEntry {
  timestamp: string;
  category: HistoryCategory | string;
  title: string;
  agent: string;
  body: string;
}

export const EMPTY_HISTORY_MD = '# History\n\n_No history entries yet._\n';

const FULL_HEADING_RE = /^##\s+\[([^\]]+)\]\s+\[([^\]]+)\]\s+(.+?)\s+\(by\s+([^)]+)\)\s*$/;
const FALLBACK_HEADING_RE = /^##\s+\[([^\]]+)\]\s+(.+?)\s+\(by\s+([^)]+)\)\s*$/;

/**
 * Parses `.agent/history.md` into reverse-chronological entries.
 */
export function parseHistory(raw: string): HistoryEntry[] {
  const text = normalizeNewlines(raw);
  const entries: HistoryEntry[] = [];
  let current: HistoryEntry | null = null;
  let bodyLines: string[] = [];

  const flush = (): void => {
    if (!current) return;
    current.body = bodyLines.join('\n').trim();
    entries.push(current);
    current = null;
    bodyLines = [];
  };

  for (const line of text.split('\n')) {
    const fullMatch = line.match(FULL_HEADING_RE);
    if (fullMatch) {
      flush();
      current = {
        timestamp: fullMatch[1].trim(),
        category: fullMatch[2].trim(),
        title: fullMatch[3].trim(),
        agent: fullMatch[4].trim(),
        body: '',
      };
      continue;
    }

    const fallbackMatch = line.match(FALLBACK_HEADING_RE);
    if (fallbackMatch) {
      flush();
      current = {
        timestamp: fallbackMatch[1].trim(),
        category: 'handoff',
        title: fallbackMatch[2].trim(),
        agent: fallbackMatch[3].trim(),
        body: '',
      };
      continue;
    }

    if (current) {
      bodyLines.push(line);
    }
  }

  flush();
  return entries;
}

/**
 * Formats `HistoryEntry[]` (newest first) as deterministic LF Markdown.
 */
export function formatHistory(entries: HistoryEntry[]): string {
  if (entries.length === 0) {
    return EMPTY_HISTORY_MD;
  }

  const blocks = entries.map((entry) => {
    const heading = `## [${entry.timestamp}] [${sanitizeSingleLine(entry.category)}] ${sanitizeSingleLine(entry.title)} (by ${sanitizeSingleLine(entry.agent)})`;
    const body = entry.body.trim();
    return body ? `${heading}\n${body}` : heading;
  });

  return `# History\n\n${blocks.join('\n\n')}\n`;
}
