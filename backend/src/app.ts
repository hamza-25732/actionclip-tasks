import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { errorHandler, notFound } from './middleware/errorHandler';
import { requestId } from './middleware/requestId';
import { apiRouter } from './routes';

const startedAt = Date.now();

/** Composes middleware and routers. No business logic lives here. */
export function createApp(): Express {
  const app = express();

  app.disable('x-powered-by');
  // Render (and every managed host) terminates TLS at a proxy and forwards the client
  // address in X-Forwarded-For. Without this, `req.ip` is the proxy's address — so
  // express-rate-limit would bucket every user together — and it emits a validation
  // error when it sees the header untrusted. One hop: the platform's own proxy.
  app.set('trust proxy', 1);
  app.use(helmet());
  app.use(cors());
  app.use(requestId);
  app.use(express.json({ limit: '1mb' }));

  app.get('/health', (_req, res) => {
    res.json({
      status: 'ok',
      version: '1.0.0',
      uptime_s: Math.round((Date.now() - startedAt) / 1000),
    });
  });

  app.use('/api/v1', apiRouter);

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
