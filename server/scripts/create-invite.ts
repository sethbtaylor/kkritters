// npm run invite -- [--uses 10] [--days 7] [--note "for Sam"]
// npm run invite -- --list
// --ensure (used by `npm run dev`): creates a first code if none exist, then lists active codes.
import '../src/env.ts';
import { parseArgs } from 'node:util';
import { createInviteCode, listActiveInviteCodes } from '../src/auth/invites.ts';
import { prisma } from '../src/db.ts';

const { values } = parseArgs({
  options: {
    uses: { type: 'string', default: '10' },
    days: { type: 'string' },
    note: { type: 'string' },
    list: { type: 'boolean', default: false },
    ensure: { type: 'boolean', default: false },
  },
});

async function printActive() {
  const codes = await listActiveInviteCodes(prisma);
  if (codes.length === 0) {
    console.log('  No usable invite codes. Create one with: npm run invite -- --uses 10');
    return;
  }
  console.log('  Active invite codes:');
  for (const c of codes) {
    const expires = c.expiresAt ? `, expires ${c.expiresAt.toLocaleDateString()}` : '';
    const note = c.note ? `  (${c.note})` : '';
    console.log(`    ${c.code}   ${c.maxUses - c.uses} of ${c.maxUses} uses left${expires}${note}`);
  }
}

try {
  if (values.ensure) {
    if ((await prisma.inviteCode.count()) === 0) {
      await createInviteCode(prisma, { maxUses: 20, note: 'first invite' });
    }
    await printActive();
  } else if (values.list) {
    await printActive();
  } else {
    const maxUses = Number(values.uses);
    const days = values.days ? Number(values.days) : undefined;
    if (!Number.isInteger(maxUses) || maxUses < 1) throw new Error('--uses must be a whole number of at least 1');
    if (days !== undefined && !(days > 0)) throw new Error('--days must be a positive number');
    const invite = await createInviteCode(prisma, { maxUses, days, note: values.note });
    console.log(`\n  New invite code: ${invite.code}  (${maxUses} uses)\n`);
  }
} catch (err) {
  console.error((err as Error).message);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
