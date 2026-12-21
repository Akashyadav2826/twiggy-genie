import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import { config } from './config.js';
import { createMcpExpressHandler } from './mcp/server.js';
import { createApiRouter } from './routes/api.js';
import type { AuthenticatedRequest } from './auth.js';

export function createApp(db: DatabaseSync) {
  const app = express();
  app.disable('x-powered-by');

  app.use(
    cors({
      origin: config.corsOrigin === '*' ? true : config.corsOrigin.split(',').map((s) => s.trim()),
      credentials: false,
    })
  );
  app.use(express.json({ limit: '1mb' }));

  // Attach correlation ID to every request
  app.use((req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const incoming = req.headers['x-correlation-id'];
    req.correlationId =
      typeof incoming === 'string' && incoming.trim()
        ? incoming.trim().slice(0, 64)
        : `req_${crypto.randomUUID().slice(0, 12)}`;
    res.setHeader('x-correlation-id', req.correlationId);
    next();
  });

  // Security headers
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Remote Streamable HTTP MCP endpoint at /mcp (bearer-authenticated)
  app.all('/mcp', createMcpExpressHandler(db));

  // REST API routes
  app.use('/api', createApiRouter(db));

  // Serve built React frontend in production with long-lived caching for hashed assets & food photos
  const clientDist = path.resolve(process.cwd(), 'dist', 'client');
  if (fs.existsSync(clientDist)) {
    app.use(
      '/images',
      express.static(path.join(clientDist, 'images'), {
        maxAge: '7d',
        immutable: false,
      })
    );
    app.use(
      '/assets',
      express.static(path.join(clientDist, 'assets'), {
        maxAge: '1y',
        immutable: true,
      })
    );
    app.use(express.static(clientDist));
    app.get(/^(?!\/api|\/mcp).*/, (_req: Request, res: Response) => {
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  }

  // Fallback JSON error handler (never leak stack traces)
  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    res.status(500).json({
      error: {
        code: 'VALIDATION_FAILED',
        message: 'An unexpected error occurred.',
        ...(config.nodeEnv === 'development' ? { reason: err.message } : {}),
      },
    });
  });

  return app;
}
