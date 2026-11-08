// Server-side sessions: the browser holds a random token in an httpOnly cookie, the DB
// holds only its sha256, so a leaked database can't be replayed as live sessions.
import { createHash, randomBytes } from 'node:crypto';
import type { CookieOptions, Response } from 'express';
import { prisma, type Db } from '../db.ts';
import { clock, DAY_MS } from '../lib/clock.ts';

export const SESSION_COOKIE = 'kk_sid';
const SESSION_TTL_MS = 30 * DAY_MS;
/** Sliding expiry: once less than this remains, push expiry back out to the full TTL. */
const RENEW_BELOW_MS = 15 * DAY_MS;

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export async function createSession(db: Db, userId: string) {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(clock.now().getTime() + SESSION_TTL_MS);
  await db.session.create({ data: { id: hashToken(token), userId, expiresAt } });
  return { token, expiresAt };
}

/** Returns the session's user, or null if the token is unknown or expired. */
export async function resolveSession(token: string) {
  const id = hashToken(token);
  const session = await prisma.session.findUnique({ where: { id }, include: { user: true } });
  if (!session) return null;

  const now = clock.now();
  if (session.expiresAt <= now) {
    await prisma.session.deleteMany({ where: { id } });
    return null;
  }
  let renewedUntil: Date | undefined;
  if (session.expiresAt.getTime() - now.getTime() < RENEW_BELOW_MS) {
    renewedUntil = new Date(now.getTime() + SESSION_TTL_MS);
    await prisma.session.update({ where: { id }, data: { expiresAt: renewedUntil } });
  }
  return { user: session.user, renewedUntil };
}

export async function deleteSession(token: string) {
  await prisma.session.deleteMany({ where: { id: hashToken(token) } });
}

function cookieOptions(): CookieOptions {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.COOKIE_SECURE === 'true',
    path: '/',
  };
}

export function setSessionCookie(res: Response, token: string, expiresAt: Date) {
  res.cookie(SESSION_COOKIE, token, { ...cookieOptions(), expires: expiresAt });
}

export function clearSessionCookie(res: Response) {
  res.clearCookie(SESSION_COOKIE, cookieOptions());
}
