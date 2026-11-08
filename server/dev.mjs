// Dev runner: starts the API and restarts it when files in src/ or data/ really change.
// (Node's built-in --watch reports phantom changes on Windows when files are merely read,
// which caused random restarts, so changes are confirmed by comparing modification times.)
import { spawn } from 'node:child_process';
import { statSync, watch } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const startedAt = Date.now();
const mtimes = new Map();
let child = null;
let restarting = false;
let timer = null;

function start() {
  child = spawn(process.execPath, ['--import', 'tsx', 'src/index.ts'], { cwd: root, stdio: 'inherit', env: process.env });
  child.on('exit', (code) => {
    if (!restarting && code !== null) console.log(`[dev] server stopped (exit ${code}); waiting for a file change...`);
  });
}

function restart(file) {
  clearTimeout(timer);
  timer = setTimeout(() => {
    console.log(`[dev] ${file} changed, restarting`);
    restarting = true;
    const relaunch = () => {
      restarting = false;
      start();
    };
    if (child && child.exitCode === null) {
      child.once('exit', relaunch);
      child.kill();
    } else {
      relaunch();
    }
  }, 150);
}

for (const dir of ['src', 'data']) {
  watch(path.join(root, dir), { recursive: true }, (_event, name) => {
    if (!name || name.includes('generated')) return;
    const full = path.join(root, dir, name);
    let mtime;
    try {
      mtime = statSync(full).mtimeMs;
    } catch {
      mtime = -1; // deleted
    }
    const previous = mtimes.get(full);
    mtimes.set(full, mtime);
    if (previous === mtime) return;
    // First time we hear about a file that hasn't changed since we started: a phantom event.
    if (previous === undefined && mtime !== -1 && mtime < startedAt) return;
    restart(path.join(dir, name));
  });
}

const stop = () => {
  child?.kill();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
start();
