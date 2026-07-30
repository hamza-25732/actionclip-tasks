import type { Server } from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import { logger } from '../lib/logger';
import type { Stage } from '../services/pipeline.service';

/**
 * Progress channel for long transcriptions. Strictly an enhancement: the HTTP response
 * carries the same result, and the app falls back to it if the socket never opens.
 */

const IDLE_TIMEOUT_MS = 90_000;

const subscribers = new Map<string, Set<WebSocket>>();

export function publishStage(clientId: string, stage: Stage): void {
  const sockets = subscribers.get(clientId);
  if (!sockets) return;

  const frame = JSON.stringify({ type: 'stage', stage });
  for (const socket of sockets) {
    if (socket.readyState === socket.OPEN) socket.send(frame);
  }
}

export function attachProgressSocket(server: Server): WebSocketServer {
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (socket, request) => {
    // `request.url` on an upgrade is a bare path ("/ws?session_id=…"), and `new URL`
    // needs an absolute base to parse one. This base is a parsing placeholder only — it
    // is never dialled, so it is not a deployment-environment dependency.
    const url = new URL(request.url ?? '/ws', 'http://placeholder.invalid');
    const clientId = url.searchParams.get('session_id');

    if (!clientId) {
      socket.close(1008, 'session_id is required');
      return;
    }

    const set = subscribers.get(clientId) ?? new Set<WebSocket>();
    set.add(socket);
    subscribers.set(clientId, set);

    let idleTimer = setTimeout(() => socket.close(1000, 'idle'), IDLE_TIMEOUT_MS);

    socket.on('message', () => {
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => socket.close(1000, 'idle'), IDLE_TIMEOUT_MS);
    });

    socket.on('close', () => {
      clearTimeout(idleTimer);
      const current = subscribers.get(clientId);
      current?.delete(socket);
      // Without this the map grows for the process lifetime, one entry per recording.
      if (current && current.size === 0) subscribers.delete(clientId);
    });

    socket.on('error', (err) => logger.warn('progress socket error', { error: String(err) }));
  });

  return wss;
}
