import { createServer } from 'node:http';
import { createApp } from './app';
import { env } from './config/env';
import { logger } from './lib/logger';
import { attachProgressSocket } from './ws/progress';

const server = createServer(createApp());
attachProgressSocket(server);

// 0.0.0.0 rather than the default loopback-or-dual-stack: managed platforms (Render,
// Fly, Cloud Run) route to the container's external interface and will report the service
// as unhealthy if it only answers on localhost. PORT is injected by the platform and read
// through the validated env, so nothing here is hardcoded.
server.listen(env.PORT, '0.0.0.0', () => {
  logger.info('actionclip backend listening', {
    port: env.PORT,
    host: '0.0.0.0',
    env: env.NODE_ENV,
  });
});

function shutdown(signal: string): void {
  logger.info('shutting down', { signal });
  server.close(() => process.exit(0));
  // Don't let an in-flight upload hold the process open indefinitely.
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
