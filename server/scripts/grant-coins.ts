// npm run grant -- <username> <amount>     (negative amount takes coins away)
import '../src/env.ts';
import { prisma } from '../src/db.ts';
import { getGameData } from '../src/gameData.ts';
import { credit, debit } from '../src/services/wallet.ts';

const [username, amountArg] = process.argv.slice(2);
const amount = Number(amountArg);

try {
  if (!username || !Number.isSafeInteger(amount) || amount === 0) {
    throw new Error('Usage: npm run grant -- <username> <amount>');
  }
  const user = await prisma.user.findUnique({ where: { username: username.toLowerCase() } });
  if (!user) throw new Error(`No user named "${username}"`);
  const coins = await prisma.$transaction((tx) =>
    amount > 0 ? credit(tx, user.id, amount, 'admin:grant') : debit(tx, user.id, -amount, 'admin:grant'),
  );
  console.log(`${user.displayName} now has ${coins} ${getGameData().config.currency.plural}.`);
} catch (err) {
  console.error((err as Error).message);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
