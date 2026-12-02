import { McpServer } from '@modelcontextprotocol/server';
import { loadConfig, type BridgeConfig } from './config.js';
import { resolveProjectPath } from './project-resolver.js';
import { BridgeStore } from './storage/store.js';
import { registerContextTools } from './tools/context-tools.js';
import { registerHistoryTools } from './tools/history-tools.js';
import { registerNoteTools } from './tools/note-tools.js';
import { registerPlanTools } from './tools/plan-tools.js';
import { registerTodoTools } from './tools/todo-tools.js';

function buildServerInstructions(config: BridgeConfig): string {
  if (config.agentRole === 'planner') {
    return (
      'You are connected to bmc-agent-bridge in PLANNER role. ' +
      'In any project with a .agent/ directory, start by calling get_context (or check_bridge to verify/auto-initialize .agent/ and auto-archive any completed plan). ' +
      'plan.md holds design/context only (kind, summary, root_cause for bugfix, proposal, pitfalls, tips), while todo.md is the single executable checklist. ' +
      'Use set_plan to publish plans and seed todo.md, add_note for renames/warnings, and after verifying completed implementation call complete_plan to archive plan.md + todo.md to history.md and reset both files. ' +
      'Do NOT edit project source code directly unless the user explicitly asks you to implement.'
    );
  }

  if (config.agentRole === 'implementer') {
    return (
      'You are connected to bmc-agent-bridge in IMPLEMENTER role. ' +
      'Start tasks by calling get_context (or check_bridge if .agent/ is missing or needs verification) to read .agent/plan.md (Proposal, Root Cause, Pitfalls, Tips) and .agent/todo.md. ' +
      'Implement the proposed changes, mark tasks with update_todo, resolve read ephemeral notes with resolve_note, log changes with log_history, and call update_plan_status(status="ready_for_verification") when done.'
    );
  }

  return (
    'You are connected to bmc-agent-bridge. ' +
    'Start tasks by calling get_context or check_bridge, write plans with set_plan (design in plan.md, tasks in todo.md), track tasks with update_todo, share notes via add_note/resolve_note, and call complete_plan once verified.'
  );
}

/**
 * Creates and configures the `bmc-agent-bridge-mcp` server instance with all 14 tools.
 */
export function createBridgeServer(config: BridgeConfig = loadConfig()): McpServer {
  const server = new McpServer(
    {
      name: 'bmc-agent-bridge-mcp',
      title: 'BMC - agent-bridge-mcp',
      version: '0.2.0',
    },
    {
      instructions: buildServerInstructions(config),
    },
  );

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
