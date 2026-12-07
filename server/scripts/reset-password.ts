// npm run reset-password -- <username>              makes up a new password and prints it
// npm run reset-password -- <username> <password>   uses the password you choose (8+ characters)
// Either way the player is signed out everywhere; give them the new password to log in with.
import { randomInt } from 'node:crypto';
import '../src/env.ts';
import { setPassword } from '../src/auth/service.ts';
import { prisma } from '../src/db.ts';

const WORDS = ['sunny', 'fuzzy', 'happy', 'bouncy', 'sparkly', 'cozy', 'zippy', 'jolly', 'otter', 'panda', 'puffin', 'bunny', 'acorn', 'muffin', 'pebble', 'comet'];
const pick = () => WORDS[randomInt(WORDS.length)]!;
/** Easy to read out loud, e.g. "sunny-otter-47". */
const madeUp = () => `${pick()}-${pick()}-${randomInt(10, 100)}`;

const [username, chosen] = process.argv.slice(2);

try {
  if (!username) throw new Error('Usage: npm run reset-password -- <username> [new password]');
  const password = chosen ?? madeUp();
  const { user, signedOut } = await setPassword(username, password);
  console.log(`${user.displayName}'s new password is: ${password}`);
  console.log(signedOut ? `Signed them out of ${signedOut} device${signedOut === 1 ? '' : 's'}.` : 'They were not signed in anywhere.');
} catch (err) {
  console.error((err as Error).message);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
