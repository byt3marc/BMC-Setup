# BMC Setup

**Current version:** `v0.1.0`  
**Stack:** TypeScript · Node.js `>=20` · `@modelcontextprotocol/server` v2 · Cross-platform (Windows & Linux/Fedora)

**BMC Setup** is a shared-memory toolkit for multi-agent workflows between **Antigravity** and **Zed** (or any local LLM MCP client), using plain, human-editable Markdown files in `<project>/.agent/`.

---

## What It Contains So Far (`v0.1.0`)

- **`BMC - agent-bridge-mcp` (`src/`)** — Local `stdio` MCP server (`bmc-agent-bridge-mcp`) exposing **12 atomic tools**:
  - `init_bridge`, `get_context`
  - `set_plan`, `update_plan_step`
  - `add_todo`, `update_todo`, `remove_todo`
  - `add_note`, `resolve_note`, `get_notes`
  - `log_history`, `get_history`
- **Shared `.agent/` Markdown Workspace** — Human-readable LF (`\n`) files with cross-process lockfile (`.bridge.lock`) and atomic writes:
  - `plan.md` — Active plan with status, author, summary, and numbered steps (`P1`, `P2`, ...).
  - `todo.md` — Shared task checklist (`T1`, `T2`, ...) with author/completion attribution.
  - `history.md` — Reverse-chronological log of verifications, changes, decisions, and **automatic rollover** of previous plans and todos when a new plan is created.
  - `notes.md` — Two-tier inter-agent notes (`Pinned` persistent facts, `Active` handoff notices, and `Archived` resolved notices).
- **`BMC - init-agent-bridge` (`skills/bmc-init-agent-bridge/` + CLI `init`)** — Standalone `init` subcommand (`node dist/index.js init [project_path] [--gitignore] [--force]`) and cross-platform Antigravity skill (`/bmc-init-agent-bridge`).
- **Automated Test Suite (`tests/`)** — 4 Vitest suites (15 tests) covering Markdown codecs, `BridgeStore` rollover & concurrency, CLI/skill execution, and in-memory + real `stdio` MCP end-to-end checks.

---

## Quick Start

```bash
npm install
npm run build
npm test
```

Initialize `.agent/` in any project:

```bash
node dist/index.js init /path/to/your/project --gitignore
```

To install the global skill in Antigravity, copy `skills/bmc-init-agent-bridge/` to `~/.gemini/config/skills/bmc-init-agent-bridge/`.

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
        "AGENT_NAME": "antigravity"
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
        "AGENT_NAME": "antigravity"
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
      "command": {
        "path": "node",
        "args": ["C:/Users/<user>/mcp-servers/agent-bridge-mcp/dist/index.js"],
        "env": {
          "AGENT_NAME": "zed"
        }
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
      "command": {
        "path": "node",
        "args": ["/home/<user>/mcp-servers/agent-bridge-mcp/dist/index.js"],
        "env": {
          "AGENT_NAME": "zed"
        }
      }
    }
  }
}
```

---

## Recommended Agent Rule

```markdown
## Shared Agent Bridge (.agent/)
- Call `bmc-agent-bridge.get_context` at the start of a task.
- Use `set_plan` when starting a new plan (previous plans/todos are archived automatically).
- Update progress with `update_plan_step` / `update_todo` and record verifications with `log_history`.
- Leave `pinned` notes via `add_note` for important renames or architecture changes.
- Resolve read `ephemeral` notes with `resolve_note`.
```
