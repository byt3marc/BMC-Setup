import { describe, expect, it } from 'vitest';
import { EMPTY_HISTORY_MD, formatHistory, parseHistory } from '../src/storage/history-codec.js';
import { EMPTY_NOTES_MD, formatNotes, parseNotes } from '../src/storage/notes-codec.js';
import { EMPTY_PLAN_MD, formatPlan, parsePlan } from '../src/storage/plan-codec.js';
import { EMPTY_TODO_MD, formatTodo, parseTodo } from '../src/storage/todo-codec.js';

describe('Markdown codecs', () => {
  it('parses empty templates cleanly', () => {
    expect(parsePlan(EMPTY_PLAN_MD)).toBeNull();
    expect(parseTodo(EMPTY_TODO_MD).items).toEqual([]);
    expect(parseNotes(EMPTY_NOTES_MD)).toEqual({ pinned: [], active: [], archived: [] });
    expect(parseHistory(EMPTY_HISTORY_MD)).toEqual([]);
  });

  it('round-trips plan.md and assigns IDs to manually added steps', () => {
    const manualPlan = [
      '# Plan: Auth Refactor\r',
      '\r',
      '- **Status**: in_progress\r',
      '- **Author**: antigravity\r',
      '- **Updated**: 2026-12-01T10:00:00.000Z\r',
      '\r',
      '## Summary\r',
      'Split JWT verification into middleware.\r',
      '\r',
      '## Steps\r',
      '- [x] `P1` Add verifyToken helper *(by antigravity)*\r',
      '- [ ] Hand-edited step without ID\r',
    ].join('\n');

    const parsed = parsePlan(manualPlan);
    expect(parsed).not.toBeNull();
    expect(parsed?.title).toBe('Auth Refactor');
    expect(parsed?.steps).toHaveLength(2);
    expect(parsed?.steps[0]).toEqual({
      id: 'P1',
      text: 'Add verifyToken helper',
      done: true,
      updatedBy: 'antigravity',
    });
    expect(parsed?.steps[1].id).toBe('P2');
    expect(parsed?.steps[1].text).toBe('Hand-edited step without ID');

    const formatted = formatPlan(parsed);
    expect(formatted).not.toContain('\r');
    expect(parsePlan(formatted)?.steps).toEqual(parsed?.steps);
  });

  it('round-trips todo.md with CRLF tolerance and manual items', () => {
    const manualTodo = [
      '# Todo\r\n',
      '- **Updated**: 2026-12-01T10:00:00.000Z\r\n',
      '- [x] `T2` Existing task *(added by antigravity, done by zed)*\r\n',
      '- [ ] Manual task added by human\r\n',
    ].join('');

    const parsed = parseTodo(manualTodo);
    expect(parsed.items).toHaveLength(2);
    expect(parsed.items[0]).toEqual({
      id: 'T2',
      text: 'Existing task',
      done: true,
      addedBy: 'antigravity',
      doneBy: 'zed',
    });
    expect(parsed.items[1].id).toBe('T3');

    const formatted = formatTodo(parsed);
    expect(formatted).not.toContain('\r');
    expect(parseTodo(formatted).items).toEqual(parsed.items);
  });

  it('round-trips notes.md across pinned, active, and archived tiers', () => {
    const formatted = formatNotes({
      pinned: [
        {
          id: 'N1',
          kind: 'pinned',
          createdAt: '2026-12-01 10:00',
          author: 'antigravity',
          content: 'Renamed UserSvc -> AccountService',
        },
      ],
      active: [
        {
          id: 'N2',
          kind: 'active',
          createdAt: '2026-12-01 10:05',
          author: 'zed',
          content: 'Updated parseToken() return type',
        },
      ],
      archived: [
        {
          id: 'N0',
          kind: 'archived',
          createdAt: '2026-12-01 09:00',
          author: 'antigravity',
          content: 'Old temporary notice',
          resolvedBy: 'zed',
          resolvedAt: '2026-12-01 09:30',
        },
      ],
    });

    const parsed = parseNotes(formatted);
    expect(parsed.pinned).toHaveLength(1);
    expect(parsed.active).toHaveLength(1);
    expect(parsed.archived).toHaveLength(1);
    expect(parsed.archived[0]).toMatchObject({
      id: 'N0',
      content: 'Old temporary notice',
      resolvedBy: 'zed',
      resolvedAt: '2026-12-01 09:30',
    });
  });

  it('round-trips history.md entries with multi-line bodies', () => {
    const formatted = formatHistory([
      {
        timestamp: '2026-12-01 12:00',
        category: 'verification',
        title: 'API tests',
        agent: 'antigravity',
        body: 'Line 1\nLine 2',
      },
      {
        timestamp: '2026-12-01 11:00',
        category: 'change',
        title: 'Initial setup',
        agent: 'zed',
        body: 'Created routes.',
      },
    ]);

    const parsed = parseHistory(formatted);
    expect(parsed).toHaveLength(2);
    expect(parsed[0].body).toBe('Line 1\nLine 2');
    expect(parsed[1].agent).toBe('zed');
  });
});
