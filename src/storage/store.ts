import fs from 'node:fs/promises';
import path from 'node:path';
import { atomicWriteFile, ensureDir, normalizeNewlines, withFileLock } from './fs-lock.js';
import {
  EMPTY_HISTORY_MD,
  formatHistory,
  parseHistory,
  type HistoryCategory,
  type HistoryEntry,
} from './history-codec.js';
import {
  EMPTY_NOTES_MD,
  formatNotes,
  nextNoteId,
  parseNotes,
  type NoteItem,
  type NotesData,
} from './notes-codec.js';
import {
  EMPTY_PLAN_MD,
  formatPlan,
  parsePlan,
  type PlanData,
  type PlanStatus,
} from './plan-codec.js';
import { formatCompactTimestamp, sanitizeSingleLine } from './text-utils.js';
import {
  EMPTY_TODO_MD,
  formatTodo,
  nextTodoId,
  parseTodo,
  type TodoData,
  type TodoItem,
} from './todo-codec.js';

export interface InitBridgeResult {
  bridgeDir: string;
  created: string[];
  skipped: string[];
  gitignoreUpdated: boolean;
}

export interface SetPlanInput {
  title: string;
  summary?: string;
  steps: string[];
  status?: PlanStatus;
  archiveTodos?: boolean;
  carryOverOpenTodos?: boolean;
  agent: string;
}

export interface SetPlanResult {
  plan: PlanData;
  archivedPrevious: boolean;
  archivedSummary?: string;
}

export interface UpdatePlanStepInput {
  stepId?: string;
  done?: boolean;
  text?: string;
  planStatus?: PlanStatus;
  agent: string;
}

export interface ResolveNoteResult {
  note: NoteItem;
  action: 'archive' | 'pin' | 'unpin' | 'delete';
}

export class BridgeStore {
  constructor(private readonly bridgeDirName: string = '.agent') {}

  getBridgeDir(projectRoot: string): string {
    return path.join(projectRoot, this.bridgeDirName);
  }

  private getFilePath(projectRoot: string, fileName: string): string {
    return path.join(this.getBridgeDir(projectRoot), fileName);
  }

  private async readFileIfExists(filePath: string): Promise<string | null> {
    try {
      return await fs.readFile(filePath, 'utf8');
    } catch (err) {
      if (err && typeof err === 'object' && 'code' in err && (err as { code?: unknown }).code === 'ENOENT') {
        return null;
      }
      throw err;
    }
  }

  private async readPlan(projectRoot: string): Promise<PlanData | null> {
    const raw = await this.readFileIfExists(this.getFilePath(projectRoot, 'plan.md'));
    return raw ? parsePlan(raw) : null;
  }

  private async readTodo(projectRoot: string): Promise<TodoData> {
    const raw = await this.readFileIfExists(this.getFilePath(projectRoot, 'todo.md'));
    return raw ? parseTodo(raw) : { updatedAt: new Date().toISOString(), items: [] };
  }

  private async readNotes(projectRoot: string): Promise<NotesData> {
    const raw = await this.readFileIfExists(this.getFilePath(projectRoot, 'notes.md'));
    return raw ? parseNotes(raw) : { pinned: [], active: [], archived: [] };
  }

  private async readHistory(projectRoot: string): Promise<HistoryEntry[]> {
    const raw = await this.readFileIfExists(this.getFilePath(projectRoot, 'history.md'));
    return raw ? parseHistory(raw) : [];
  }

