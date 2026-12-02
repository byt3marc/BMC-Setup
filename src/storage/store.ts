import fs from 'node:fs/promises';
import path from 'node:path';
import type { AgentRole } from '../config.js';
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
  type PlanKind,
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
  kind: PlanKind;
  summary?: string;
  rootCause?: string;
  proposal?: string;
  pitfalls?: string[];
  tips?: string[];
  steps: string[];
  status?: PlanStatus;
  archiveTodos?: boolean;
  carryOverOpenTodos?: boolean;
  agent: string;
}

export interface SetPlanResult {
  plan: PlanData;
  todosCreated: TodoItem[];
  archivedPrevious: boolean;
  archivedSummary?: string;
}

export interface CompletePlanResult {
  archivedTitle: string;
  doneTodos: number;
  totalTodos: number;
}

export interface ResolveNoteResult {
  note: NoteItem;
  action: 'archive' | 'pin' | 'unpin' | 'delete';
}

export interface CheckBridgeOptions {
  autoCreate?: boolean;
  addToGitignore?: boolean;
  autoArchiveCompleted?: boolean;
  agent?: string;
}

export interface CheckBridgeResult {
  bridgeDir: string;
  exists: boolean;
  created: string[];
  missing: string[];
  staleLockRemoved: boolean;
  gitignoreHasBridge: boolean;
  gitignoreUpdated: boolean;
  legacyAgentsPlansExists: boolean;
  crlfFiles: string[];
  archivedCompletedPlan?: {
    title: string;
    doneTodos: number;
    totalTodos: number;
  };
  state: {
    planTitle: string | null;
    planKind: PlanKind | null;
    planStatus: PlanStatus | null;
    todosOpen: number;
    todosTotal: number;
    notesPinned: number;
    notesActive: number;
    notesArchived: number;
    historyEntries: number;
  };
  warnings: string[];
  reportText: string;
}

