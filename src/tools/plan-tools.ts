import * as z from 'zod/v4';
import { resolveAgent } from '../config.js';
import { textResult, withToolErrorHandling, type ToolDeps } from './types.js';

const planStatusSchema = z.enum(['draft', 'in_progress', 'completed', 'blocked']);

export function registerPlanTools({ server, store, config, resolveProject }: ToolDeps): void {
  server.registerTool(
    'set_plan',
    {
      description:
        'Create or replace the active plan in .agent/plan.md. Automatically archives any previous plan and todos into .agent/history.md.',
      inputSchema: z.object({
        project_path: z.string().optional().describe('Absolute path to the target project root'),
        title: z.string().min(1).describe('Title of the new plan'),
        summary: z.string().optional().describe('Optional short summary or goal of the plan'),
        steps: z.array(z.string().min(1)).min(1).describe('Ordered list of plan steps'),
        status: planStatusSchema.optional().describe('Initial plan status (default in_progress)'),
        archive_todos: z
          .boolean()
          .optional()
          .describe('Archive existing todo.md items into history.md (default true)'),
        carry_over_open_todos: z
          .boolean()
          .optional()
          .describe('Keep uncompleted todo items in todo.md after archiving (default false)'),
        agent: z.string().optional().describe('Override agent name (defaults to AGENT_NAME env)'),
      }),
    },
    async ({
      project_path,
      title,
      summary,
      steps,
      status,
      archive_todos,
      carry_over_open_todos,
      agent,
    }) =>
      withToolErrorHandling(async () => {
        const root = await resolveProject(project_path);
        const effectiveAgent = resolveAgent(agent, config);
        const res = await store.setPlan(root, {
          title,
          summary,
          steps,
          status,
          archiveTodos: archive_todos,
          carryOverOpenTodos: carry_over_open_todos,
          agent: effectiveAgent,
        });
        const lines = [
          `Plan set: "${res.plan.title}" (${res.plan.steps.length} steps, status: ${res.plan.status}, author: ${res.plan.author})`,
        ];
        if (res.archivedPrevious && res.archivedSummary) {
          lines.push(`Archived previous work to history.md: "${res.archivedSummary}"`);
        }
        return textResult(lines.join('\n'));
      }),
  );

  server.registerTool(
    'update_plan_step',
    {
      description:
        'Mark a plan step (e.g. P1) as done/undone, edit its text, or update the overall plan status.',
      inputSchema: z.object({
        project_path: z.string().optional().describe('Absolute path to the target project root'),
        step_id: z.string().optional().describe('Step ID such as P1 or P2'),
        done: z.boolean().optional().describe('Mark the step completed (true) or pending (false)'),
        text: z.string().min(1).optional().describe('Optional updated step description'),
        plan_status: planStatusSchema.optional().describe('Optional updated overall plan status'),
        agent: z.string().optional().describe('Override agent name (defaults to AGENT_NAME env)'),
      }),
    },
    async ({ project_path, step_id, done, text, plan_status, agent }) =>
      withToolErrorHandling(async () => {
        const root = await resolveProject(project_path);
        const effectiveAgent = resolveAgent(agent, config);
        const plan = await store.updatePlanStep(root, {
          stepId: step_id,
          done,
          text,
          planStatus: plan_status,
          agent: effectiveAgent,
        });
        const doneCount = plan.steps.filter((s) => s.done).length;
        return textResult(
          `Updated plan "${plan.title}" (status: ${plan.status}, progress: ${doneCount}/${plan.steps.length} steps done).`,
        );
      }),
  );
}