  async initBridge(
    projectRoot: string,
    opts: { force?: boolean; addToGitignore?: boolean } = {},
  ): Promise<InitBridgeResult> {
    const bridgeDir = this.getBridgeDir(projectRoot);
    const force = opts.force ?? false;

    return withFileLock(bridgeDir, async () => {
      await ensureDir(bridgeDir);

      const templates: Array<[string, string]> = [
        ['plan.md', EMPTY_PLAN_MD],
        ['todo.md', EMPTY_TODO_MD],
        ['history.md', EMPTY_HISTORY_MD],
        ['notes.md', EMPTY_NOTES_MD],
      ];

      const created: string[] = [];
      const skipped: string[] = [];

      for (const [name, template] of templates) {
        const target = path.join(bridgeDir, name);
        const existing = await this.readFileIfExists(target);
        if (existing === null || force) {
          await atomicWriteFile(target, template);
          created.push(name);
        } else {
          skipped.push(name);
        }
      }

      let gitignoreUpdated = false;
      if (opts.addToGitignore) {
        const gitignorePath = path.join(projectRoot, '.gitignore');
        const rawGitignore = await this.readFileIfExists(gitignorePath);
        const lines = rawGitignore ? normalizeNewlines(rawGitignore).split('\n') : [];
        const entryWithSlash = `${this.bridgeDirName}/`;
        const alreadyPresent = lines.some((line) => {
          const trimmed = line.trim();
          return trimmed === this.bridgeDirName || trimmed === entryWithSlash;
        });

        if (!alreadyPresent) {
          const base = rawGitignore ? normalizeNewlines(rawGitignore).replace(/\n*$/, '\n') : '';
          const nextContent = base ? `${base}${entryWithSlash}\n` : `${entryWithSlash}\n`;
          await atomicWriteFile(gitignorePath, nextContent);
          gitignoreUpdated = true;
        }
      }

      return { bridgeDir, created, skipped, gitignoreUpdated };
    });
  }

  async getContext(
    projectRoot: string,
    opts: { historyLimit?: number; includeDoneTodos?: boolean } = {},
  ): Promise<{ initialized: boolean; summaryText: string }> {
    const bridgeDir = this.getBridgeDir(projectRoot);
    const historyLimit = opts.historyLimit ?? 3;
    const includeDoneTodos = opts.includeDoneTodos ?? false;

    let initialized = false;
    try {
      const stat = await fs.stat(bridgeDir);
      initialized = stat.isDirectory();
    } catch {
      initialized = false;
    }

    const [plan, todo, notes, history] = await Promise.all([
      this.readPlan(projectRoot),
      this.readTodo(projectRoot),
      this.readNotes(projectRoot),
      this.readHistory(projectRoot),
    ]);

    const sections: string[] = [`# Agent Bridge Context (${this.bridgeDirName}/)`];

    if (!initialized) {
      sections.push('_Note: bridge directory has not been initialized yet; showing empty state._');
    }

    // Active plan
    if (plan) {
      const doneCount = plan.steps.filter((s) => s.done).length;
      const planLines = [
        `## Active Plan: ${plan.title}`,
        `- Status: ${plan.status} | Author: ${plan.author} | Progress: ${doneCount}/${plan.steps.length}`,
      ];
      if (plan.summary) {
        planLines.push(`- Summary: ${plan.summary}`);
      }
      for (const step of plan.steps) {
        const mark = step.done ? 'x' : ' ';
        const by = step.updatedBy ? ` *(by ${step.updatedBy})*` : '';
        planLines.push(`- [${mark}] \`${step.id}\` ${step.text}${by}`);
      }
      sections.push(planLines.join('\n'));
    } else {
      sections.push('## Active Plan\n_No active plan._');
    }

    // Todos
    const visibleTodos = includeDoneTodos ? todo.items : todo.items.filter((t) => !t.done);
    const openCount = todo.items.filter((t) => !t.done).length;
    const todoLines = [`## Todos (${openCount} open / ${todo.items.length} total)`];
    if (visibleTodos.length === 0) {
      todoLines.push('_No matching todo items._');
    } else {
      for (const item of visibleTodos) {
        const mark = item.done ? 'x' : ' ';
        todoLines.push(`- [${mark}] \`${item.id}\` ${item.text}`);
      }
    }
    sections.push(todoLines.join('\n'));

    // Notes (Pinned + Active only; omit Archived body to save tokens)
    const noteLines = [
      `## Notes (${notes.pinned.length} pinned, ${notes.active.length} active, ${notes.archived.length} archived)`,
    ];
    if (notes.pinned.length > 0) {
      noteLines.push('### Pinned');
      for (const n of notes.pinned) {
        noteLines.push(`- \`${n.id}\` [${n.createdAt} | ${n.author}] ${n.content}`);
      }
    }
    if (notes.active.length > 0) {
      noteLines.push('### Active');
      for (const n of notes.active) {
        noteLines.push(`- \`${n.id}\` [${n.createdAt} | ${n.author}] ${n.content}`);
      }
    }
    if (notes.pinned.length === 0 && notes.active.length === 0) {
      noteLines.push('_No active or pinned notes._');
    }
    sections.push(noteLines.join('\n'));

    // Recent History
    const recent = history.slice(0, historyLimit);
    const histLines = [`## Recent History (showing ${recent.length} of ${history.length})`];
    if (recent.length === 0) {
      histLines.push('_No history entries yet._');
    } else {
      for (const entry of recent) {
        histLines.push(`### [${entry.timestamp}] [${entry.category}] ${entry.title} (by ${entry.agent})`);
        if (entry.body) {
          histLines.push(entry.body);
        }
      }
    }
    sections.push(histLines.join('\n'));

    return {
      initialized,
      summaryText: sections.join('\n\n'),
    };
  }

