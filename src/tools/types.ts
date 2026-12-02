import type { CallToolResult, McpServer } from '@modelcontextprotocol/server';
import type { BridgeConfig } from '../config.js';
import type { BridgeStore } from '../storage/store.js';

export interface ToolDeps {
  server: McpServer;
  store: BridgeStore;
  config: BridgeConfig;
  resolveProject: (explicitPath?: string) => Promise<string>;
}

export function textResult(text: string): CallToolResult {
  return {
    content: [{ type: 'text', text }],
  };
}

export async function withToolErrorHandling(fn: () => Promise<CallToolResult>): Promise<CallToolResult> {
  try {
    return await fn();
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      isError: true,
      content: [{ type: 'text', text: `Error: ${message}` }],
    };
  }
}
