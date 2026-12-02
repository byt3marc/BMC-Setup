import * as z from 'zod/v4';
import { resolveAgent } from '../config.js';
import { formatNotes } from '../storage/notes-codec.js';
import { textResult, withToolErrorHandling, type ToolDeps } from './types.js';

export function registerNoteTools({ server, store, config, resolveProject }: ToolDeps): void {
  server.registerTool(
    'add_note',
    {
      description:
        'Leave an inter-agent note in .agent/notes.md. Use kind="pinned" for persistent architecture/rename facts, or kind="ephemeral" for one-off handoff notices.',
      inputSchema: z.object({
        project_path: z.string().optional().describe('Absolute path to the target project root'),
        content: z.string().min(1).describe('Note content (e.g., renamed class/variable or handoff warning)'),
        kind: z
          .enum(['ephemeral', 'pinned'])
          .optional()
          .describe('Note persistence tier (default ephemeral)'),
        agent: z.string().optional().describe('Override agent name (defaults to AGENT_NAME env)'),
      }),
    },
    async ({ project_path, content, kind, agent }) =>
      withToolErrorHandling(async () => {
        const root = await resolveProject(project_path);
        const effectiveAgent = resolveAgent(agent, config);
        const note = await store.addNote(root, {
          content,
          kind,
          agent: effectiveAgent,
        });
        return textResult(`Added ${note.kind} note ${note.id} (by ${note.author}): ${note.content}`);
      }),
  );

  server.registerTool(
    'resolve_note',
    {
      description: 'Archive an ephemeral note as read/resolved, or pin, unpin, or delete a note by ID.',
      inputSchema: z.object({
        project_path: z.string().optional().describe('Absolute path to the target project root'),
        id: z.string().min(1).describe('Note ID (e.g. N1)'),
        action: z
          .enum(['archive', 'pin', 'unpin', 'delete'])
          .optional()
          .describe('Action to perform (default archive)'),
        agent: z.string().optional().describe('Override agent name (defaults to AGENT_NAME env)'),
      }),
    },
    async ({ project_path, id, action, agent }) =>
      withToolErrorHandling(async () => {
        const root = await resolveProject(project_path);
        const effectiveAgent = resolveAgent(agent, config);
        const res = await store.resolveNote(root, {
          id,
          action,
          agent: effectiveAgent,
        });
        return textResult(`Note ${res.note.id} action "${res.action}" completed.`);
      }),
  );

  server.registerTool(
    'get_notes',
    {
      description: 'List notes from .agent/notes.md (pinned + active by default, optionally including archived).',
      inputSchema: z.object({
        project_path: z.string().optional().describe('Absolute path to the target project root'),
        include_archived: z.boolean().optional().describe('Include archived notes (default false)'),
      }),
    },
    async ({ project_path, include_archived }) =>
      withToolErrorHandling(async () => {
        const root = await resolveProject(project_path);
        const notes = await store.getNotes(root, { includeArchived: include_archived });
        return textResult(formatNotes(notes));
      }),
  );
}
