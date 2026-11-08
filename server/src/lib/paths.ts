import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** The server/ folder, whether running from src/ (tsx) or dist/ (bundled). */
export const SERVER_ROOT = findServerRoot();

function findServerRoot(): string {
  let dir = path.dirname(fileURLToPath(import.meta.url));
  for (;;) {
    if (existsSync(path.join(dir, 'prisma', 'schema.prisma'))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return process.cwd();
    dir = parent;
  }
}

const DEFAULT_URL = 'file:./prisma/dev.db';

/**
 * Resolves a relative SQLite `file:` URL against server/ so the Prisma CLI and the
 * runtime adapter always point at the same file, regardless of the current directory.
 */
export function resolveDatabaseUrl(url = DEFAULT_URL): string {
  if (!url.startsWith('file:')) return url;
  const filePath = url.slice('file:'.length);
  if (path.isAbsolute(filePath)) return url;
  return 'file:' + path.resolve(SERVER_ROOT, filePath).replaceAll('\\', '/');
}
