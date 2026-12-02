import * as z from 'zod/v4';
import { resolveAgent } from '../config.js';
import { formatHistory } from '../storage/history-codec.js';
import { textResult, withToolErrorHandling, type ToolDeps } from './types.js';

export function registerHistoryTools({ server, store, config, resolveProject }: ToolDeps): void {
  server.registerTool(
    'log_history',
    {
      description: 'Prepend a structured verification, change, decision, or handoff entry to .agent/history.md.',
      inputSchema: z.object({
        project_path: z.string().optional().describe('Absolute path to the target project root'),
        title: z.string().min(1).describe('Short entry title'),
        details: z.string().min(1).describe('Detailed summary of what was verified, changed, or decided'),
        category: z
          .enum(['verification', 'change', 'decision', 'handoff'])
          .optional()
          .describe('Entry category (default handoff)'),
        agent: z.string().optional().describe('Override agent name (defaults to AGENT_NAME env)'),
      }),
    },
    async ({ project_path, title, details, category, agent }) =>
      withToolErrorHandling(async () => {
        const root = await resolveProject(project_path);
        const effectiveAgent = resolveAgent(agent, config);
        const entry = await store.logHistory(root, {
          title,
          details,
          category,
          agent: effectiveAgent,
        });
        return textResult(
          `Logged [${entry.category}] "${entry.title}" to history.md (by ${entry.agent} at ${entry.timestamp}).`,
        );
      }),
  );

  server.registerTool(
    'get_history',
    {
      description: 'Read recent entries from .agent/history.md with optional limit and keyword search.',
      inputSchema: z.object({
        project_path: z.string().optional().describe('Absolute path to the target project root'),
        limit: z
          .number()
          .int()
          .min(1)
          .max(50)
          .optional()
          .describe('Maximum entries to return (default 5, max 50)'),
        search: z.string().optional().describe('Case-insensitive keyword filter across title, body, category, and agent'),
      }),
    },
    async ({ project_path, limit, search }) =>
      withToolErrorHandling(async () => {
        const root = await resolveProject(project_path);
        const res = await store.getHistory(root, { limit, search });
        if (res.entries.length === 0) {
          return textResult('No matching history entries found.');
        }
        return textResult(
          `Showing ${res.entries.length} of ${res.total} matching history entries:\n\n${formatHistory(res.entries)}`,
        );
      }),
  );
}
