#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const customEntry = process.env.AGENT_BRIDGE_MCP_PATH?.trim();
const defaultEntry = path.join(os.homedir(), 'mcp-servers', 'agent-bridge-mcp', 'dist', 'index.js');
const entryPath = customEntry || defaultEntry;

if (!fs.existsSync(entryPath)) {
  console.error(
    `agent-bridge-mcp entry not found at: ${entryPath}\n` +
      'Build it with "npm run build" in your agent-bridge-mcp directory, or set AGENT_BRIDGE_MCP_PATH.',
  );
  process.exit(1);
}

const result = spawnSync(process.execPath, [entryPath, 'check', ...process.argv.slice(2)], {
  stdio: 'inherit',
});

process.exit(result.status ?? 1);
