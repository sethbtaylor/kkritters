// Bundles the server (plus the TypeScript-only @kk/shared package) into dist/index.js,
// and the admin scripts into dist/create-invite.js, dist/grant-coins.js, dist/set-season.js and dist/reset-password.js (used in Docker).
// Real npm dependencies stay external and are loaded from node_modules at runtime.
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
const external = Object.keys(pkg.dependencies).filter((name) => !name.startsWith('@kk/'));

await build({
  entryPoints: {
    index: 'src/index.ts',
    'create-invite': 'scripts/create-invite.ts',
    'grant-coins': 'scripts/grant-coins.ts',
    'set-season': 'scripts/set-season.ts',
    'reset-password': 'scripts/reset-password.ts',
  },
  outdir: 'dist',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  sourcemap: true,
  external,
  // The bundle is always the production build: serves the client, no dev tools.
  define: { 'process.env.NODE_ENV': '"production"' },
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
  logLevel: 'info',
});
