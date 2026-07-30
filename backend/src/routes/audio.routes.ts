import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { maxUploadBytes } from '../config/env';
import * as controller from '../controllers/audio.controller';
import { asyncHandler } from '../middleware/errorHandler';
import { validate } from '../middleware/validate';
import { MAX_RECORDING_MS } from '../types/domain';

// Memory storage: the buffer goes straight to Whisper and is discarded. Writing user
// audio to the server's disk would create a retention surface we do not want.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: maxUploadBytes, files: 1 },
});

// Multipart fields arrive as strings; coerce before validating.
const ProcessSchema = z.object({
  client_id: z.string().uuid(),
  duration_ms: z.coerce.number().int().min(0).max(MAX_RECORDING_MS * 2),
  hint: z.enum(['coding', 'gaming', 'design', 'general']).optional(),
});

const TranscriptSchema = z.object({
  client_id: z.string().uuid(),
  transcript: z.string().min(1).max(20_000),
  duration_ms: z.coerce.number().int().min(0).max(MAX_RECORDING_MS * 2).default(0),
  hint: z.enum(['coding', 'gaming', 'design', 'general']).optional(),
});

export const audioRouter = Router();

audioRouter.post(
  '/process',
  upload.single('audio'),
  validate(ProcessSchema),
  asyncHandler(controller.process),
);

audioRouter.post(
  '/transcript',
  validate(TranscriptSchema),
  asyncHandler(controller.processTranscriptOnly),
);
