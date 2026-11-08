// Builds a fresh test database from the real migrations once per `npm test` run.
import { execSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import path from 'node:path';

export default function setup() {
  const serverDir = path.resolve(import.meta.dirname, '..');
  for (const suffix of ['', '-journal', '-wal', '-shm']) {
    rmSync(path.join(serverDir, 'test', `test.db${suffix}`), { force: true });
  }
  execSync('npx prisma migrate deploy', {
    cwd: serverDir,
    env: { ...process.env, DATABASE_URL: 'file:./test/test.db' },
    stdio: 'pipe',
  });
}
