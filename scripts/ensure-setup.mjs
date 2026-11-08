// Runs before `npm run dev` (and as `npm run setup`). Safe to run any number of times:
//  1. creates server/.env from .env.example if it doesn't exist
//  2. regenerates the Prisma client and applies any pending database migrations
//  3. makes sure an invite code exists, and prints the usable ones
import { execSync } from 'node:child_process';
import { copyFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const serverDir = path.join(root, 'server');
const envFile = path.join(serverDir, '.env');

if (!existsSync(envFile)) {
  copyFileSync(path.join(root, '.env.example'), envFile);
  console.log('Created server/.env from .env.example');
}

function run(label, command, { quiet = true } = {}) {
  try {
    execSync(command, { cwd: serverDir, stdio: quiet ? 'pipe' : 'inherit' });
  } catch (err) {
    console.error(`\n${label} failed:\n`);
    if (err.stdout) process.stderr.write(err.stdout);
    if (err.stderr) process.stderr.write(err.stderr);
    process.exit(1);
  }
}

run('Generating the database client', 'npx prisma generate');
run('Applying database migrations', 'npx prisma migrate deploy');
console.log('Database ready.');
run('Checking invite codes', 'npx tsx scripts/create-invite.ts --ensure', { quiet: false });
console.log('');
