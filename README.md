# BMC Setup

**Current version:** `v0.2.0`  
**Stack:** TypeScript · Node.js `>=20` · `@modelcontextprotocol/server` v2 · Cross-platform (Windows & Linux/Fedora)

**BMC Setup** is a shared-memory toolkit for multi-agent workflows between **Antigravity** (planner/verifier) and **Zed / Pi** (local implementer), using plain, human-editable Markdown files in `<project>/.agent/`.

---

## What It Contains (`v0.2.0`)

- **`BMC - agent-bridge-mcp` (`src/`)** — Local `stdio` MCP server (`bmc-agent-bridge-mcp`) with role-aware instructions (`AGENT_ROLE=planner | implementer | both`) and **14 atomic tools**:
  - `check_bridge` (inspects `.agent/`, auto-creates missing files, and auto-archives any plan marked `completed` into `history.md`), `init_bridge`, `get_context`
  - `set_plan` (writes design/context to `plan.md` and seeds `todo.md`), `update_plan_status`, `complete_plan` (archives verified plan + todos to `history.md` and resets both files)
  - `add_todo`, `update_todo`, `remove_todo`
  - `add_note`, `resolve_note`, `get_notes`
  - `log_history`, `get_history`
- **Shared `.agent/` Markdown Workspace** — Human-readable LF (`\n`) files with cross-process lockfile (`.bridge.lock`) and atomic writes:
  - `plan.md` — Design & context only: `kind` (`feature` | `bugfix` | `refactor` | `chore`), `status`, `author`, `summary`, `root_cause` (required for `bugfix`), `proposal`, `pitfalls` (mistakes to avoid), and `tips`.
  - `todo.md` — Single executable task checklist (`T1`, `T2`, ...) populated by `set_plan` and updated via `update_todo`.
  - `history.md` — Reverse-chronological log of verifications, changes, decisions, `plan_completed` archives, and `plan_archived` rollovers.
  - `notes.md` — Two-tier inter-agent notes (`Pinned` persistent facts, `Active` handoff notices, and `Archived` resolved notices).
- **`BMC - init-agent-bridge` & `BMC - check-agent-bridge` (`skills/` + CLI `init` / `check`)** — Standalone `init` and `check` subcommands (`node dist/index.js check [project_path] [--gitignore] [--readonly]`) and cross-platform skills (`/bmc-init-agent-bridge`, `/bmc-check-agent-bridge`).
- **Planner Rule Plugin (`plugins/bmc-agent-bridge-rules/`)** — Antigravity plugin enforcing planner-only behavior (propose in `.agent/plan.md`, verify, and archive via `complete_plan` instead of editing source code directly) whenever `.agent/` exists.
- **Automated Test Suite (`tests/`)** — 4 Vitest suites covering Markdown codecs, `BridgeStore` rollover/completion & concurrency, CLI/skill execution, and in-memory + real `stdio` MCP end-to-end checks.

---

## Quick Start

```bash
npm install
npm run build
npm test
```

Initialize or verify/repair `.agent/` in any project (0 tokens):

```bash
node dist/index.js check /path/to/your/project --gitignore
# or audit without modifying anything:
node dist/index.js check /path/to/your/project --readonly
```

- **Global Skills**: copy `skills/bmc-init-agent-bridge/` and `skills/bmc-check-agent-bridge/` to `~/.gemini/config/skills/` (Antigravity) and `~/.agents/skills/` (Pi / Zed).
- **Antigravity Planner Rule Plugin**: copy `plugins/bmc-agent-bridge-rules/` to `~/.gemini/config/plugins/bmc-agent-bridge-rules/`.

---

## Client Configuration

### Antigravity (`~/.gemini/config/mcp_config.json`)

**Windows:**
```json
{
  "mcpServers": {
    "bmc-agent-bridge": {
      "command": "node",
      "args": ["C:/Users/<user>/mcp-servers/agent-bridge-mcp/dist/index.js"],
      "env": {
        "AGENT_NAME": "antigravity",
        "AGENT_ROLE": "planner"
      }
    }
  }
}
```

**Linux / Fedora:**
```json
{
  "mcpServers": {
    "bmc-agent-bridge": {
      "command": "node",
      "args": ["/home/<user>/mcp-servers/agent-bridge-mcp/dist/index.js"],
      "env": {
        "AGENT_NAME": "antigravity",
        "AGENT_ROLE": "planner"
      }
    }
  }
}
```

### Zed (`settings.json` -> `context_servers`)

**Windows (`%APPDATA%\Zed\settings.json`):**
```json
{
  "context_servers": {
    "bmc-agent-bridge": {
      "command": "node",
      "args": ["C:/Users/<user>/mcp-servers/agent-bridge-mcp/dist/index.js"],
      "env": {
        "AGENT_NAME": "zed",
        "AGENT_ROLE": "implementer"
      }
    }
  }
}
```

**Linux / Fedora (`~/.config/zed/settings.json`):**
```json
{
  "context_servers": {
    "bmc-agent-bridge": {
      "command": "node",
      "args": ["/home/<user>/mcp-servers/agent-bridge-mcp/dist/index.js"],
      "env": {
        "AGENT_NAME": "zed",
        "AGENT_ROLE": "implementer"
      }
    }
  }
}
```
