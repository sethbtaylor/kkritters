import { Router, type RequestHandler } from 'express';
import { loginSchema, registerSchema } from '@kk/shared';
import { parseBody } from '../lib/validate.ts';
import { loginUser, registerUser, toUserDTO } from './service.ts';
import { clearSessionCookie, deleteSession, SESSION_COOKIE, setSessionCookie } from './sessions.ts';

export function authRoutes(limiter: RequestHandler) {
  const router = Router();

  router.post('/register', limiter, async (req, res) => {
    const input = parseBody(registerSchema, req.body);
    const { user, token, expiresAt } = await registerUser(input);
    setSessionCookie(res, token, expiresAt);
    res.status(201).json({ user: toUserDTO(user) });
  });

  router.post('/login', limiter, async (req, res) => {
    const input = parseBody(loginSchema, req.body);
    const { user, token, expiresAt } = await loginUser(input);
    setSessionCookie(res, token, expiresAt);
    res.json({ user: toUserDTO(user) });
  });

  router.post('/logout', async (req, res) => {
    const token: unknown = req.cookies?.[SESSION_COOKIE];
    if (typeof token === 'string' && token) await deleteSession(token);
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  // 200 with user: null when logged out, so the client's startup check isn't an "error".
  router.get('/me', (req, res) => {
    res.json({ user: req.user ? toUserDTO(req.user) : null });
  });

  return router;
}