function buildArchivedTodosSection(items: TodoItem[]): string[] {
  if (items.length === 0) return [];
  const doneTodos = items.filter((t) => t.done).length;
  const lines = [`- **Todos**: ${doneTodos}/${items.length} done`];
  for (const item of items) {
    lines.push(`  - [${item.done ? 'x' : ' '}] \`${item.id}\` ${item.text}`);
  }
  return lines;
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
    opts: { historyLimit?: number; includeDoneTodos?: boolean; agentRole?: AgentRole } = {},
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

    if (opts.agentRole === 'planner') {
      sections.push(
        '> Role: PLANNER — Write design, root_cause (for bugfix), proposal, pitfalls, and tips into .agent/plan.md via set_plan (steps populate .agent/todo.md). After verifying completed work, call complete_plan to archive and reset plan.md + todo.md. Do NOT edit project source code unless the user explicitly asks you to implement.',
      );
    } else if (opts.agentRole === 'implementer') {
      sections.push(
        '> Role: IMPLEMENTER — Read .agent/plan.md (Proposal, Pitfalls, Tips) and execute .agent/todo.md (`update_todo`). When finished, call update_plan_status(status="ready_for_verification") and log_history.',
      );
    }

    if (!initialized) {
      sections.push('_Note: bridge directory has not been initialized yet; showing empty state._');
    }

    // Active plan (design & context only)
    if (plan) {
      const planLines = [
        `## Active Plan: ${plan.title}`,
        `- Kind: ${plan.kind} | Status: ${plan.status} | Author: ${plan.author}`,
      ];
      if (plan.summary) {
        planLines.push(`- Summary: ${plan.summary}`);
      }
      if (plan.rootCause) {
        planLines.push('', '### Root Cause', plan.rootCause);
      }
      if (plan.proposal) {
        planLines.push('', '### Proposal', plan.proposal);
      }
      if (plan.pitfalls.length > 0) {
        planLines.push('', '### Pitfalls (Do Not)');
        for (const p of plan.pitfalls) {
          planLines.push(`- ${p}`);
        }
      }
      if (plan.tips.length > 0) {
        planLines.push('', '### Tips');
        for (const t of plan.tips) {
          planLines.push(`- ${t}`);
        }
      }
      sections.push(planLines.join('\n'));
    } else {
      sections.push('## Active Plan\n_No active plan._');
    }

    // Todos (single executable checklist)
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
    if (input.kind === 'bugfix' && !input.rootCause?.trim()) {
      throw new Error(
        'root_cause is required when kind is "bugfix". Explain where the error originated and why it occurs.',
      );
    }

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
          bodyLines.push(`- **Kind**: ${existingPlan.kind}`);
          bodyLines.push(`- **Previous Author**: ${existingPlan.author}`);
          bodyLines.push(`- **Previous Status**: ${existingPlan.status}`);
          if (existingPlan.summary) {
            bodyLines.push(`- **Summary**: ${existingPlan.summary}`);
          }
          if (existingPlan.rootCause) {
            bodyLines.push(`- **Root Cause**: ${existingPlan.rootCause}`);
          }
        }

        if (archiveTodos && existingTodo.items.length > 0) {
          bodyLines.push(...buildArchivedTodosSection(existingTodo.items));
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
      }

      const plan: PlanData = {
        title: sanitizeSingleLine(input.title),
        kind: input.kind,
        status: input.status ?? 'in_progress',
        author: sanitizeSingleLine(input.agent),
        updatedAt: new Date().toISOString(),
        summary: input.summary?.trim() ?? '',
        rootCause: input.rootCause?.trim() ?? '',
        proposal: input.proposal?.trim() ?? '',
        pitfalls: (input.pitfalls ?? []).map(sanitizeSingleLine).filter(Boolean),
        tips: (input.tips ?? []).map(sanitizeSingleLine).filter(Boolean),
      };

      const baseItems: TodoItem[] = archiveTodos
        ? carryOverOpenTodos
          ? existingTodo.items.filter((t) => !t.done)
          : []
        : [...existingTodo.items];

      const todosCreated: TodoItem[] = [];
      for (const rawStep of input.steps) {
        const text = sanitizeSingleLine(rawStep);
        if (!text) continue;
        const item: TodoItem = {
          id: nextTodoId(baseItems),
          text,
          done: false,
          addedBy: sanitizeSingleLine(input.agent),
        };
        baseItems.push(item);
        todosCreated.push(item);
      }

      await atomicWriteFile(this.getFilePath(projectRoot, 'plan.md'), formatPlan(plan));
      await atomicWriteFile(
        this.getFilePath(projectRoot, 'todo.md'),
        formatTodo({ updatedAt: new Date().toISOString(), items: baseItems }),
      );

      return { plan, todosCreated, archivedPrevious, archivedSummary };
    });
  }

  async updatePlanStatus(
    projectRoot: string,
    input: { status: PlanStatus; agent: string },
  ): Promise<PlanData> {
    const bridgeDir = this.getBridgeDir(projectRoot);

    return withFileLock(bridgeDir, async () => {
      const plan = await this.readPlan(projectRoot);
      if (!plan) {
        throw new Error('No active plan found in plan.md. Create one with set_plan first.');
      }

      plan.status = input.status;
      plan.updatedAt = new Date().toISOString();
      await atomicWriteFile(this.getFilePath(projectRoot, 'plan.md'), formatPlan(plan));
      return plan;
    });
  }

  async completePlan(
    projectRoot: string,
    input: { verificationSummary: string; force?: boolean; agent: string },
  ): Promise<CompletePlanResult> {
    const bridgeDir = this.getBridgeDir(projectRoot);

    return withFileLock(bridgeDir, async () => {
      const [plan, todo, existingHistory] = await Promise.all([
        this.readPlan(projectRoot),
        this.readTodo(projectRoot),
        this.readHistory(projectRoot),
      ]);

      if (!plan && todo.items.length === 0) {
        throw new Error('No active plan or todos to complete.');
      }

      const openTodos = todo.items.filter((t) => !t.done);
      if (openTodos.length > 0 && !input.force) {
        const openList = openTodos.map((t) => `${t.id}: ${t.text}`).join(', ');
        throw new Error(
          `Cannot complete plan: ${openTodos.length} todo(s) are still open (${openList}). Complete them first or pass force=true to archive anyway.`,
        );
      }

      const bodyLines: string[] = [];
      if (plan) {
        bodyLines.push(`- **Kind**: ${plan.kind}`);
        bodyLines.push(`- **Author**: ${plan.author}`);
        if (plan.summary) {
          bodyLines.push(`- **Summary**: ${plan.summary}`);
        }
        if (plan.rootCause) {
          bodyLines.push(`- **Root Cause**: ${plan.rootCause}`);
        }
      }
      bodyLines.push(`- **Verified by**: ${sanitizeSingleLine(input.agent)}`);
      bodyLines.push(`- **Verification**: ${normalizeNewlines(input.verificationSummary).trim()}`);
      if (todo.items.length > 0) {
        bodyLines.push(...buildArchivedTodosSection(todo.items));
      }

      const archivedTitle = plan ? plan.title : `Completed Todos (${todo.items.length} items)`;
      const entry: HistoryEntry = {
        timestamp: formatCompactTimestamp(),
        category: 'plan_completed',
        title: archivedTitle,
        agent: input.agent,
        body: bodyLines.join('\n'),
      };

      await atomicWriteFile(
        this.getFilePath(projectRoot, 'history.md'),
        formatHistory([entry, ...existingHistory]),
      );
      await atomicWriteFile(this.getFilePath(projectRoot, 'plan.md'), formatPlan(null));
      await atomicWriteFile(
        this.getFilePath(projectRoot, 'todo.md'),
        formatTodo({ updatedAt: new Date().toISOString(), items: [] }),
      );

      const doneTodos = todo.items.filter((t) => t.done).length;
      return {
        archivedTitle,
        doneTodos,
        totalTodos: todo.items.length,
      };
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
    input: {
      title: string;
      details: string;
      category?: Exclude<HistoryCategory, 'plan_archived' | 'plan_completed'>;
      agent: string;
    },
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

  private async checkAndMaybeUpdateGitignore(
    projectRoot: string,
    addToGitignore: boolean,
  ): Promise<{ hasBridge: boolean; updated: boolean }> {
    const gitignorePath = path.join(projectRoot, '.gitignore');
    const rawGitignore = await this.readFileIfExists(gitignorePath);
    const lines = rawGitignore ? normalizeNewlines(rawGitignore).split('\n') : [];
    const entryWithSlash = `${this.bridgeDirName}/`;
    const hasBridge = lines.some((line) => {
      const trimmed = line.trim();
      return trimmed === this.bridgeDirName || trimmed === entryWithSlash;
    });

    if (!hasBridge && addToGitignore) {
      const base = rawGitignore ? normalizeNewlines(rawGitignore).replace(/\n*$/, '\n') : '';
      const nextContent = base ? `${base}${entryWithSlash}\n` : `${entryWithSlash}\n`;
      await atomicWriteFile(gitignorePath, nextContent);
      return { hasBridge: true, updated: true };
    }

    return { hasBridge, updated: false };
  }

  async checkBridge(
    projectRoot: string,
    opts: CheckBridgeOptions = {},
  ): Promise<CheckBridgeResult> {
    const bridgeDir = this.getBridgeDir(projectRoot);
    const autoCreate = opts.autoCreate ?? true;
    const autoArchiveCompleted = opts.autoArchiveCompleted ?? true;
    const addToGitignore = opts.addToGitignore ?? false;
    const agent = sanitizeSingleLine(opts.agent ?? 'check');

    let bridgeDirExists = false;
    try {
      const stat = await fs.stat(bridgeDir);
      bridgeDirExists = stat.isDirectory();
    } catch {
      bridgeDirExists = false;
    }

    let staleLockRemoved = false;
    if (bridgeDirExists && (autoCreate || autoArchiveCompleted || addToGitignore)) {
      const lockPath = path.join(bridgeDir, '.bridge.lock');
      try {
        const lockStat = await fs.stat(lockPath);
        if (Date.now() - lockStat.mtimeMs > 10000) {
          await fs.unlink(lockPath).catch(() => {});
          staleLockRemoved = true;
        }
      } catch {
        // No lock present.
      }
    }

    const runCheck = async (): Promise<CheckBridgeResult> => {
      const templates: Array<[string, string]> = [
        ['plan.md', EMPTY_PLAN_MD],
        ['todo.md', EMPTY_TODO_MD],
        ['history.md', EMPTY_HISTORY_MD],
        ['notes.md', EMPTY_NOTES_MD],
      ];

      const created: string[] = [];
      const missing: string[] = [];
      const crlfFiles: string[] = [];
      const rawContents = new Map<string, string>();

      if (autoCreate) {
        await ensureDir(bridgeDir);
      }

      for (const [name, template] of templates) {
        const target = path.join(bridgeDir, name);
        const existing = await this.readFileIfExists(target);
        if (existing === null) {
          if (autoCreate) {
            await atomicWriteFile(target, template);
            created.push(name);
            rawContents.set(name, template);
          } else {
            missing.push(name);
          }
        } else {
          if (existing.includes('\r')) {
            crlfFiles.push(name);
          }
          rawContents.set(name, existing);
        }
      }

      let plan = rawContents.has('plan.md') ? parsePlan(rawContents.get('plan.md')!) : null;
      let todo = rawContents.has('todo.md')
        ? parseTodo(rawContents.get('todo.md')!)
        : { updatedAt: new Date().toISOString(), items: [] };
      const notes = rawContents.has('notes.md')
        ? parseNotes(rawContents.get('notes.md')!)
        : { pinned: [], active: [], archived: [] };
      let history = rawContents.has('history.md')
        ? parseHistory(rawContents.get('history.md')!)
        : [];

      const warnings: string[] = [];
      let archivedCompletedPlan: CheckBridgeResult['archivedCompletedPlan'];

      if (plan !== null && plan.status === 'completed') {
        if (autoArchiveCompleted) {
          const doneTodos = todo.items.filter((t) => t.done).length;
          const totalTodos = todo.items.length;
          const bodyLines: string[] = [
            `- **Kind**: ${plan.kind}`,
            `- **Author**: ${plan.author}`,
          ];
          if (plan.summary) bodyLines.push(`- **Summary**: ${plan.summary}`);
          if (plan.rootCause) bodyLines.push(`- **Root Cause**: ${plan.rootCause}`);
          bodyLines.push(`- **Verified by**: ${agent}`);
          bodyLines.push(`- **Verification**: Auto-archived completed plan during bridge check.`);
          if (todo.items.length > 0) {
            bodyLines.push(...buildArchivedTodosSection(todo.items));
          }

          const entry: HistoryEntry = {
            timestamp: formatCompactTimestamp(),
            category: 'plan_completed',
            title: plan.title,
            agent,
            body: bodyLines.join('\n'),
          };

          const updatedHistory = [entry, ...history];
          await atomicWriteFile(
            this.getFilePath(projectRoot, 'history.md'),
            formatHistory(updatedHistory),
          );
          await atomicWriteFile(this.getFilePath(projectRoot, 'plan.md'), formatPlan(null));
          await atomicWriteFile(
            this.getFilePath(projectRoot, 'todo.md'),
            formatTodo({ updatedAt: new Date().toISOString(), items: [] }),
          );

          archivedCompletedPlan = { title: plan.title, doneTodos, totalTodos };
          if (doneTodos < totalTodos) {
            warnings.push(
              `Archived completed plan "${plan.title}" with ${totalTodos - doneTodos} unchecked todo(s).`,
            );
          }

          plan = null;
          todo = { updatedAt: new Date().toISOString(), items: [] };
          history = updatedHistory;
        } else {
          warnings.push(
            `Active plan "${plan.title}" is marked completed — run check without --readonly (or complete_plan) to archive and clean.`,
          );
        }
      }

      const gitignore = await this.checkAndMaybeUpdateGitignore(projectRoot, addToGitignore);
      if (!gitignore.hasBridge) {
        warnings.push(
          `${this.bridgeDirName}/ is not listed in .gitignore (pass --gitignore to add it).`,
        );
      }

      let legacyAgentsPlansExists = false;
      try {
        const legacyStat = await fs.stat(path.join(projectRoot, '.agents', 'plans'));
        legacyAgentsPlansExists = legacyStat.isDirectory();
      } catch {
        legacyAgentsPlansExists = false;
      }
      if (legacyAgentsPlansExists) {
        warnings.push(
          `Legacy .agents/plans/ directory detected; active bridge uses ${this.bridgeDirName}/.`,
        );
      }

      if (crlfFiles.length > 0) {
        warnings.push(`CRLF line endings detected in: ${crlfFiles.join(', ')}.`);
      }
      if (missing.length > 0) {
        warnings.push(`Missing bridge files: ${missing.join(', ')}.`);
      }

      let existsNow = bridgeDirExists || autoCreate;
      if (!existsNow) {
        try {
          existsNow = (await fs.stat(bridgeDir)).isDirectory();
        } catch {
          existsNow = false;
        }
      }

      const todosOpen = todo.items.filter((t) => !t.done).length;
      const state = {
        planTitle: plan?.title ?? null,
        planKind: plan?.kind ?? null,
        planStatus: plan?.status ?? null,
        todosOpen,
        todosTotal: todo.items.length,
        notesPinned: notes.pinned.length,
        notesActive: notes.active.length,
        notesArchived: notes.archived.length,
        historyEntries: history.length,
      };

      const statusBadge = warnings.length === 0 ? 'OK' : `WARNINGS (${warnings.length})`;
      const lines: string[] = [
        `Agent Bridge Check [${statusBadge}]: ${bridgeDir}`,
        `- Directory exists: ${existsNow ? 'yes' : 'no'}`,
        `- Created: ${created.length ? created.join(', ') : 'none'}`,
        `- Missing: ${missing.length ? missing.join(', ') : 'none'}`,
      ];

      if (staleLockRemoved) {
        lines.push('- Stale lock removed: yes');
      }
      if (archivedCompletedPlan) {
        lines.push(
          `- Auto-archived completed plan: "${archivedCompletedPlan.title}" (${archivedCompletedPlan.doneTodos}/${archivedCompletedPlan.totalTodos} todos done) -> history.md (plan.md & todo.md reset)`,
        );
      }

      lines.push(
        `- Plan: ${state.planTitle ? `${state.planTitle} (${state.planKind}, ${state.planStatus})` : 'none'}`,
        `- Todos: ${state.todosOpen} open / ${state.todosTotal} total`,
        `- Notes: ${state.notesPinned} pinned, ${state.notesActive} active, ${state.notesArchived} archived`,
        `- History: ${state.historyEntries} entries`,
        `- .gitignore: ${gitignore.hasBridge ? (gitignore.updated ? 'updated' : 'ok') : 'missing'}`,
      );

      if (warnings.length > 0) {
        lines.push('- Warnings:');
        for (const w of warnings) {
          lines.push(`  - ${w}`);
        }
      }

      return {
        bridgeDir,
        exists: existsNow,
        created,
        missing,
        staleLockRemoved,
        gitignoreHasBridge: gitignore.hasBridge,
        gitignoreUpdated: gitignore.updated,
        legacyAgentsPlansExists,
        crlfFiles,
        archivedCompletedPlan,
        state,
        warnings,
        reportText: lines.join('\n'),
      };
    };

    if (bridgeDirExists || autoCreate) {
      return withFileLock(bridgeDir, runCheck);
    }
    return runCheck();
  }
}
