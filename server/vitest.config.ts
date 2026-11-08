import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    globalSetup: './test/globalSetup.ts',
    setupFiles: ['./test/setup.ts'],
    // All test files share one SQLite file, so run them one at a time.
    fileParallelism: false,
    env: {
      DATABASE_URL: 'file:./test/test.db',
      BCRYPT_ROUNDS: '4',
      COOKIE_SECURE: 'false',
      DEV_TOOLS: '0',
    },
  },
});
