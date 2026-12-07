// npm run season                  shows the town's season
// npm run season -- winter        sets it (spring, summer, autumn or winter)
// npm run season -- auto          goes back to following the calendar
// (npm run season --winter works too: npm keeps that flag for itself, but passes it on as npm_config_winter.)
// Players see the change within a couple of minutes, no restart needed.
import '../src/env.ts';
import { isSeason, SEASON_NAMES, SEASONS } from '@kk/shared';
import { prisma } from '../src/db.ts';
import { getSeason, setSeason } from '../src/services/season.ts';

const fromNpmFlag = [...SEASONS, 'auto'].find((s) => process.env[`npm_config_${s}`] === 'true');
const arg = (process.argv[2] ?? fromNpmFlag)?.toLowerCase();

try {
  if (arg && arg !== 'auto' && !isSeason(arg)) {
    throw new Error(`Usage: npm run season -- <${SEASONS.join(' | ')} | auto>`);
  }
  const now = arg ? await setSeason(arg as Parameters<typeof setSeason>[0]) : await getSeason();
  console.log(`It is ${SEASON_NAMES[now.season]} in town${now.auto ? ' (following the calendar)' : ' (set by hand; "npm run season -- auto" follows the calendar again)'}.`);
} catch (err) {
  const message = (err as Error).message;
  // The season lives in a table added by a migration; npm start applies new migrations.
  console.error(/GameSetting.*does not exist/s.test(message) ? 'The season table is not in the database yet. Run "npm run build" and then "npm start" once (it adds new tables), then try again.' : message);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