  async setPlan(projectRoot: string, input: SetPlanInput): Promise<SetPlanResult> {
    const bridgeDir = this.getBridgeDir(projectRoot);
    const archiveTodos = input.archiveTodos ?? true;
    const carryOverOpenTodos = input.carryOverOpenTodos ?? false;

    return withFileLock(bridgeDir, async () => {
      const [existingPlan, existingTodo, existingHistory] = await Promise.all([
        this.readPlan(projectRoot),
        this.readTodo(projectRoot),
        this.readHistory(projectRoot),
      ]);

      let archivedPrevious = false;
      let archivedSummary: string | undefined;

      if (existingPlan !== null || (archiveTodos && existingTodo.items.length > 0)) {
        const bodyLines: string[] = [];

        if (existingPlan) {
          const doneSteps = existingPlan.steps.filter((s) => s.done).length;
          bodyLines.push(`- **Previous Author**: ${existingPlan.author}`);
          bodyLines.push(`- **Previous Status**: ${existingPlan.status}`);
          bodyLines.push(`- **Plan Progress**: ${doneSteps}/${existingPlan.steps.length} steps done`);
          if (existingPlan.summary) {
            bodyLines.push(`- **Summary**: ${existingPlan.summary}`);
          }
          for (const step of existingPlan.steps) {
            bodyLines.push(`  - [${step.done ? 'x' : ' '}] \`${step.id}\` ${step.text}`);
          }
        }

        if (archiveTodos && existingTodo.items.length > 0) {
          const doneTodos = existingTodo.items.filter((t) => t.done).length;
          bodyLines.push(`- **Archived Todos**: ${doneTodos}/${existingTodo.items.length} done`);
          for (const item of existingTodo.items) {
            bodyLines.push(`  - [${item.done ? 'x' : ' '}] \`${item.id}\` ${item.text}`);
          }
        }

        const archiveTitle = existingPlan
          ? existingPlan.title
          : `Archived Todos (${existingTodo.items.length} items)`;

        const newEntry: HistoryEntry = {
          timestamp: formatCompactTimestamp(),
          category: 'plan_archived',
          title: archiveTitle,
          agent: input.agent,
          body: bodyLines.join('\n'),
        };

        await atomicWriteFile(
          this.getFilePath(projectRoot, 'history.md'),
          formatHistory([newEntry, ...existingHistory]),
        );

        archivedPrevious = true;
        archivedSummary = archiveTitle;

        if (archiveTodos && existingTodo.items.length > 0) {
          const remaining = carryOverOpenTodos ? existingTodo.items.filter((t) => !t.done) : [];
          await atomicWriteFile(
            this.getFilePath(projectRoot, 'todo.md'),
            formatTodo({ updatedAt: new Date().toISOString(), items: remaining }),
          );
        }
      }

      const plan: PlanData = {
        title: sanitizeSingleLine(input.title),
        status: input.status ?? 'in_progress',
        author: sanitizeSingleLine(input.agent),
        updatedAt: new Date().toISOString(),
        summary: input.summary?.trim() ?? '',
        steps: input.steps.map((stepText, idx) => ({
          id: `P${idx + 1}`,
          text: sanitizeSingleLine(stepText),
          done: false,
        })),
      };

      await atomicWriteFile(this.getFilePath(projectRoot, 'plan.md'), formatPlan(plan));

      return { plan, archivedPrevious, archivedSummary };
    });
  }

