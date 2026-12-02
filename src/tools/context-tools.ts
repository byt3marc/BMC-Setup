import * as z from 'zod/v4';
import { textResult, withToolErrorHandling, type ToolDeps } from './types.js';

export function registerContextTools({ server, store, resolveProject }: ToolDeps): void {
  server.registerTool(
    'init_bridge',
    {
      description:
        'Initialize the .agent/ directory with clean plan.md, todo.md, history.md, and notes.md files. Idempotent unless force=true.',
      inputSchema: z.object({
        project_path: z.string().optional().describe('Absolute path to the target project root'),
        force: z.boolean().optional().describe('Overwrite existing bridge files if true (default false)'),
        add_to_gitignore: z
          .boolean()
          .optional()
          .describe('Append the bridge directory to .gitignore if not already present'),
      }),
    },
    async ({ project_path, force, add_to_gitignore }) =>
      withToolErrorHandling(async () => {
        const root = await resolveProject(project_path);
        const res = await store.initBridge(root, { force, addToGitignore: add_to_gitignore });
        const lines = [
          `Bridge directory: ${res.bridgeDir}`,
          `Created: ${res.created.length ? res.created.join(', ') : 'none'}`,
          `Skipped: ${res.skipped.length ? res.skipped.join(', ') : 'none'}`,
        ];
        if (add_to_gitignore) {
          lines.push(`.gitignore updated: ${res.gitignoreUpdated ? 'yes' : 'already present'}`);
        }
        return textResult(lines.join('\n'));
      }),
  );

  server.registerTool(
    'get_context',
    {
      description:
        'Get a compact handoff briefing for a project: active plan, open todos, pinned and active notes, and recent history entries.',
      inputSchema: z.object({
        project_path: z.string().optional().describe('Absolute path to the target project root'),
        history_limit: z
          .number()
          .int()
          .min(1)
          .max(20)
          .optional()
          .describe('Maximum recent history entries to include (default 3, max 20)'),
        include_done_todos: z
          .boolean()
          .optional()
          .describe('Include completed todo items (default false)'),
      }),
    },
    async ({ project_path, history_limit, include_done_todos }) =>
      withToolErrorHandling(async () => {
        const root = await resolveProject(project_path);
        const ctx = await store.getContext(root, {
          historyLimit: history_limit,
          includeDoneTodos: include_done_todos,
        });
        return textResult(ctx.summaryText);
      }),
  );
}
