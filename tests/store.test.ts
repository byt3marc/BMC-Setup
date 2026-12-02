import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BridgeStore } from '../src/storage/store.js';

describe('BridgeStore', () => {
  let tempDir: string;
  let store: BridgeStore;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-bridge-store-'));
    store = new BridgeStore('.agent');
  });

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('initializes idempotently, supports force reset, and updates .gitignore once', async () => {
    const first = await store.initBridge(tempDir, { addToGitignore: true });
    expect(first.created).toEqual(['plan.md', 'todo.md', 'history.md', 'notes.md']);
    expect(first.skipped).toEqual([]);
    expect(first.gitignoreUpdated).toBe(true);

    const second = await store.initBridge(tempDir, { addToGitignore: true });
    expect(second.created).toEqual([]);
    expect(second.skipped).toEqual(['plan.md', 'todo.md', 'history.md', 'notes.md']);
    expect(second.gitignoreUpdated).toBe(false);

    const gitignore = await fs.readFile(path.join(tempDir, '.gitignore'), 'utf8');
    expect(gitignore.trim()).toBe('.agent/');

    await fs.writeFile(path.join(tempDir, '.agent', 'plan.md'), 'modified', 'utf8');
    const forced = await store.initBridge(tempDir, { force: true });
    expect(forced.created).toEqual(['plan.md', 'todo.md', 'history.md', 'notes.md']);
    const planRaw = await fs.readFile(path.join(tempDir, '.agent', 'plan.md'), 'utf8');
    expect(planRaw).toContain('_No active plan._');
  });

  it('archives previous plan and todos into history.md when creating a new plan', async () => {
    await store.initBridge(tempDir);

    await store.setPlan(tempDir, {
      title: 'Phase 1 Auth',
      summary: 'Implement JWT auth',
      steps: ['Add signer', 'Add middleware'],
      agent: 'antigravity',
    });
    await store.updatePlanStep(tempDir, { stepId: 'P1', done: true, agent: 'zed' });
    await store.addTodo(tempDir, { items: ['Write unit tests', 'Update docs'], agent: 'antigravity' });
    await store.updateTodo(tempDir, { id: 'T1', done: true, agent: 'zed' });

    const rollover = await store.setPlan(tempDir, {
      title: 'Phase 2 Billing',
      steps: ['Create Stripe webhook'],
      agent: 'antigravity',
    });

    expect(rollover.archivedPrevious).toBe(true);
    expect(rollover.archivedSummary).toBe('Phase 1 Auth');

    const history = await store.getHistory(tempDir);
    expect(history.total).toBe(1);
    expect(history.entries[0].category).toBe('plan_archived');
    expect(history.entries[0].title).toBe('Phase 1 Auth');
    expect(history.entries[0].body).toContain('1/2 steps done');
    expect(history.entries[0].body).toContain('Archived Todos**: 1/2 done');

    const ctx = await store.getContext(tempDir);
    expect(ctx.summaryText).toContain('Active Plan: Phase 2 Billing');
    expect(ctx.summaryText).toContain('Todos (0 open / 0 total)');
  });

  it('carries over open todos when carryOverOpenTodos is true', async () => {
    await store.setPlan(tempDir, {
      title: 'Plan A',
      steps: ['Step 1'],
      agent: 'antigravity',
    });
    await store.addTodo(tempDir, { items: ['Done task', 'Open task'], agent: 'antigravity' });
    await store.updateTodo(tempDir, { id: 'T1', done: true, agent: 'zed' });

    await store.setPlan(tempDir, {
      title: 'Plan B',
      steps: ['Step 1'],
      carryOverOpenTodos: true,
      agent: 'antigravity',
    });

    const ctx = await store.getContext(tempDir);
    expect(ctx.summaryText).toContain('Todos (1 open / 1 total)');
    expect(ctx.summaryText).toContain('Open task');

    const todoRaw = await fs.readFile(path.join(tempDir, '.agent', 'todo.md'), 'utf8');
    expect(todoRaw).toContain('Open task');
    expect(todoRaw).not.toContain('Done task');
  });

  it('manages pinned and ephemeral notes lifecycle and omits archived from getContext', async () => {
    const n1 = await store.addNote(tempDir, {
      content: 'Renamed Foo -> Bar',
      kind: 'pinned',
      agent: 'antigravity',
    });
    const n2 = await store.addNote(tempDir, {
      content: 'Check port 3001',
      kind: 'ephemeral',
      agent: 'zed',
    });

    expect(n1.id).toBe('N1');
    expect(n2.id).toBe('N2');

    await store.resolveNote(tempDir, { id: 'N2', action: 'archive', agent: 'antigravity' });

    const ctx = await store.getContext(tempDir);
    expect(ctx.summaryText).toContain('Renamed Foo -> Bar');
    expect(ctx.summaryText).not.toContain('Check port 3001');
    expect(ctx.summaryText).toContain('1 pinned, 0 active, 1 archived');

    const allNotes = await store.getNotes(tempDir, { includeArchived: true });
    expect(allNotes.archived).toHaveLength(1);

    await store.resolveNote(tempDir, { id: 'N1', action: 'unpin', agent: 'antigravity' });
    const afterUnpin = await store.getNotes(tempDir);
    expect(afterUnpin.pinned).toHaveLength(0);
    expect(afterUnpin.active).toHaveLength(1);
  });

  it('filters history by keyword and respects limit', async () => {
    await store.logHistory(tempDir, {
      title: 'First check',
      details: 'Database migration verified',
      category: 'verification',
      agent: 'antigravity',
    });
    await store.logHistory(tempDir, {
      title: 'Second change',
      details: 'Refactored login form',
      category: 'change',
      agent: 'zed',
    });

    const searchRes = await store.getHistory(tempDir, { search: 'migration' });
    expect(searchRes.total).toBe(1);
    expect(searchRes.entries[0].title).toBe('First check');

    const limited = await store.getHistory(tempDir, { limit: 1 });
    expect(limited.entries).toHaveLength(1);
    expect(limited.total).toBe(2);
  });

  it('handles 10 concurrent addTodo writes safely via file lock', async () => {
    await store.initBridge(tempDir);

    await Promise.all(
      Array.from({ length: 10 }, (_, idx) =>
        store.addTodo(tempDir, { items: [`Concurrent task ${idx + 1}`], agent: 'zed' }),
      ),
    );

    const ctx = await store.getContext(tempDir, { includeDoneTodos: true });
    expect(ctx.summaryText).toContain('Todos (10 open / 10 total)');
    for (let i = 1; i <= 10; i++) {
      expect(ctx.summaryText).toContain(`Concurrent task ${i}`);
    }
  });
});
