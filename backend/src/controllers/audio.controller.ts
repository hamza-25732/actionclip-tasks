import type { Request, Response } from 'express';
import { AppError } from '../lib/AppError';
import { logger } from '../lib/logger';
import { processAudio, processTranscript } from '../services/pipeline.service';
import { toSessionWithItemsDTO } from '../types/api';
import { publishStage } from '../ws/progress';

export async function process(req: Request, res: Response): Promise<void> {
  const file = req.file;
  if (!file) {
    throw new AppError('VALIDATION_ERROR', 'No audio file was uploaded under the "audio" field.');
  }

  const { client_id: clientId, duration_ms: durationMs, hint } = req.body as {
    client_id: string;
    duration_ms: number;
    hint?: string;
  };

  const started = Date.now();
  const { session, action_items } = await processAudio({
    userId: req.userId,
    clientId,
    durationMs,
    audio: {
      buffer: file.buffer,
      filename: file.originalname || `${clientId}.m4a`,
      mimetype: file.mimetype,
    },
    ...(hint !== undefined ? { hint } : {}),
    onStage: (stage) => publishStage(clientId, stage),
  });

  logger.info('audio processed', {
    client_id: clientId,
    items: action_items.length,
    elapsed_ms: Date.now() - started,
  });

  res.status(200).json(toSessionWithItemsDTO(session, action_items));
}

/** Parse an existing transcript. Skips Whisper — used for re-parsing and by tests. */
export async function processTranscriptOnly(req: Request, res: Response): Promise<void> {
  const body = req.body as {
    client_id: string;
    transcript: string;
    duration_ms: number;
    hint?: string;
  };

  const { session, action_items } = await processTranscript({
    userId: req.userId,
    clientId: body.client_id,
    durationMs: body.duration_ms,
    transcript: body.transcript,
    ...(body.hint !== undefined ? { hint: body.hint } : {}),
  });

  res.status(200).json(toSessionWithItemsDTO(session, action_items));
}
