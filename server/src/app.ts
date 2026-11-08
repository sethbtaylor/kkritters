import { existsSync } from 'node:fs';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import express, { type ErrorRequestHandler, type RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import type { ApiErrorBody } from '@kk/shared';
import { loadSession } from './auth/middleware.ts';
import { authRoutes } from './auth/routes.ts';
import { AppError } from './lib/errors.ts';
import { SERVER_ROOT } from './lib/paths.ts';
import { devRoutes, devToolsEnabled } from './routes/dev.ts';
import { gameRoutes } from './routes/game.ts';

export interface AppOptions {
  /** Throttle login/register attempts per IP. Tests turn this off. */
  authRateLimit?: boolean;
  /** Serve the built client from client/dist (production). */
  serveClient?: boolean;
}

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export function createApp({ authRateLimit = true, serveClient = false }: AppOptions = {}) {
  const app = express();
  app.disable('x-powered-by');
  if (process.env.TRUST_PROXY === '1') app.set('trust proxy', 1);

  // COOKIE_SECURE=true means the site is served over https. Without it (playing on home Wi-Fi),
  // don't tell browsers to switch to https: there's no https to switch to, and the page breaks.
  const https = process.env.COOKIE_SECURE === 'true';
  app.use(
    helmet({
      contentSecurityPolicy: { directives: { upgradeInsecureRequests: https ? [] : null } },
      strictTransportSecurity: https,
      crossOriginOpenerPolicy: https,
      originAgentCluster: https,
    }),
  );
  app.use(express.json({ limit: '50kb' }));
  app.use(cookieParser());

  // CSRF defense alongside SameSite=Lax cookies: cross-site forms can't send JSON
  // without a CORS preflight, which this server never approves.
  app.use('/api', (req, _res, next) => {
    if (MUTATING.has(req.method) && !req.is('application/json')) {
      throw new AppError(415, 'json_required', 'Requests must be sent as JSON.');
    }
    next();
  });

  // For Docker/host health checks. No session or database work.
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.use('/api', loadSession);

  const limiter: RequestHandler = authRateLimit
    ? rateLimit({
        windowMs: 15 * 60_000,
        limit: 30,
        standardHeaders: 'draft-8',
        legacyHeaders: false,
        message: {
          error: { code: 'rate_limited', message: 'Too many tries! Take a short break and try again.' },
        } satisfies ApiErrorBody,
      })
    : (_req, _res, next) => next();

  app.use('/api/auth', authRoutes(limiter));
  if (devToolsEnabled()) app.use('/api/dev', devRoutes());
  app.use('/api', gameRoutes());

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: { code: 'not_found', message: 'No such endpoint.' } } satisfies ApiErrorBody);
  });

  if (serveClient) mountClient(app);

  app.use(errorHandler);
  return app;
}

function mountClient(app: express.Express) {
  const dist = path.resolve(SERVER_ROOT, '..', 'client', 'dist');
  const indexHtml = path.join(dist, 'index.html');
  if (!existsSync(indexHtml)) {
    console.warn(`client build not found at ${dist}; run "npm run build" first.`);
    return;
  }
  // Vite's hashed bundles never change, so they can be cached forever. Art in /assets can be
  // swapped at any time, so it is revalidated.
  app.use('/_app', express.static(path.join(dist, '_app'), { immutable: true, maxAge: '1y' }));
  app.use(express.static(dist, { index: false, maxAge: 0 }));
  app.use((req, res, next) => {
    if ((req.method !== 'GET' && req.method !== 'HEAD') || req.path.startsWith('/api')) return next();
    res.sendFile(indexHtml);
  });
}

const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  let status = 500;
  let body: ApiErrorBody = { error: { code: 'internal', message: 'Something went wrong on our side.' } };

  if (err instanceof AppError) {
    status = err.status;
    body = { error: { code: err.code, message: err.message, details: err.details } };
  } else if (err?.type === 'entity.parse.failed') {
    status = 400;
    body = { error: { code: 'bad_json', message: 'That request was not valid JSON.' } };
  } else if (err?.type === 'entity.too.large') {
    status = 413;
    body = { error: { code: 'too_large', message: 'That request was too big.' } };
  } else {
    console.error(err);
  }
  res.status(status).json(body);
};
