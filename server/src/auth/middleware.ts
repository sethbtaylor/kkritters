import type { NextFunction, Request, Response } from 'express';
import type { User } from '../db.ts';
import { unauthorized } from '../lib/errors.ts';
import { clearSessionCookie, resolveSession, SESSION_COOKIE, setSessionCookie } from './sessions.ts';

declare global {
  namespace Express {
    interface Request {
      user?: User;
    }
  }
}

/** Attaches req.user when the session cookie is valid. Never rejects on its own. */
export async function loadSession(req: Request, res: Response, next: NextFunction) {
  const token: unknown = req.cookies?.[SESSION_COOKIE];
  if (typeof token === 'string' && token) {
    const session = await resolveSession(token);
    if (session) {
      req.user = session.user;
      if (session.renewedUntil) setSessionCookie(res, token, session.renewedUntil);
    } else {
      clearSessionCookie(res);
    }
  }
  next();
}

export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  if (!req.user) throw unauthorized();
  next();
}

/** The logged-in user. Only call behind requireAuth. */
export function currentUser(req: Request): User {
  if (!req.user) throw unauthorized();
  return req.user;
}
