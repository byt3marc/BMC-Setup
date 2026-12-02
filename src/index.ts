#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import { runCheckCli } from './cli-check.js';
import { runInitCli } from './cli-init.js';
import { createBridgeServer } from './server.js';

async function main(): Promise<void> {
  if (process.argv[2] === 'init') {
    const code = await runInitCli(process.argv.slice(3));
    process.exitCode = code;
    return;
  }

  if (process.argv[2] === 'check') {
    const code = await runCheckCli(process.argv.slice(3));
    process.exitCode = code;
    return;
  }

  const server = createBridgeServer();
  const transport = new StdioServerTransport();

  const shutdown = async (): Promise<void> => {
    try {
      await server.close();
    } catch {
      // Ignore shutdown errors.
    }
    process.exit(0);
  };

  process.on('SIGINT', () => {
    void shutdown();
  });
  process.on('SIGTERM', () => {
    void shutdown();
  });

  await server.connect(transport);
}

main().catch((err) => {
  const message = err instanceof Error ? err.stack || err.message : String(err);
  process.stderr.write(`[agent-bridge-mcp] Fatal error: ${message}\n`);
  process.exit(1);
});
