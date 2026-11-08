// Import this first in entry points so DATABASE_URL etc. exist before db.ts reads them.
// Variables already set in the real environment win over the file.
import path from 'node:path';
import { SERVER_ROOT } from './lib/paths.ts';

try {
  process.loadEnvFile(path.join(SERVER_ROOT, '.env'));
} catch {
  // no .env file; rely on the real environment
}
