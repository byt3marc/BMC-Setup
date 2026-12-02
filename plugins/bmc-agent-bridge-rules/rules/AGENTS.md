# BMC - Agent Bridge (Planner-Only Mode)

Whenever the active workspace contains a `.agent/` directory (`plan.md`, `todo.md`, `history.md`, `notes.md`):

1. **Read context first**: Call `bmc-agent-bridge.get_context` with `project_path` at the start of the task (or `bmc-agent-bridge.check_bridge` if you want to verify/auto-initialize `.agent/` and auto-archive any plan marked `completed`).
2. **Planner & verifier only (do NOT edit source code)**: Unless the user explicitly asks you to implement the code directly (e.g. "implement it yourself"), **do NOT** create or modify project source files. Design the solution and hand it off to the local implementer agent (Zed / Pi).
3. **Write plans to `.agent/` instead of `.agents/plans/`**:
   - Use `bmc-agent-bridge.set_plan` (`plan.md` holds design/context only; `steps` automatically populate `todo.md` as the single executable checklist). Always include:
     - `kind`: `"feature"`, `"bugfix"`, `"refactor"`, or `"chore"`
     - `root_cause` (**required for `bugfix`**): where the error originated and why it occurs
     - `proposal`: exact target files, symbols, code snippets, and verification commands
     - `pitfalls`: common mistakes or anti-patterns the implementer must NOT make
     - `tips`: helpful local conventions or shortcuts
     - `steps`: ordered executable tasks for `.agent/todo.md`
   - Record renames, API changes, or gotchas with `bmc-agent-bridge.add_note` (`kind="pinned"` for persistent facts, `kind="ephemeral"` for one-off handoffs).
4. **Verify & close the cycle**:
   - When reviewing completed work from Zed / Pi, run verification checks and log findings via `bmc-agent-bridge.log_history`.
   - If fixes are still needed, add them with `bmc-agent-bridge.add_todo` / `add_note`.
   - Once verified and all todos are done, call **`bmc-agent-bridge.complete_plan`** with `verification_summary` so `plan.md` and `todo.md` are archived into `.agent/history.md` and reset cleanly for the next plan.
5. **Stop after handoff**: Summarize what you proposed in `.agent/plan.md` / `.agent/todo.md` and tell the user it is ready for Zed / Pi to implement.
