import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport, getDefaultEnvironment } from '@modelcontextprotocol/client/stdio';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createBridgeServer } from '../src/server.js';

describe('MCP Server E2E', () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-bridge-mcp-e2e-'));
  });

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('exposes all 13 tools and supports full Planner -> Implementer -> Complete lifecycle', async () => {
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const server = createBridgeServer({
      agentName: 'antigravity',
      agentRole: 'planner',
      bridgeDir: '.agent',
    });
    const client = new Client({ name: 'test-client', version: '1.0.0' });

    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    try {
      const { tools } = await client.listTools();
      const names = tools.map((t) => t.name).sort();
      expect(names).toEqual([
        'add_note',
        'add_todo',
        'check_bridge',
        'complete_plan',
        'get_context',
        'get_history',
        'get_notes',
        'init_bridge',
        'log_history',
        'remove_todo',
        'resolve_note',
        'set_plan',
        'update_plan_status',
        'update_todo',
      ]);

      const checkCreateRes = await client.callTool({
        name: 'check_bridge',
        arguments: { project_path: tempDir },
      });
      const checkCreateText = (checkCreateRes.content as Array<{ type: string; text: string }>)[0].text;
      expect(checkCreateText).toContain('Created: plan.md, todo.md, history.md, notes.md');
      const setPlanRes = await client.callTool({
        name: 'set_plan',
        arguments: {
          project_path: tempDir,
          title: 'Fix Login Bug',
          kind: 'bugfix',
          root_cause: 'Token validator skipped exp check.',
          proposal: 'Update `src/auth/service.ts` to validate `exp`.',
          pitfalls: ['Do not disable signature verification'],
          tips: ['Use existing test helper in tests/auth.ts'],
          steps: ['Fix exp check', 'Run auth tests'],
        },
      });
      const setPlanText = (setPlanRes.content as Array<{ type: string; text: string }>)[0].text;
      expect(setPlanText).toContain('Role reminder (planner)');
      expect(setPlanText).toContain('T1, T2');

      await client.callTool({
        name: 'add_note',
        arguments: {
          project_path: tempDir,
          content: 'Renamed AuthMgr -> AuthService',
          kind: 'pinned',
        },
      });

      const ctxRes = await client.callTool({
        name: 'get_context',
        arguments: { project_path: tempDir },
      });
      const ctxText = (ctxRes.content as Array<{ type: string; text: string }>)[0].text;
      expect(ctxText).toContain('Role: PLANNER');
      expect(ctxText).toContain('Fix Login Bug');
      expect(ctxText).toContain('Token validator skipped exp check.');
      expect(ctxText).toContain('Do not disable signature verification');
      expect(ctxText).toContain('Renamed AuthMgr -> AuthService');

      // Zed marks T1 done, leaves T2 open -> complete_plan should reject
      await client.callTool({
        name: 'update_todo',
        arguments: { project_path: tempDir, id: 'T1', done: true, agent: 'zed' },
      });
      const blockedComplete = await client.callTool({
        name: 'complete_plan',
        arguments: {
          project_path: tempDir,
          verification_summary: 'Attempted early completion',
        },
      });
      expect(blockedComplete.isError).toBe(true);

      // Zed finishes T2 and marks ready_for_verification
      await client.callTool({
        name: 'update_todo',
        arguments: { project_path: tempDir, id: 'T2', done: true, agent: 'zed' },
      });
      await client.callTool({
        name: 'update_plan_status',
        arguments: { project_path: tempDir, status: 'ready_for_verification', agent: 'zed' },
      });

      // Antigravity verifies and completes plan -> archives to history.md and resets plan.md + todo.md
      const completedRes = await client.callTool({
        name: 'complete_plan',
        arguments: {
          project_path: tempDir,
          verification_summary: 'All auth tests passed.',
        },
      });
      expect(completedRes.isError).not.toBe(true);

      const afterCtx = await client.callTool({
        name: 'get_context',
        arguments: { project_path: tempDir },
      });
      const afterText = (afterCtx.content as Array<{ type: string; text: string }>)[0].text;
      expect(afterText).toContain('_No active plan._');
      expect(afterText).toContain('Todos (0 open / 0 total)');
      expect(afterText).toContain('Fix Login Bug');
      expect(afterText).toContain('All auth tests passed.');

      const badPath = await client.callTool({
        name: 'get_context',
        arguments: { project_path: path.join(tempDir, 'does-not-exist') },
      });
      expect(badPath.isError).toBe(true);
    } finally {
      await client.close();
      await server.close();
    }
  });

  it('completes a real stdio transport handshake against dist/index.js', async () => {
    const distEntry = path.resolve('dist', 'index.js');
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [distEntry],
      env: { ...getDefaultEnvironment(), AGENT_NAME: 'test-stdio', AGENT_ROLE: 'implementer' },
      stderr: 'pipe',
    });
    const client = new Client({ name: 'stdio-smoke-client', version: '1.0.0' });

    await client.connect(transport);
    try {
      const { tools } = await client.listTools();
      expect(tools).toHaveLength(14);

      const res = await client.callTool({
        name: 'get_context',
        arguments: { project_path: tempDir },
      });
      expect(res.isError).not.toBe(true);
      const text = (res.content as Array<{ type: string; text: string }>)[0].text;
      expect(text).toContain('Role: IMPLEMENTER');
    } finally {
      await client.close();
    }
  });
});
