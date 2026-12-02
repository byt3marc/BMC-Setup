import * as z from 'zod/v4';
import { resolveAgent } from '../config.js';
import { textResult, withToolErrorHandling, type ToolDeps } from './types.js';

export function registerContextTools({ server, store, config, resolveProject }: ToolDeps): void {
  server.registerTool(
    'check_bridge',
    {
      description:
        'Inspect and verify .agent/ health. Auto-creates missing .agent/*.md files by default, detects .gitignore/CRLF/legacy .agents/plans issues, and automatically archives any plan marked status="completed" into history.md while cleaning plan.md and todo.md.',
      inputSchema: z.object({
        project_path: z.string().optional().describe('Absolute path to the target project root'),
        auto_create: z
          .boolean()
          .optional()
          .describe('Auto-create missing .agent/*.md files (default true)'),
        auto_archive_completed: z
          .boolean()
          .optional()
          .describe(
            'Auto-archive a plan marked status="completed" to history.md and clean plan.md/todo.md (default true)',
          ),
        add_to_gitignore: z
          .boolean()
          .optional()
          .describe('Append the bridge directory to .gitignore if missing (default false)'),
        agent: z.string().optional().describe('Override agent name (defaults to AGENT_NAME env)'),
      }),
    },
    async ({ project_path, auto_create, auto_archive_completed, add_to_gitignore, agent }) =>
      withToolErrorHandling(async () => {
        const root = await resolveProject(project_path);
        const res = await store.checkBridge(root, {
          autoCreate: auto_create,
          autoArchiveCompleted: auto_archive_completed,
          addToGitignore: add_to_gitignore,
          agent: resolveAgent(agent, config),
        });
        return textResult(res.reportText);
      }),
  );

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
          agentRole: config.agentRole,
        });
        return textResult(ctx.summaryText);
      }),
  );
}
