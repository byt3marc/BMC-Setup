---
name: bmc-init-agent-bridge
description: >-
  BMC - init-agent-bridge: Initialize a clean .agent/ workspace (plan.md, todo.md,
  history.md, notes.md) for sharing plans, todos, history, and handoff notes
  between Antigravity and Zed before starting work on a project.
---

# BMC - init-agent-bridge

Use this skill when the user wants to prepare a project for multi-agent collaboration (Antigravity + Zed) by creating a clean `.agent/` directory with `plan.md`, `todo.md`, `history.md`, and `notes.md`.

## Steps

1. Determine the target project root directory (use the active workspace root unless the user specified another path).
2. Run the cross-platform initializer script:
   ```bash
   node ./scripts/run-init.mjs "<project_path>"
   ```
   - Pass `--gitignore` if the user wants `.agent/` added to `.gitignore`.
   - Pass `--force` **only** if the user explicitly asks to reset/overwrite existing `.agent/*.md` files.
3. Verify that `.agent/plan.md`, `.agent/todo.md`, `.agent/history.md`, and `.agent/notes.md` exist inside `<project_path>`.
4. Report which files were created or skipped, and if `.agent/` is not yet in `.gitignore`, ask the user whether they want it ignored.
