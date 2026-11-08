import { randomInt } from 'node:crypto';
import type { Db } from '../db.ts';
import { clock, DAY_MS } from '../lib/clock.ts';

// No 0/O, 1/I/L: codes get read aloud and typed by kids.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export function generateInviteCode() {
  const pick = () => ALPHABET[randomInt(ALPHABET.length)];
  const half = () => Array.from({ length: 4 }, pick).join('');
  return `${half()}-${half()}`;
}

/** "abcd efgh", "ABCDEFGH" and "abcd-efgh" all become "ABCD-EFGH". */
export function normalizeInviteCode(input: string) {
  const compact = input.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return compact.length === 8 ? `${compact.slice(0, 4)}-${compact.slice(4)}` : compact;
}

export async function createInviteCode(db: Db, opts: { maxUses: number; note?: string; days?: number }) {
  return db.inviteCode.create({
    data: {
      code: generateInviteCode(),
      maxUses: opts.maxUses,
      note: opts.note,
      expiresAt: opts.days ? new Date(clock.now().getTime() + opts.days * DAY_MS) : null,
    },
  });
}

export async function listActiveInviteCodes(db: Db) {
  const now = clock.now();
  const codes = await db.inviteCode.findMany({
    where: { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
    orderBy: { createdAt: 'asc' },
  });
  return codes.filter((c) => c.uses < c.maxUses);
}
