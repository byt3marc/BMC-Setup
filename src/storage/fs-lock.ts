import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

export interface FileLockOptions {
  timeoutMs?: number;
  staleMs?: number;
  retryMs?: number;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getErrnoCode(err: unknown): string | undefined {
  return err && typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code) : undefined;
}

/**
 * Normalizes CRLF/CR line endings to LF (`\n`).
 */
export function normalizeNewlines(text: string): string {
  return text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

/**
 * Ensures a directory exists recursively.
 */
export async function ensureDir(dirPath: string): Promise<void> {
  await fs.mkdir(dirPath, { recursive: true });
}

/**
 * Atomically writes UTF-8 LF text to `filePath` via temp-file + rename,
 * with brief retries for transient Windows `EPERM`/`EBUSY` file-watcher locks.
 */
export async function atomicWriteFile(filePath: string, content: string): Promise<void> {
  const dir = path.dirname(filePath);
  await ensureDir(dir);

  const normalized = normalizeNewlines(content);
  const finalContent = normalized.endsWith('\n') ? normalized : `${normalized}\n`;
  const tempPath = `${filePath}.tmp.${process.pid}.${crypto.randomBytes(4).toString('hex')}`;

  try {
    await fs.writeFile(tempPath, finalContent, 'utf8');

    const maxAttempts = 6;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        await fs.rename(tempPath, filePath);
        return;
      } catch (err) {
        const code = getErrnoCode(err);
        if ((code === 'EPERM' || code === 'EBUSY') && attempt < maxAttempts) {
          await sleep(25);
          continue;
        }
        throw err;
      }
    }
  } catch (err) {
    await fs.unlink(tempPath).catch(() => {});
    throw err;
  }
}

/**
 * Acquires an exclusive `.bridge.lock` file in `dirPath` with stale-lock recovery
 * and executes `fn` while holding the lock.
 */
export async function withFileLock<T>(
  dirPath: string,
  fn: () => Promise<T>,
  options: FileLockOptions = {},
): Promise<T> {
  const timeoutMs = options.timeoutMs ?? 5000;
  const staleMs = options.staleMs ?? 10000;
  const retryMs = options.retryMs ?? 25;

  await ensureDir(dirPath);
  const lockPath = path.join(dirPath, '.bridge.lock');
  const deadline = Date.now() + timeoutMs;

  while (true) {
    try {
      const handle = await fs.open(lockPath, 'wx');
      try {
        await handle.writeFile(`${process.pid}\n${Date.now()}\n`, 'utf8');
      } finally {
        await handle.close();
      }
      break;
    } catch (err) {
      if (getErrnoCode(err) !== 'EEXIST') {
        throw err;
      }

      // Check for stale lock left behind by a crashed process.
      try {
        const stat = await fs.stat(lockPath);
        if (Date.now() - stat.mtimeMs > staleMs) {
          await fs.unlink(lockPath).catch(() => {});
          continue;
        }
      } catch {
        // Lock was removed concurrently; retry immediately.
        continue;
      }

      if (Date.now() >= deadline) {
        throw new Error(`Timed out waiting for bridge lock: ${lockPath}`);
      }
      await sleep(retryMs);
    }
  }

  try {
    return await fn();
  } finally {
    await fs.unlink(lockPath).catch(() => {});
  }
}
