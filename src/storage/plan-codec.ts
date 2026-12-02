import { normalizeNewlines } from './fs-lock.js';
import { sanitizeSingleLine } from './text-utils.js';

export type PlanKind = 'feature' | 'bugfix' | 'refactor' | 'chore';
export type PlanStatus = 'draft' | 'in_progress' | 'ready_for_verification' | 'completed' | 'blocked';

export interface PlanData {
  title: string;
  kind: PlanKind;
  status: PlanStatus;
  author: string;
  updatedAt: string;
  summary: string;
  rootCause: string;
  proposal: string;
  pitfalls: string[];
  tips: string[];
}

export const EMPTY_PLAN_MD = '# Plan\n\n_No active plan._\n';

const VALID_KINDS = new Set<PlanKind>(['feature', 'bugfix', 'refactor', 'chore']);
const VALID_STATUSES = new Set<PlanStatus>([
  'draft',
  'in_progress',
  'ready_for_verification',
  'completed',
  'blocked',
]);

function normalizeKind(raw: string | undefined): PlanKind {
  const candidate = raw?.trim().toLowerCase() as PlanKind | undefined;
  return candidate && VALID_KINDS.has(candidate) ? candidate : 'feature';
}

function normalizeStatus(raw: string | undefined): PlanStatus {
  const candidate = raw?.trim().toLowerCase() as PlanStatus | undefined;
  return candidate && VALID_STATUSES.has(candidate) ? candidate : 'in_progress';
}

function extractSection(text: string, headingName: string): string {
  const target = headingName.toLowerCase();
  const lines = text.split('\n');
  let capturing = false;
  const collected: string[] = [];

  for (const line of lines) {
    const headingMatch = line.match(/^\s*##\s+(.+?)\s*$/);
    if (headingMatch) {
      if (capturing) {
        break;
      }
      if (headingMatch[1].toLowerCase() === target) {
        capturing = true;
      }
      continue;
    }

    if (capturing) {
      collected.push(line);
    }
  }

  return collected.join('\n').trim();
}

function parseBulletSection(sectionText: string): string[] {
  if (!sectionText) return [];
  const items: string[] = [];
  for (const line of sectionText.split('\n')) {
    const match = line.match(/^-\s+(.+)$/);
    if (match) {
      const cleaned = match[1].trim();
      if (cleaned) items.push(cleaned);
    }
  }
  return items;
}

/**
 * Parses `.agent/plan.md` (design & context only; todo.md holds executable tasks).
 */
export function parsePlan(raw: string): PlanData | null {
  const text = normalizeNewlines(raw);
  const titleMatch = text.match(/^\s*#\s+Plan:\s+(.+)$/m);
  if (!titleMatch) {
    return null;
  }

  const title = titleMatch[1].trim();
  const kindMatch = text.match(/^\s*-\s+\*\*Kind\*\*:\s*(.+)$/m);
  const statusMatch = text.match(/^\s*-\s+\*\*Status\*\*:\s*(.+)$/m);
  const authorMatch = text.match(/^\s*-\s+\*\*Author\*\*:\s*(.+)$/m);
  const updatedMatch = text.match(/^\s*-\s+\*\*Updated\*\*:\s*(.+)$/m);

  const summary = extractSection(text, 'Summary');
  const rootCause = extractSection(text, 'Root Cause');
  const proposal = extractSection(text, 'Proposal');
  const pitfallsRaw =
    extractSection(text, 'Pitfalls (Do Not)') || extractSection(text, 'Pitfalls');
  const tipsRaw = extractSection(text, 'Tips');

  return {
    title,
    kind: normalizeKind(kindMatch?.[1]),
    status: normalizeStatus(statusMatch?.[1]),
    author: authorMatch?.[1]?.trim() || 'unknown',
    updatedAt: updatedMatch?.[1]?.trim() || new Date().toISOString(),
    summary,
    rootCause,
    proposal,
    pitfalls: parseBulletSection(pitfallsRaw),
    tips: parseBulletSection(tipsRaw),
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
    `- **Kind**: ${plan.kind}`,
    `- **Status**: ${plan.status}`,
    `- **Author**: ${sanitizeSingleLine(plan.author)}`,
    `- **Updated**: ${plan.updatedAt}`,
    '',
  ];

  if (plan.summary.trim()) {
    lines.push('## Summary', plan.summary.trim(), '');
  }

  if (plan.rootCause.trim()) {
    lines.push('## Root Cause', plan.rootCause.trim(), '');
  }

  if (plan.proposal.trim()) {
    lines.push('## Proposal', plan.proposal.trim(), '');
  }

  if (plan.pitfalls.length > 0) {
    lines.push('## Pitfalls (Do Not)');
    for (const item of plan.pitfalls) {
      lines.push(`- ${sanitizeSingleLine(item)}`);
    }
    lines.push('');
  }

  if (plan.tips.length > 0) {
    lines.push('## Tips');
    for (const item of plan.tips) {
      lines.push(`- ${sanitizeSingleLine(item)}`);
    }
    lines.push('');
  }

  return `${lines.join('\n').replace(/\n+$/, '')}\n`;
}
