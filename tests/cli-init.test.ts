import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runCheckCli } from '../src/cli-check.js';
import { runInitCli } from '../src/cli-init.js';

describe('CLI init and skill helper script', () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-bridge-cli-'));
  });

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('creates .agent/*.md with LF line endings and handles --gitignore and --force', async () => {
    const code1 = await runInitCli([tempDir]);
    expect(code1).toBe(0);

    for (const file of ['plan.md', 'todo.md', 'history.md', 'notes.md']) {
      const content = await fs.readFile(path.join(tempDir, '.agent', file), 'utf8');
      expect(content).not.toContain('\r');
    }

    const code2 = await runInitCli([tempDir, '--gitignore']);
    expect(code2).toBe(0);
    const gitignore = await fs.readFile(path.join(tempDir, '.gitignore'), 'utf8');
    expect(gitignore).toContain('.agent/');

    await fs.writeFile(path.join(tempDir, '.agent', 'plan.md'), 'custom text', 'utf8');
    const code3 = await runInitCli([tempDir, '--force']);
    expect(code3).toBe(0);
    const resetPlan = await fs.readFile(path.join(tempDir, '.agent', 'plan.md'), 'utf8');
    expect(resetPlan).toContain('_No active plan._');
  });

  it('executes the cross-platform skill helper script against dist/index.js', async () => {
    const helperScript = path.resolve('skills', 'bmc-init-agent-bridge', 'scripts', 'run-init.mjs');
    const distEntry = path.resolve('dist', 'index.js');

    const result = spawnSync(process.execPath, [helperScript, tempDir, '--gitignore'], {
      env: { ...process.env, AGENT_BRIDGE_MCP_PATH: distEntry },
      encoding: 'utf8',
    });

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('Initialized agent bridge at:');
    const notes = await fs.readFile(path.join(tempDir, '.agent', 'notes.md'), 'utf8');
    expect(notes).toContain('# Agent Notes');
  });

  it('runs check CLI in readonly and auto-create modes and executes run-check.mjs', async () => {
    const roCode = await runCheckCli([tempDir, '--readonly']);
    expect(roCode).toBe(0);
    await expect(fs.stat(path.join(tempDir, '.agent'))).rejects.toThrow();

    const fixCode = await runCheckCli([tempDir, '--gitignore']);
    expect(fixCode).toBe(0);
    const gitignore = await fs.readFile(path.join(tempDir, '.gitignore'), 'utf8');
    expect(gitignore).toContain('.agent/');

    const helperScript = path.resolve('skills', 'bmc-check-agent-bridge', 'scripts', 'run-check.mjs');
    const distEntry = path.resolve('dist', 'index.js');
    const result = spawnSync(process.execPath, [helperScript, tempDir], {
      env: { ...process.env, AGENT_BRIDGE_MCP_PATH: distEntry },
      encoding: 'utf8',
    });
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('Agent Bridge Check');
  });
});
