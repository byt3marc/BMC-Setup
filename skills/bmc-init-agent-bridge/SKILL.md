---
name: bmc-init-agent-bridge
description: >-
  BMC - init-agent-bridge: Initialize a clean .agent/ workspace (plan.md, todo.md,
  history.md, notes.md) for sharing plans, todos, history, and handoff notes
  between Antigravity and Zed before starting work on a project.
---

# BMC - init-agent-bridge

Use this skill to create the `.agent/` (singular, NOT `.agents/`) folder containing `plan.md`, `todo.md`, `history.md`, and `notes.md`.

## Steps

1. **If `bmc-agent-bridge.init_bridge` MCP tool is available**, call it with `project_path` (and `add_to_gitignore: true` if requested), then go to Step 3.
2. **Otherwise (e.g. Pi / terminal without MCP)**, run this exact cross-platform command from the target project root (works on Windows PowerShell/cmd and Linux/Fedora bash with zero path placeholders):
   ```bash
   node -e "const os=require('os'),p=require('path'),cp=require('child_process');process.exit(cp.spawnSync(process.execPath,[p.join(os.homedir(),'mcp-servers','agent-bridge-mcp','dist','index.js'),'init',process.cwd()],{stdio:'inherit'}).status??1)"
   ```
   - To also add `.agent/` to `.gitignore`, include `'--gitignore'` after `process.cwd()`.
   - To reset existing files, include `'--force'` **only** if the user explicitly asked to overwrite them.
3. **Verify**: confirm that all 4 files exist before replying: `.agent/plan.md`, `.agent/todo.md`, `.agent/history.md`, and `.agent/notes.md`. Never just edit `.gitignore` without creating `.agent/*.md`.
4. Report created/skipped files concisely.
