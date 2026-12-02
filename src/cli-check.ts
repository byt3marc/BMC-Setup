import fs from 'node:fs/promises';
import path from 'node:path';
import { loadConfig, type BridgeConfig } from './config.js';
import { BridgeStore } from './storage/store.js';

const HELP_TEXT = `Usage: agent-bridge-mcp check [project_path] [options]

Inspect .agent/ health, auto-create missing .agent/*.md files, and archive any completed plan to history.md.

Options:
  --gitignore     Append the bridge directory to .gitignore if not already listed
  --readonly      Audit only without creating missing files or archiving completed plans
  --no-archive    Create missing files if needed, but do not auto-archive completed plans
  --dir <name>    Override bridge directory name (default: BRIDGE_DIR env or .agent)
  -h, --help      Show this help message
`;

/**
 * Standalone CLI handler for `agent-bridge-mcp check`.
 */
export async function runCheckCli(
  args: string[],
  config: BridgeConfig = loadConfig(),
): Promise<number> {
  let targetArg: string | undefined;
  let autoCreate = true;
  let autoArchiveCompleted = true;
  let addToGitignore = false;
  let bridgeDir = config.bridgeDir;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '-h' || arg === '--help') {
      process.stdout.write(HELP_TEXT);
      return 0;
    }
    if (arg === '--gitignore') {
      addToGitignore = true;
      continue;
    }
    if (arg === '--readonly') {
      autoCreate = false;
      autoArchiveCompleted = false;
      continue;
    }
    if (arg === '--no-archive') {
      autoArchiveCompleted = false;
      continue;
    }
    if (arg === '--dir') {
      const next = args[i + 1];
      if (!next || next.startsWith('-')) {
        process.stderr.write('Error: --dir requires a directory name argument.\n');
        return 1;
      }
      bridgeDir = next;
      i++;
      continue;
    }
    if (arg.startsWith('-')) {
      process.stderr.write(`Error: Unknown option "${arg}". Use --help for usage.\n`);
      return 1;
    }
    if (targetArg !== undefined) {
      process.stderr.write(`Error: Unexpected extra argument "${arg}".\n`);
      return 1;
    }
    targetArg = arg;
  }

  if (!autoCreate) {
    addToGitignore = false;
  }

  const targetRoot = path.resolve(targetArg ?? process.cwd());
  try {
    const stat = await fs.stat(targetRoot);
    if (!stat.isDirectory()) {
      process.stderr.write(`Error: Target path is not a directory: ${targetRoot}\n`);
      return 1;
    }
  } catch {
    process.stderr.write(`Error: Target directory does not exist: ${targetRoot}\n`);
    return 1;
  }

  try {
    const store = new BridgeStore(bridgeDir);
    const res = await store.checkBridge(targetRoot, {
      autoCreate,
      autoArchiveCompleted,
      addToGitignore,
      agent: 'cli-check',
    });
    process.stdout.write(`${res.reportText}\n`);
    return 0;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    process.stderr.write(`Error: ${message}\n`);
    return 1;
  }
}
