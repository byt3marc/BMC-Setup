import { McpServer } from '@modelcontextprotocol/server';
import { loadConfig, type BridgeConfig } from './config.js';
import { resolveProjectPath } from './project-resolver.js';
import { BridgeStore } from './storage/store.js';
import { registerContextTools } from './tools/context-tools.js';
import { registerHistoryTools } from './tools/history-tools.js';
import { registerNoteTools } from './tools/note-tools.js';
import { registerPlanTools } from './tools/plan-tools.js';
import { registerTodoTools } from './tools/todo-tools.js';

/**
 * Creates and configures the `agent-bridge-mcp` server instance with all 12 tools.
 */
export function createBridgeServer(config: BridgeConfig = loadConfig()): McpServer {
  const server = new McpServer({
    name: 'bmc-agent-bridge-mcp',
    title: 'BMC - agent-bridge-mcp',
    version: '0.1.0',
  });

  const store = new BridgeStore(config.bridgeDir);

  const resolveProject = (explicitPath?: string): Promise<string> =>
    resolveProjectPath({
      explicitPath,
      config,
      getClientRoots: async () => {
        const res = await server.server.listRoots();
        return res.roots;
      },
    });

  const deps = { server, store, config, resolveProject };
  registerContextTools(deps);
  registerPlanTools(deps);
  registerTodoTools(deps);
  registerNoteTools(deps);
  registerHistoryTools(deps);

  return server;
}
