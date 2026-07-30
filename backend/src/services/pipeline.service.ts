import * as sessionRepo from '../db/repositories/session.repository';
import { AppError } from '../lib/AppError';
import { logger } from '../lib/logger';
import type { SessionWithItems } from '../types/domain';
import { parseTranscript } from './parser.service';
import { transcribe, type AudioPayload } from './transcription.service';

export type Stage = 'transcribing' | 'parsing' | 'persisting';
export type StageListener = (stage: Stage) => void;

export interface ProcessAudioInput {
  userId: string;
  clientId: string;
  durationMs: number;
  audio: AudioPayload;
  hint?: string;
  onStage?: StageListener;
}

/**
 * audio → transcript → structured plan → persisted session.
 *
 * Replaying the same `client_id` returns the stored result rather than re-running the
 * pipeline: the mobile upload queue retries aggressively, and a duplicate here would mean
 * a duplicate charge to two vendors plus a duplicate board entry.
 */
export async function processAudio(input: ProcessAudioInput): Promise<SessionWithItems> {
  // Idempotency probe. A miss is the normal answer for a first-time upload, so the
  // pipeline proceeds on `null` — including when the repository degraded to the
  // in-memory dev store because the database was unreachable under DEV_BYPASS_AUTH.
  //
  // Outside that dev path the repository still throws, deliberately: without a working
  // lookup we cannot tell a retry from a new recording, and guessing wrong spends the
  // user's Groq quota twice and puts a duplicate card on their board.
  const existing = await sessionRepo.findByClientId(input.userId, input.clientId);
  if (existing) {
    logger.info('replayed upload served from store', { client_id: input.clientId });
    return existing;
  }

  input.onStage?.('transcribing');
  const transcript = await transcribe(input.audio);

  return processTranscript({ ...input, transcript });
}

export interface ProcessTranscriptInput {
  userId: string;
  clientId: string;
  durationMs: number;
  transcript: string;
  hint?: string;
  onStage?: StageListener;
}

export async function processTranscript(
  input: ProcessTranscriptInput,
): Promise<SessionWithItems> {
  input.onStage?.('parsing');

  let plan;
  try {
    plan = await parseTranscript(input.transcript, input.hint);
  } catch (err) {
    // The transcript is the irreplaceable artifact — the audio may already be gone from
    // the device. Persist it unstructured so the user can re-parse rather than lose it.
    if (AppError.isAppError(err) && err.code === 'PARSE_FAILED') {
      await sessionRepo
        .createWithItems({
          userId: input.userId,
          clientId: input.clientId,
          durationMs: input.durationMs,
          transcript: input.transcript,
          plan: { session_type: 'general', summary: '', action_items: [] },
        })
        .catch((persistErr: unknown) => {
          logger.error('failed to persist transcript after parse failure', {
            client_id: input.clientId,
            error: String(persistErr),
          });
        });
    }
    throw err;
  }

  input.onStage?.('persisting');
  return sessionRepo.createWithItems({
    userId: input.userId,
    clientId: input.clientId,
    durationMs: input.durationMs,
    transcript: input.transcript,
    plan,
  });
}
