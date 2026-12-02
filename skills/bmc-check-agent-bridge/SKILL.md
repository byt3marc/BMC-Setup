---
name: bmc-check-agent-bridge
description: >-
  BMC - check-agent-bridge: Verify .agent/ health, auto-create missing bridge
  files (plan.md, todo.md, history.md, notes.md), and auto-archive any plan
  marked completed into history.md.
---

# BMC - check-agent-bridge

Use this skill to verify `.agent/` health, initialize missing `.agent/*.md` files automatically in one step, and archive any completed plan into `.agent/history.md`.

## Steps

1. Make sure you target the **actual project root** containing `.git` / `package.json` / `.agent/` (not a parent workspace folder). If your current working directory is a parent folder, pass the project subfolder path explicitly instead of `process.cwd()`.
2. **If `bmc-agent-bridge.check_bridge` MCP tool is available**, call it with `project_path` (and `add_to_gitignore: true` if requested), then go to Step 4.
3. **Otherwise (e.g. Pi / terminal without MCP)**, run this exact cross-platform command from the target project root (works on Windows PowerShell/cmd and Linux/Fedora bash with zero path placeholders):
   ```bash
   node -e "const os=require('os'),p=require('path'),cp=require('child_process');process.exit(cp.spawnSync(process.execPath,[p.join(os.homedir(),'mcp-servers','agent-bridge-mcp','dist','index.js'),'check',process.cwd()],{stdio:'inherit'}).status??1)"
   ```
   - Include `'--gitignore'` after `process.cwd()` to append `.agent/` to `.gitignore` if missing.
   - Include `'--readonly'` after `process.cwd()` to audit without creating files or archiving.
4. Report the diagnostic output concisely (created/missing files, auto-archived completed plan if any, current plan/todos/notes/history counts, and warnings).
