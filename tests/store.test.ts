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

  it('requires rootCause for bugfix plans, seeds todo.md, and archives previous plan on rollover', async () => {
    await store.initBridge(tempDir);

    await expect(
      store.setPlan(tempDir, {
        title: 'Broken Login',
        kind: 'bugfix',
        steps: ['Fix bug'],
        agent: 'antigravity',
      }),
    ).rejects.toThrow('root_cause is required');

    const p1 = await store.setPlan(tempDir, {
      title: 'Fix JWT Expiry',
      kind: 'bugfix',
      summary: 'Reject expired tokens',
      rootCause: 'Missing exp check in src/auth/jwt.ts',
      proposal: 'Add `exp` validation in `verifyToken()`.',
      pitfalls: ['Do not bypass signature validation'],
      tips: ['Check existing tests in tests/jwt.test.ts'],
      steps: ['Update verifyToken', 'Add expired token test'],
      agent: 'antigravity',
    });

    expect(p1.todosCreated.map((t) => t.id)).toEqual(['T1', 'T2']);
    const planRaw = await fs.readFile(path.join(tempDir, '.agent', 'plan.md'), 'utf8');
    expect(planRaw).not.toContain('## Steps');
    expect(planRaw).toContain('## Root Cause');
    expect(planRaw).toContain('## Pitfalls (Do Not)');

    await store.updateTodo(tempDir, { id: 'T1', done: true, agent: 'zed' });

    const rollover = await store.setPlan(tempDir, {
      title: 'Phase 2 Billing',
      kind: 'feature',
      steps: ['Create Stripe webhook'],
      agent: 'antigravity',
    });

    expect(rollover.archivedPrevious).toBe(true);
    expect(rollover.archivedSummary).toBe('Fix JWT Expiry');
    expect(rollover.todosCreated.map((t) => t.id)).toEqual(['T1']);

    const history = await store.getHistory(tempDir);
    expect(history.total).toBe(1);
    expect(history.entries[0].category).toBe('plan_archived');
    expect(history.entries[0].title).toBe('Fix JWT Expiry');
    expect(history.entries[0].body).toContain('1/2 done');

    const ctx = await store.getContext(tempDir, { agentRole: 'planner' });
    expect(ctx.summaryText).toContain('Role: PLANNER');
    expect(ctx.summaryText).toContain('Active Plan: Phase 2 Billing');
    expect(ctx.summaryText).toContain('Todos (1 open / 1 total)');
  });

  it('completePlan blocks on open todos unless force=true, then archives and resets plan.md + todo.md', async () => {
    await store.setPlan(tempDir, {
      title: 'Refactor Cache',
      kind: 'refactor',
      proposal: 'Use LRU map in cache.ts',
      pitfalls: ['Do not mutate shared map keys'],
      tips: ['Run npm test after editing'],
      steps: ['Update cache.ts', 'Add unit tests'],
      agent: 'antigravity',
    });

    await store.updateTodo(tempDir, { id: 'T1', done: true, agent: 'zed' });
    await store.updatePlanStatus(tempDir, { status: 'ready_for_verification', agent: 'zed' });

    await expect(
      store.completePlan(tempDir, {
        verificationSummary: 'Verified cache tests',
        agent: 'antigravity',
      }),
    ).rejects.toThrow('1 todo(s) are still open');

    await store.updateTodo(tempDir, { id: 'T2', done: true, agent: 'zed' });

    const completed = await store.completePlan(tempDir, {
      verificationSummary: 'All 12 cache tests pass.',
      agent: 'antigravity',
    });

    expect(completed).toEqual({
      archivedTitle: 'Refactor Cache',
      doneTodos: 2,
      totalTodos: 2,
    });

    const planRaw = await fs.readFile(path.join(tempDir, '.agent', 'plan.md'), 'utf8');
    const todoRaw = await fs.readFile(path.join(tempDir, '.agent', 'todo.md'), 'utf8');
    expect(planRaw).toContain('_No active plan._');
    expect(todoRaw).toContain('_No todo items._');

    const history = await store.getHistory(tempDir);
    expect(history.entries[0].category).toBe('plan_completed');
    expect(history.entries[0].body).toContain('All 12 cache tests pass.');
  });

  it('carries over open todos alongside new steps when carryOverOpenTodos is true', async () => {
    await store.setPlan(tempDir, {
      title: 'Plan A',
      kind: 'feature',
      steps: ['Done task', 'Open task'],
      agent: 'antigravity',
    });
    await store.updateTodo(tempDir, { id: 'T1', done: true, agent: 'zed' });

    await store.setPlan(tempDir, {
      title: 'Plan B',
      kind: 'feature',
      steps: ['New task'],
      carryOverOpenTodos: true,
      agent: 'antigravity',
    });

    const todoRaw = await fs.readFile(path.join(tempDir, '.agent', 'todo.md'), 'utf8');
    expect(todoRaw).toContain('Open task');
    expect(todoRaw).toContain('New task');
    expect(todoRaw).not.toContain('Done task');
  });

  it('displays proposal, pitfalls, tips, and implementer role directive in getContext', async () => {
    await store.setPlan(tempDir, {
      title: 'Feature X',
      kind: 'feature',
      proposal: 'Update `src/foo.ts` to export `bar()`.',
      pitfalls: ['Do not break default export'],
      tips: ['Check tsconfig strict mode'],
      steps: ['Update foo.ts'],
      agent: 'antigravity',
    });

    const ctx = await store.getContext(tempDir, { agentRole: 'implementer' });
    expect(ctx.summaryText).toContain('Role: IMPLEMENTER');
    expect(ctx.summaryText).toContain('### Proposal');
    expect(ctx.summaryText).toContain('### Pitfalls (Do Not)');
    expect(ctx.summaryText).toContain('### Tips');
    expect(ctx.summaryText).toContain('Update `src/foo.ts` to export `bar()`.');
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

  it('checkBridge auto-creates missing files, warns on legacy .agents/plans, and respects readonly', async () => {
    await fs.mkdir(path.join(tempDir, '.agents', 'plans'), { recursive: true });

    const readonlyRes = await store.checkBridge(tempDir, {
      autoCreate: false,
      autoArchiveCompleted: false,
    });
    expect(readonlyRes.exists).toBe(false);
    expect(readonlyRes.missing).toEqual(['plan.md', 'todo.md', 'history.md', 'notes.md']);
    expect(readonlyRes.legacyAgentsPlansExists).toBe(true);

    const autoRes = await store.checkBridge(tempDir, { addToGitignore: true });
    expect(autoRes.exists).toBe(true);
    expect(autoRes.created).toEqual(['plan.md', 'todo.md', 'history.md', 'notes.md']);
    expect(autoRes.gitignoreUpdated).toBe(true);
    expect(autoRes.reportText).toContain('Legacy .agents/plans/ directory detected');
  });

  it('checkBridge auto-archives a plan marked status="completed" and cleans plan.md + todo.md', async () => {
    await store.setPlan(tempDir, {
      title: 'Auto Archive Target',
      kind: 'feature',
      summary: 'Ready to archive',
      steps: ['Done step'],
      agent: 'antigravity',
    });
    await store.updateTodo(tempDir, { id: 'T1', done: true, agent: 'zed' });
    await store.updatePlanStatus(tempDir, { status: 'completed', agent: 'zed' });

    const res = await store.checkBridge(tempDir, { agent: 'cli-check' });
    expect(res.archivedCompletedPlan).toEqual({
      title: 'Auto Archive Target',
      doneTodos: 1,
      totalTodos: 1,
    });
    expect(res.state.planTitle).toBeNull();
    expect(res.state.todosTotal).toBe(0);
    expect(res.state.historyEntries).toBe(1);

    const planRaw = await fs.readFile(path.join(tempDir, '.agent', 'plan.md'), 'utf8');
    const todoRaw = await fs.readFile(path.join(tempDir, '.agent', 'todo.md'), 'utf8');
    expect(planRaw).toContain('_No active plan._');
    expect(todoRaw).toContain('_No todo items._');
  });
});