  async updatePlanStep(projectRoot: string, input: UpdatePlanStepInput): Promise<PlanData> {
    const bridgeDir = this.getBridgeDir(projectRoot);

    return withFileLock(bridgeDir, async () => {
      const plan = await this.readPlan(projectRoot);
      if (!plan) {
        throw new Error('No active plan found in plan.md. Create one with set_plan first.');
      }

      if (input.stepId) {
        const targetId = input.stepId.trim().toUpperCase();
        const step = plan.steps.find((s) => s.id.toUpperCase() === targetId);
        if (!step) {
          const available = plan.steps.map((s) => s.id).join(', ') || 'none';
          throw new Error(`Plan step "${input.stepId}" not found. Available steps: ${available}`);
        }
        if (input.done !== undefined) {
          step.done = input.done;
        }
        if (input.text !== undefined) {
          step.text = sanitizeSingleLine(input.text);
        }
        step.updatedBy = sanitizeSingleLine(input.agent);
      }

      if (input.planStatus !== undefined) {
        plan.status = input.planStatus;
      }

      plan.updatedAt = new Date().toISOString();
      await atomicWriteFile(this.getFilePath(projectRoot, 'plan.md'), formatPlan(plan));
      return plan;
    });
  }

  async addTodo(
    projectRoot: string,
    input: { items: string[]; agent: string },
  ): Promise<{ added: TodoItem[]; total: number }> {
    const bridgeDir = this.getBridgeDir(projectRoot);

    return withFileLock(bridgeDir, async () => {
      const todo = await this.readTodo(projectRoot);
      const added: TodoItem[] = [];

      for (const rawText of input.items) {
        const text = sanitizeSingleLine(rawText);
        if (!text) continue;
        const item: TodoItem = {
          id: nextTodoId(todo.items),
          text,
          done: false,
          addedBy: sanitizeSingleLine(input.agent),
        };
        todo.items.push(item);
        added.push(item);
      }

      todo.updatedAt = new Date().toISOString();
      await atomicWriteFile(this.getFilePath(projectRoot, 'todo.md'), formatTodo(todo));
      return { added, total: todo.items.length };
    });
  }

  async updateTodo(
    projectRoot: string,
    input: { id: string; done?: boolean; text?: string; agent: string },
  ): Promise<TodoItem> {
    const bridgeDir = this.getBridgeDir(projectRoot);

    return withFileLock(bridgeDir, async () => {
      const todo = await this.readTodo(projectRoot);
      const targetId = input.id.trim().toUpperCase();
      const item = todo.items.find((t) => t.id.toUpperCase() === targetId);

      if (!item) {
        const available = todo.items.map((t) => t.id).join(', ') || 'none';
        throw new Error(`Todo "${input.id}" not found. Available todos: ${available}`);
      }

      if (input.done !== undefined) {
        item.done = input.done;
        item.doneBy = input.done ? sanitizeSingleLine(input.agent) : undefined;
      }
      if (input.text !== undefined) {
        item.text = sanitizeSingleLine(input.text);
      }

      todo.updatedAt = new Date().toISOString();
      await atomicWriteFile(this.getFilePath(projectRoot, 'todo.md'), formatTodo(todo));
      return item;
    });
  }

  async removeTodo(projectRoot: string, input: { id: string }): Promise<TodoItem> {
    const bridgeDir = this.getBridgeDir(projectRoot);

    return withFileLock(bridgeDir, async () => {
      const todo = await this.readTodo(projectRoot);
      const targetId = input.id.trim().toUpperCase();
      const idx = todo.items.findIndex((t) => t.id.toUpperCase() === targetId);

      if (idx === -1) {
        const available = todo.items.map((t) => t.id).join(', ') || 'none';
        throw new Error(`Todo "${input.id}" not found. Available todos: ${available}`);
      }

      const [removed] = todo.items.splice(idx, 1);
      todo.updatedAt = new Date().toISOString();
      await atomicWriteFile(this.getFilePath(projectRoot, 'todo.md'), formatTodo(todo));
      return removed;
    });
  }

