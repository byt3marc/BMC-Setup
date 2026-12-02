import fs from 'node:fs/promises';
import path from 'node:path';
import { loadConfig, type BridgeConfig } from './config.js';
import { BridgeStore } from './storage/store.js';

const HELP_TEXT = `Usage: agent-bridge-mcp init [project_path] [options]

Initialize <project_path>/.agent/ with clean plan.md, todo.md, history.md, and notes.md files.

Options:
  --force         Overwrite existing bridge Markdown files
  --gitignore     Append the bridge directory to .gitignore if not already listed
  --dir <name>    Override bridge directory name (default: BRIDGE_DIR env or .agent)
  -h, --help      Show this help message
`;

/**
 * Standalone CLI handler for `agent-bridge-mcp init`.
 */
export async function runInitCli(
  args: string[],
  config: BridgeConfig = loadConfig(),
): Promise<number> {
  let targetArg: string | undefined;
  let force = false;
  let addToGitignore = false;
  let bridgeDir = config.bridgeDir;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '-h' || arg === '--help') {
      process.stdout.write(HELP_TEXT);
      return 0;
    }
    if (arg === '--force') {
      force = true;
      continue;
    }
    if (arg === '--gitignore') {
      addToGitignore = true;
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
    const res = await store.initBridge(targetRoot, { force, addToGitignore });
    process.stdout.write(`Initialized agent bridge at: ${res.bridgeDir}\n`);
    process.stdout.write(`  Created: ${res.created.length ? res.created.join(', ') : 'none'}\n`);
    process.stdout.write(`  Skipped: ${res.skipped.length ? res.skipped.join(', ') : 'none'}\n`);
    if (addToGitignore) {
      process.stdout.write(`  .gitignore updated: ${res.gitignoreUpdated ? 'yes' : 'already present'}\n`);
    }
    return 0;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    process.stderr.write(`Error: ${message}\n`);
    return 1;
  }
}
