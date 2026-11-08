import path from 'node:path';
import { defineConfig } from 'prisma/config';
import { SERVER_ROOT, resolveDatabaseUrl } from './src/lib/paths';

try {
  process.loadEnvFile(path.join(SERVER_ROOT, '.env'));
} catch {
  // no .env file; rely on the real environment
}

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: { url: resolveDatabaseUrl(process.env.DATABASE_URL) },
});
