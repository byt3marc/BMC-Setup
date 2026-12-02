import { normalizeNewlines } from './fs-lock.js';
import { nextPrefixedId, sanitizeSingleLine } from './text-utils.js';

export type PlanStatus = 'draft' | 'in_progress' | 'completed' | 'blocked';

export interface PlanStep {
  id: string;
  text: string;
  done: boolean;
  updatedBy?: string;
}

export interface PlanData {
  title: string;
  status: PlanStatus;
  author: string;
  updatedAt: string;
  summary: string;
  steps: PlanStep[];
}

export const EMPTY_PLAN_MD = '# Plan\n\n_No active plan._\n';

const VALID_STATUSES = new Set<PlanStatus>(['draft', 'in_progress', 'completed', 'blocked']);

function normalizeStatus(raw: string | undefined): PlanStatus {
  const candidate = raw?.trim().toLowerCase() as PlanStatus | undefined;
  return candidate && VALID_STATUSES.has(candidate) ? candidate : 'in_progress';
}

/**
 * Parses `.agent/plan.md` into structured data, returning `null` if no active plan exists.
 */
export function parsePlan(raw: string): PlanData | null {
  const text = normalizeNewlines(raw);
  const titleMatch = text.match(/^#\s+Plan:\s+(.+)$/m);
  if (!titleMatch) {
    return null;
  }

  const title = titleMatch[1].trim();
  const statusMatch = text.match(/^-\s+\*\*Status\*\*:\s*(.+)$/m);
  const authorMatch = text.match(/^-\s+\*\*Author\*\*:\s*(.+)$/m);
  const updatedMatch = text.match(/^-\s+\*\*Updated\*\*:\s*(.+)$/m);

  const summaryMatch = text.match(/^##\s+Summary\s*\n([\s\S]*?)(?=^##\s+|\Z)/m);
  const summary = summaryMatch ? summaryMatch[1].trim() : '';

  const stepsSectionMatch = text.match(/^##\s+Steps\s*\n([\s\S]*)$/m);
  const stepsBlock = stepsSectionMatch ? stepsSectionMatch[1] : text;

  const steps: PlanStep[] = [];
  const usedIds = new Set<string>();
  const pendingUnidentified: Array<{ done: boolean; text: string; updatedBy?: string }> = [];

  for (const line of stepsBlock.split('\n')) {
    const stepMatch = line.match(/^-\s+\[([ xX])\]\s+(.+)$/);
    if (!stepMatch) continue;

    const done = stepMatch[1].toLowerCase() === 'x';
    let body = stepMatch[2].trim();
    let updatedBy: string | undefined;

    const byMatch = body.match(/\s*\*\(by\s+([^)]+)\)\*\s*$/);
    if (byMatch) {
      updatedBy = byMatch[1].trim();
      body = body.slice(0, byMatch.index).trim();
    }

    const idMatch = body.match(/^`(P\d+)`\s+(.+)$/i);
    if (idMatch) {
      const id = idMatch[1].toUpperCase();
      usedIds.add(id);
      steps.push({ id, text: idMatch[2].trim(), done, updatedBy });
    } else {
      pendingUnidentified.push({ done, text: body, updatedBy });
    }
  }

  for (const item of pendingUnidentified) {
    const id = nextPrefixedId('P', usedIds);
    usedIds.add(id);
    steps.push({ id, text: item.text, done: item.done, updatedBy: item.updatedBy });
  }

  return {
    title,
    status: normalizeStatus(statusMatch?.[1]),
    author: authorMatch?.[1]?.trim() || 'unknown',
    updatedAt: updatedMatch?.[1]?.trim() || new Date().toISOString(),
    summary,
    steps,
  };
}

/**
 * Formats a `PlanData` object (or `null`) as deterministic LF Markdown.
 */
export function formatPlan(plan: PlanData | null): string {
  if (!plan) {
    return EMPTY_PLAN_MD;
  }

  const lines: string[] = [
    `# Plan: ${sanitizeSingleLine(plan.title)}`,
    '',
    `- **Status**: ${plan.status}`,
    `- **Author**: ${sanitizeSingleLine(plan.author)}`,
    `- **Updated**: ${plan.updatedAt}`,
    '',
  ];

  if (plan.summary.trim()) {
    lines.push('## Summary', plan.summary.trim(), '');
  }

  lines.push('## Steps');
  if (plan.steps.length === 0) {
    lines.push('_No steps defined._');
  } else {
    for (const step of plan.steps) {
      const mark = step.done ? 'x' : ' ';
      const bySuffix = step.updatedBy ? ` *(by ${sanitizeSingleLine(step.updatedBy)})*` : '';
      lines.push(`- [${mark}] \`${step.id}\` ${sanitizeSingleLine(step.text)}${bySuffix}`);
    }
  }

  return `${lines.join('\n')}\n`;
}
