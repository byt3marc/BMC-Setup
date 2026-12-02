import { normalizeNewlines } from './fs-lock.js';
import { formatCompactTimestamp, nextPrefixedId, sanitizeSingleLine } from './text-utils.js';

export type NoteKind = 'pinned' | 'active' | 'archived';

export interface NoteItem {
  id: string;
  kind: NoteKind;
  createdAt: string;
  author: string;
  content: string;
  resolvedBy?: string;
  resolvedAt?: string;
}

export interface NotesData {
  pinned: NoteItem[];
  active: NoteItem[];
  archived: NoteItem[];
}

export const EMPTY_NOTES_MD =
  '# Agent Notes\n\n## Pinned\n_None._\n\n## Active\n_None._\n\n## Archived\n_None._\n';

/**
 * Computes the next sequential note ID (`N1`, `N2`, ...) across all note tiers.
 */
export function nextNoteId(data: NotesData): string {
  const allIds = [...data.pinned, ...data.active, ...data.archived].map((n) => n.id);
  return nextPrefixedId('N', allIds);
}

/**
 * Parses `.agent/notes.md` into `pinned`, `active`, and `archived` tiers.
 */
export function parseNotes(raw: string): NotesData {
  const text = normalizeNewlines(raw);
  const data: NotesData = { pinned: [], active: [], archived: [] };

  let currentSection: NoteKind | null = null;
  const usedIds = new Set<string>();
  const pendingManual: Array<{ section: NoteKind; rawLine: string }> = [];

  for (const line of text.split('\n')) {
    const headingMatch = line.match(/^##\s+(Pinned|Active|Archived)\s*$/i);
    if (headingMatch) {
      currentSection = headingMatch[1].toLowerCase() as NoteKind;
      continue;
    }

    if (!currentSection) continue;
    const trimmed = line.trim();
    if (!trimmed.startsWith('- ')) continue;

    const structuredMatch = trimmed.match(
      /^-\s+`(N\d+)`\s+\[([^|\]]+)\|\s*([^\]]+)\]\s+(.+)$/i,
    );

    if (!structuredMatch) {
      pendingManual.push({ section: currentSection, rawLine: trimmed.slice(2).trim() });
      continue;
    }

    const id = structuredMatch[1].toUpperCase();
    const createdAt = structuredMatch[2].trim();
    const author = structuredMatch[3].trim();
    let content = structuredMatch[4].trim();
    let resolvedBy: string | undefined;
    let resolvedAt: string | undefined;

    if (currentSection === 'archived') {
      const resolvedMatch = content.match(/\s*\*\(resolved by\s+(.+?)\s+at\s+([^)]+)\)\*\s*$/i);
      if (resolvedMatch) {
        resolvedBy = resolvedMatch[1].trim();
        resolvedAt = resolvedMatch[2].trim();
        content = content.slice(0, resolvedMatch.index).trim();
      }
      if (content.startsWith('~~') && content.endsWith('~~') && content.length >= 4) {
        content = content.slice(2, -2).trim();
      }
    }

    usedIds.add(id);
    data[currentSection].push({
      id,
      kind: currentSection,
      createdAt,
      author,
      content,
      resolvedBy,
      resolvedAt,
    });
  }

  for (const manual of pendingManual) {
    const id = nextPrefixedId('N', usedIds);
    usedIds.add(id);
    data[manual.section].push({
      id,
      kind: manual.section,
      createdAt: formatCompactTimestamp(),
      author: 'manual',
      content: sanitizeSingleLine(manual.rawLine),
    });
  }

  return data;
}

function formatNoteLine(note: NoteItem): string {
  const base = `- \`${note.id}\` [${note.createdAt} | ${sanitizeSingleLine(note.author)}] `;
  if (note.kind === 'archived') {
    const safeContent = sanitizeSingleLine(note.content);
    const resolvedSuffix =
      note.resolvedBy && note.resolvedAt
        ? ` *(resolved by ${sanitizeSingleLine(note.resolvedBy)} at ${note.resolvedAt})*`
        : '';
    return `${base}~~${safeContent}~~${resolvedSuffix}`;
  }
  return `${base}${sanitizeSingleLine(note.content)}`;
}

/**
 * Formats a `NotesData` object as deterministic LF Markdown.
 */
export function formatNotes(data: NotesData): string {
  const renderSection = (title: string, items: NoteItem[]): string[] => {
    const lines = [`## ${title}`];
    if (items.length === 0) {
      lines.push('_None._');
    } else {
      for (const item of items) {
        lines.push(formatNoteLine(item));
      }
    }
    return lines;
  };

  const parts = [
    '# Agent Notes',
    '',
    ...renderSection('Pinned', data.pinned),
    '',
    ...renderSection('Active', data.active),
    '',
    ...renderSection('Archived', data.archived),
  ];

  return `${parts.join('\n')}\n`;
}
