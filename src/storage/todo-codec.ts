import { normalizeNewlines } from './fs-lock.js';
import { nextPrefixedId, sanitizeSingleLine } from './text-utils.js';

export interface TodoItem {
  id: string;
  text: string;
  done: boolean;
  addedBy?: string;
  doneBy?: string;
}

export interface TodoData {
  updatedAt: string;
  items: TodoItem[];
}

export const EMPTY_TODO_MD = '# Todo\n\n_No todo items._\n';

/**
 * Computes the next sequential todo ID (`T1`, `T2`, ...).
 */
export function nextTodoId(items: TodoItem[]): string {
  return nextPrefixedId('T', items.map((item) => item.id));
}

function parseTodoMeta(metaRaw: string): { addedBy?: string; doneBy?: string } {
  let addedBy: string | undefined;
  let doneBy: string | undefined;

  for (const part of metaRaw.split(',')) {
    const trimmed = part.trim();
    const addedMatch = trimmed.match(/^added by\s+(.+)$/i);
    if (addedMatch) {
      addedBy = addedMatch[1].trim();
      continue;
    }
    const doneMatch = trimmed.match(/^done by\s+(.+)$/i);
    if (doneMatch) {
      doneBy = doneMatch[1].trim();
    }
  }

  return { addedBy, doneBy };
}

/**
 * Parses `.agent/todo.md` into structured todo items, auto-assigning IDs to manual lines.
 */
export function parseTodo(raw: string): TodoData {
  const text = normalizeNewlines(raw);
  const updatedMatch = text.match(/^-\s+\*\*Updated\*\*:\s*(.+)$/m);

  const items: TodoItem[] = [];
  const usedIds = new Set<string>();
  const pendingUnidentified: Array<Omit<TodoItem, 'id'>> = [];

  for (const line of text.split('\n')) {
    const itemMatch = line.match(/^-\s+\[([ xX])\]\s+(.+)$/);
    if (!itemMatch) continue;

    const done = itemMatch[1].toLowerCase() === 'x';
    let body = itemMatch[2].trim();
    let addedBy: string | undefined;
    let doneBy: string | undefined;

    const metaMatch = body.match(/\s*\*\(([^)]+)\)\*\s*$/);
    if (metaMatch) {
      const meta = parseTodoMeta(metaMatch[1]);
      addedBy = meta.addedBy;
      doneBy = meta.doneBy;
      body = body.slice(0, metaMatch.index).trim();
    }

    const idMatch = body.match(/^`(T\d+)`\s+(.+)$/i);
    if (idMatch) {
      const id = idMatch[1].toUpperCase();
      usedIds.add(id);
      items.push({ id, text: idMatch[2].trim(), done, addedBy, doneBy });
    } else {
      pendingUnidentified.push({ text: body, done, addedBy, doneBy });
    }
  }

  for (const item of pendingUnidentified) {
    const id = nextPrefixedId('T', usedIds);
    usedIds.add(id);
    items.push({ id, ...item });
  }

  return {
    updatedAt: updatedMatch?.[1]?.trim() || new Date().toISOString(),
    items,
  };
}

/**
 * Formats a `TodoData` object as deterministic LF Markdown.
 */
export function formatTodo(data: TodoData): string {
  if (data.items.length === 0) {
    return EMPTY_TODO_MD;
  }

  const lines: string[] = ['# Todo', '', `- **Updated**: ${data.updatedAt}`, ''];
  for (const item of data.items) {
    const mark = item.done ? 'x' : ' ';
    const metaParts: string[] = [];
    if (item.addedBy) metaParts.push(`added by ${sanitizeSingleLine(item.addedBy)}`);
    if (item.done && item.doneBy) metaParts.push(`done by ${sanitizeSingleLine(item.doneBy)}`);
    const metaSuffix = metaParts.length > 0 ? ` *(${metaParts.join(', ')})*` : '';
    lines.push(`- [${mark}] \`${item.id}\` ${sanitizeSingleLine(item.text)}${metaSuffix}`);
  }

  return `${lines.join('\n')}\n`;
}
