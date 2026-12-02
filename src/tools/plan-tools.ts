import * as z from 'zod/v4';
import { resolveAgent } from '../config.js';
import { textResult, withToolErrorHandling, type ToolDeps } from './types.js';

const planKindSchema = z.enum(['feature', 'bugfix', 'refactor', 'chore']);
const planStatusSchema = z.enum([
  'draft',
  'in_progress',
  'ready_for_verification',
  'completed',
  'blocked',
]);

export function registerPlanTools({ server, store, config, resolveProject }: ToolDeps): void {
  server.registerTool(
    'set_plan',
    {
      description:
        'Create or replace .agent/plan.md (design, root cause, proposal, pitfalls, tips) and populate .agent/todo.md as the single executable checklist. Automatically archives any previous unarchived plan/todos into .agent/history.md.',
      inputSchema: z.object({
        project_path: z.string().optional().describe('Absolute path to the target project root'),
        title: z.string().min(1).describe('Title of the new plan'),
        kind: planKindSchema.describe('Work classification: feature, bugfix, refactor, or chore'),
        summary: z.string().optional().describe('Short summary or goal of the plan'),
        root_cause: z
          .string()
          .optional()
          .describe('Required when kind="bugfix": where the bug originated and why it occurs'),
        proposal: z
          .string()
          .optional()
          .describe(
            'Detailed technical proposal in Markdown (target files, symbols, code snippets, verification commands)',
          ),
        pitfalls: z
          .array(z.string().min(1))
          .optional()
          .describe('Mistakes or anti-patterns the implementer must NOT make'),
        tips: z
          .array(z.string().min(1))
          .optional()
          .describe('Helpful hints, shortcuts, or local conventions for the implementer'),
        steps: z
          .array(z.string().min(1))
          .min(1)
          .describe('Ordered executable tasks written directly into .agent/todo.md'),
        status: planStatusSchema.optional().describe('Initial plan status (default in_progress)'),
        archive_todos: z
          .boolean()
          .optional()
          .describe('Archive existing todo.md items into history.md before seeding new steps (default true)'),
        carry_over_open_todos: z
          .boolean()
          .optional()
          .describe('Keep uncompleted todo items in todo.md alongside the new steps (default false)'),
        agent: z.string().optional().describe('Override agent name (defaults to AGENT_NAME env)'),
      }),
    },
    async ({
      project_path,
      title,
      kind,
      summary,
      root_cause,
      proposal,
      pitfalls,
      tips,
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
          kind,
          summary,
          rootCause: root_cause,
          proposal,
          pitfalls,
          tips,
          steps,
          status,
          archiveTodos: archive_todos,
          carryOverOpenTodos: carry_over_open_todos,
          agent: effectiveAgent,
        });
        const lines = [
          `Plan set: "${res.plan.title}" (kind: ${res.plan.kind}, status: ${res.plan.status}, author: ${res.plan.author})`,
          `Seeded ${res.todosCreated.length} task(s) into todo.md: ${res.todosCreated.map((t) => t.id).join(', ')}`,
        ];
        if (res.archivedPrevious && res.archivedSummary) {
          lines.push(`Archived previous work to history.md: "${res.archivedSummary}"`);
        }
        if (config.agentRole === 'planner') {
          lines.push(
            'Role reminder (planner): Design saved to .agent/plan.md and tasks seeded in .agent/todo.md. Do NOT edit project source files unless the user explicitly asks you to implement; hand off implementation to Zed/Pi.',
          );
        }
        return textResult(lines.join('\n'));
      }),
  );

  server.registerTool(
    'update_plan_status',
    {
      description:
        'Update the overall status of the active plan in .agent/plan.md (draft, in_progress, ready_for_verification, completed, blocked).',
      inputSchema: z.object({
        project_path: z.string().optional().describe('Absolute path to the target project root'),
        status: planStatusSchema.describe('New plan status'),
        agent: z.string().optional().describe('Override agent name (defaults to AGENT_NAME env)'),
      }),
    },
    async ({ project_path, status, agent }) =>
      withToolErrorHandling(async () => {
        const root = await resolveProject(project_path);
        const effectiveAgent = resolveAgent(agent, config);
        const plan = await store.updatePlanStatus(root, { status, agent: effectiveAgent });
        return textResult(`Updated plan "${plan.title}" status to "${plan.status}".`);
      }),
  );

  server.registerTool(
    'complete_plan',
    {
      description:
        'Archive the verified active plan and all todos into .agent/history.md and reset .agent/plan.md and .agent/todo.md to clean empty templates for the next plan. Fails if any todos remain open unless force=true.',
      inputSchema: z.object({
        project_path: z.string().optional().describe('Absolute path to the target project root'),
        verification_summary: z
          .string()
          .min(1)
          .describe('Summary of verification checks, tests run, and final outcome'),
        force: z
          .boolean()
          .optional()
          .describe('Allow completing and archiving even if open todos remain (default false)'),
        agent: z.string().optional().describe('Override agent name (defaults to AGENT_NAME env)'),
      }),
    },
    async ({ project_path, verification_summary, force, agent }) =>
      withToolErrorHandling(async () => {
        const root = await resolveProject(project_path);
        const effectiveAgent = resolveAgent(agent, config);
        const res = await store.completePlan(root, {
          verificationSummary: verification_summary,
          force,
          agent: effectiveAgent,
        });
        return textResult(
          `Completed and archived "${res.archivedTitle}" (${res.doneTodos}/${res.totalTodos} todos done) to history.md. Reset plan.md and todo.md for the next plan.`,
        );
      }),
  );
}