  async addNote(
    projectRoot: string,
    input: { content: string; kind?: 'ephemeral' | 'pinned'; agent: string },
  ): Promise<NoteItem> {
    const bridgeDir = this.getBridgeDir(projectRoot);
    const targetKind = input.kind === 'pinned' ? 'pinned' : 'active';

    return withFileLock(bridgeDir, async () => {
      const notes = await this.readNotes(projectRoot);
      const note: NoteItem = {
        id: nextNoteId(notes),
        kind: targetKind,
        createdAt: formatCompactTimestamp(),
        author: sanitizeSingleLine(input.agent),
        content: sanitizeSingleLine(input.content),
      };

      notes[targetKind].push(note);
      await atomicWriteFile(this.getFilePath(projectRoot, 'notes.md'), formatNotes(notes));
      return note;
    });
  }

  async resolveNote(
    projectRoot: string,
    input: { id: string; action?: 'archive' | 'pin' | 'unpin' | 'delete'; agent: string },
  ): Promise<ResolveNoteResult> {
    const bridgeDir = this.getBridgeDir(projectRoot);
    const action = input.action ?? 'archive';

    return withFileLock(bridgeDir, async () => {
      const notes = await this.readNotes(projectRoot);
      const targetId = input.id.trim().toUpperCase();

      const tiers: Array<'pinned' | 'active' | 'archived'> = ['pinned', 'active', 'archived'];
      let found: NoteItem | undefined;

      for (const tier of tiers) {
        const idx = notes[tier].findIndex((n) => n.id.toUpperCase() === targetId);
        if (idx !== -1) {
          [found] = notes[tier].splice(idx, 1);
          break;
        }
      }

      if (!found) {
        throw new Error(`Note "${input.id}" not found.`);
      }

      if (action === 'archive') {
        found.kind = 'archived';
        found.resolvedBy = sanitizeSingleLine(input.agent);
        found.resolvedAt = formatCompactTimestamp();
        notes.archived.unshift(found);
      } else if (action === 'pin') {
        found.kind = 'pinned';
        found.resolvedBy = undefined;
        found.resolvedAt = undefined;
        notes.pinned.push(found);
      } else if (action === 'unpin') {
        found.kind = 'active';
        found.resolvedBy = undefined;
        found.resolvedAt = undefined;
        notes.active.push(found);
      }
      // action === 'delete' leaves it removed from all tiers.

      await atomicWriteFile(this.getFilePath(projectRoot, 'notes.md'), formatNotes(notes));
      return { note: found, action };
    });
  }

  async getNotes(projectRoot: string, opts: { includeArchived?: boolean } = {}): Promise<NotesData> {
    const notes = await this.readNotes(projectRoot);
    if (opts.includeArchived) {
      return notes;
    }
    return {
      pinned: notes.pinned,
      active: notes.active,
      archived: [],
    };
  }

  async logHistory(
    projectRoot: string,
    input: { title: string; details: string; category?: Exclude<HistoryCategory, 'plan_archived'>; agent: string },
  ): Promise<HistoryEntry> {
    const bridgeDir = this.getBridgeDir(projectRoot);

    return withFileLock(bridgeDir, async () => {
      const entries = await this.readHistory(projectRoot);
      const entry: HistoryEntry = {
        timestamp: formatCompactTimestamp(),
        category: input.category ?? 'handoff',
        title: sanitizeSingleLine(input.title),
        agent: sanitizeSingleLine(input.agent),
        body: normalizeNewlines(input.details).trim(),
      };

      await atomicWriteFile(
        this.getFilePath(projectRoot, 'history.md'),
        formatHistory([entry, ...entries]),
      );
      return entry;
    });
  }

  async getHistory(
    projectRoot: string,
    opts: { limit?: number; search?: string } = {},
  ): Promise<{ entries: HistoryEntry[]; total: number }> {
    const all = await this.readHistory(projectRoot);
    const query = opts.search?.trim().toLowerCase();
    const filtered = query
      ? all.filter(
          (e) =>
            e.title.toLowerCase().includes(query) ||
            e.body.toLowerCase().includes(query) ||
            e.category.toLowerCase().includes(query) ||
            e.agent.toLowerCase().includes(query),
        )
      : all;

    const limit = opts.limit ?? 5;
    return {
      entries: filtered.slice(0, limit),
      total: filtered.length,
    };
  }
}
