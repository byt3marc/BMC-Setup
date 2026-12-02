import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { BridgeConfig } from './config.js';

export interface ClientRoot {
  uri: string;
}

export interface ResolveProjectOptions {
  explicitPath?: string;
  config: BridgeConfig;
  getClientRoots?: () => Promise<ClientRoot[]>;
  cwd?: string;
}

async function assertExistingDirectory(targetPath: string): Promise<string> {
  const resolved = path.resolve(targetPath);
  let stats: Awaited<ReturnType<typeof fs.stat>>;
  try {
    stats = await fs.stat(resolved);
  } catch {
    throw new Error(`Project path does not exist or is not a directory: ${resolved}`);
  }
  if (!stats.isDirectory()) {
    throw new Error(`Project path does not exist or is not a directory: ${resolved}`);
  }
  return resolved;
}

async function pathExists(targetPath: string): Promise<boolean> {
  try {
    await fs.access(targetPath);
    return true;
  } catch {
    return false;
  }
}

/**
 * Resolves the target project root directory in priority order:
 * 1. Explicit `project_path` parameter
 * 2. `PROJECT_PATH` environment variable
 * 3. MCP client `roots/list` (`file://` URI)
 * 4. `process.cwd()` only when `.agent` or `.git` already exists
 */
export async function resolveProjectPath(options: ResolveProjectOptions): Promise<string> {
  const explicit = options.explicitPath?.trim();
  if (explicit) {
    return assertExistingDirectory(explicit);
  }

  if (options.config.defaultProjectPath) {
    return assertExistingDirectory(options.config.defaultProjectPath);
  }

  if (options.getClientRoots) {
    try {
      const roots = await options.getClientRoots();
      for (const root of roots) {
        if (root.uri.startsWith('file://')) {
          const fsPath = fileURLToPath(root.uri);
          return assertExistingDirectory(fsPath);
        }
      }
    } catch {
      // Client does not support roots/list or failed to return roots; continue to fallback.
    }
  }

  const cwd = path.resolve(options.cwd ?? process.cwd());
  const hasBridgeDir = await pathExists(path.join(cwd, options.config.bridgeDir));
  const hasGitDir = await pathExists(path.join(cwd, '.git'));

  if (hasBridgeDir || hasGitDir) {
    return assertExistingDirectory(cwd);
  }

  throw new Error(
    'Could not determine project_path automatically. Pass project_path explicitly or set the PROJECT_PATH environment variable.',
  );
}
