import * as z from 'zod/v4';
import { resolveAgent } from '../config.js';
import { textResult, withToolErrorHandling, type ToolDeps } from './types.js';

export function registerTodoTools({ server, store, config, resolveProject }: ToolDeps): void {
  server.registerTool(
    'add_todo',
    {
      description: 'Add one or more tasks to .agent/todo.md with automatic sequential IDs (T1, T2...).',
      inputSchema: z.object({
        project_path: z.string().optional().describe('Absolute path to the target project root'),
        items: z.array(z.string().min(1)).min(1).describe('List of task descriptions to add'),
        agent: z.string().optional().describe('Override agent name (defaults to AGENT_NAME env)'),
      }),
    },
    async ({ project_path, items, agent }) =>
      withToolErrorHandling(async () => {
        const root = await resolveProject(project_path);
        const effectiveAgent = resolveAgent(agent, config);
        const res = await store.addTodo(root, { items, agent: effectiveAgent });
        const addedIds = res.added.map((t) => `${t.id}: ${t.text}`).join('\n');
        return textResult(`Added ${res.added.length} todo(s) (total: ${res.total}):\n${addedIds}`);
      }),
  );

  server.registerTool(
    'update_todo',
    {
      description: 'Mark a todo item done/undone or update its text by ID (e.g. T1).',
      inputSchema: z.object({
        project_path: z.string().optional().describe('Absolute path to the target project root'),
        id: z.string().min(1).describe('Todo ID (e.g. T1)'),
        done: z.boolean().optional().describe('Mark completed (true) or pending (false)'),
        text: z.string().min(1).optional().describe('Updated todo text'),
        agent: z.string().optional().describe('Override agent name (defaults to AGENT_NAME env)'),
      }),
    },
    async ({ project_path, id, done, text, agent }) =>
      withToolErrorHandling(async () => {
        const root = await resolveProject(project_path);
        const effectiveAgent = resolveAgent(agent, config);
        const updated = await store.updateTodo(root, {
          id,
          done,
          text,
          agent: effectiveAgent,
        });
        return textResult(
          `Updated ${updated.id}: [${updated.done ? 'x' : ' '}] ${updated.text}`,
        );
      }),
  );

  server.registerTool(
    'remove_todo',
    {
      description: 'Remove a todo item from .agent/todo.md by ID.',
      inputSchema: z.object({
        project_path: z.string().optional().describe('Absolute path to the target project root'),
        id: z.string().min(1).describe('Todo ID to remove (e.g. T1)'),
      }),
    },
    async ({ project_path, id }) =>
      withToolErrorHandling(async () => {
        const root = await resolveProject(project_path);
        const removed = await store.removeTodo(root, { id });
        return textResult(`Removed ${removed.id}: ${removed.text}`);
      }),
  );
}
