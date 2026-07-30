import { toFile } from 'groq-sdk';
import { env, maxUploadBytes } from '../config/env';
import { AppError } from '../lib/AppError';
import { getGroq } from '../lib/groq';
import { logger } from '../lib/logger';
import { statusOf, withRetry } from '../lib/retry';

/**
 * Domain vocabulary primes Whisper and measurably reduces mis-transcription of jargon
 * ("repo" → "repel", "hitbox" → "hit box"). It is not an instruction — Whisper treats it
 * as a stylistic prefix.
 */
const VOCABULARY_PRIMER =
  'repo, PR, merge conflict, refactor, endpoint, hitbox, keybind, respawn, Figma, wireframe, sprint, standup, backlog.';

const ALLOWED_MIME = new Set([
  'audio/m4a',
  'audio/x-m4a',
  'audio/mp4',
  'audio/mpeg',
  'audio/wav',
  'audio/x-wav',
  'audio/webm',
]);

export interface AudioPayload {
  buffer: Buffer;
  filename: string;
  mimetype: string;
}

export function assertAcceptableAudio(payload: AudioPayload): void {
  if (payload.buffer.length === 0) {
    throw new AppError('VALIDATION_ERROR', 'The uploaded audio file is empty.');
  }
  if (payload.buffer.length > maxUploadBytes) {
    throw new AppError(
      'PAYLOAD_TOO_LARGE',
      `Audio exceeds the ${env.MAX_UPLOAD_MB} MB limit.`,
    );
  }
  // Some Android builds report a bare `application/octet-stream`; fall back to extension.
  const looksAudio =
    ALLOWED_MIME.has(payload.mimetype) || /\.(m4a|wav|mp3|mp4|webm)$/i.test(payload.filename);
  if (!looksAudio) {
    throw new AppError(
      'VALIDATION_ERROR',
      `Unsupported audio type "${payload.mimetype}". Use .m4a, .wav, .mp3, or .webm.`,
    );
  }
}

export async function transcribe(payload: AudioPayload): Promise<string> {
  assertAcceptableAudio(payload);

  try {
    const result = await withRetry(
      async () =>
        getGroq().audio.transcriptions.create({
          file: await toFile(payload.buffer, payload.filename, { type: payload.mimetype }),
          model: env.GROQ_TRANSCRIPTION_MODEL,
          // Pinned so noisy input is never silently translated into another language.
          language: 'en',
          prompt: VOCABULARY_PRIMER,
          // `json` keeps the response a typed object with a `text` field; `text` would
          // hand back a bare string the SDK still types as a Transcription.
          response_format: 'json',
          temperature: 0,
        }),
      { label: 'groq.transcribe', attempts: 3 },
    );

    const transcript = result.text.trim();
    logger.debug('transcription complete', { chars: transcript.length });
    return transcript;
  } catch (err) {
    if (AppError.isAppError(err)) throw err;

    const status = statusOf(err);
    // A 4xx here means the audio itself is unusable — retrying will not help, and the
    // client should offer delete/re-record rather than silently queueing forever.
    if (status !== undefined && status >= 400 && status < 500 && status !== 429) {
      throw new AppError('TRANSCRIPTION_FAILED', 'The audio could not be transcribed.');
    }
    throw new AppError('UPSTREAM_UNAVAILABLE', 'Transcription is temporarily unavailable.');
  }
}
