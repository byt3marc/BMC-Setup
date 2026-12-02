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

  it('exposes all 12 tools and supports Antigravity <-> Zed handoff workflow', async () => {
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const server = createBridgeServer({ agentName: 'antigravity', bridgeDir: '.agent' });
    const client = new Client({ name: 'test-client', version: '1.0.0' });

    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    try {
      const { tools } = await client.listTools();
      const names = tools.map((t) => t.name).sort();
      expect(names).toEqual([
        'add_note',
        'add_todo',
        'get_context',
        'get_history',
        'get_notes',
        'init_bridge',
        'log_history',
        'remove_todo',
        'resolve_note',
        'set_plan',
        'update_plan_step',
        'update_todo',
      ]);

      await client.callTool({ name: 'init_bridge', arguments: { project_path: tempDir } });
      await client.callTool({
        name: 'set_plan',
        arguments: {
          project_path: tempDir,
          title: 'Build Login Flow',
          steps: ['Create auth service', 'Wire Zed UI'],
        },
      });
      await client.callTool({
        name: 'add_todo',
        arguments: { project_path: tempDir, items: ['Run vitest'] },
      });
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
      expect(ctxText).toContain('Build Login Flow');
      expect(ctxText).toContain('Renamed AuthMgr -> AuthService');

      await client.callTool({
        name: 'update_plan_step',
        arguments: { project_path: tempDir, step_id: 'P1', done: true, agent: 'zed' },
      });
      await client.callTool({
        name: 'log_history',
        arguments: {
          project_path: tempDir,
          title: 'Zed implementation check',
          details: 'Verified AuthService exports',
          category: 'verification',
          agent: 'zed',
        },
      });

      await client.callTool({
        name: 'set_plan',
        arguments: {
          project_path: tempDir,
          title: 'Next Feature',
          steps: ['Start phase 2'],
        },
      });

      const histRes = await client.callTool({
        name: 'get_history',
        arguments: { project_path: tempDir, limit: 5 },
      });
      const histText = (histRes.content as Array<{ type: string; text: string }>)[0].text;
      expect(histText).toContain('Build Login Flow');
      expect(histText).toContain('Zed implementation check');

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
      env: { ...getDefaultEnvironment(), AGENT_NAME: 'test-stdio' },
      stderr: 'pipe',
    });
    const client = new Client({ name: 'stdio-smoke-client', version: '1.0.0' });

    await client.connect(transport);
    try {
      const { tools } = await client.listTools();
      expect(tools).toHaveLength(12);

      const res = await client.callTool({
        name: 'get_context',
        arguments: { project_path: tempDir },
      });
      expect(res.isError).not.toBe(true);
    } finally {
      await client.close();
    }
  });
});
