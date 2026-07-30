import { AppError } from '../lib/AppError';
import type { ParsedSession, Session, SessionWithItems } from '../types/domain';

jest.mock('../services/transcription.service');
jest.mock('../services/parser.service');
jest.mock('../db/repositories/session.repository');

import * as sessionRepo from '../db/repositories/session.repository';
import { parseTranscript } from '../services/parser.service';
import { processAudio, processTranscript, type Stage } from '../services/pipeline.service';
import { transcribe } from '../services/transcription.service';

const mockTranscribe = transcribe as jest.MockedFunction<typeof transcribe>;
const mockParse = parseTranscript as jest.MockedFunction<typeof parseTranscript>;
const mockFindByClientId = sessionRepo.findByClientId as jest.MockedFunction<
  typeof sessionRepo.findByClientId
>;
const mockCreate = sessionRepo.createWithItems as jest.MockedFunction<
  typeof sessionRepo.createWithItems
>;

const CLIENT_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = '22222222-2222-4222-8222-222222222222';

const PLAN: ParsedSession = {
  session_type: 'coding',
  summary: 'A debugging session.',
  action_items: [
    {
      title: 'Fix the race',
      description: 'On resume.',
      category: 'bug',
      priority: 'high',
      suggested_target: 'github',
    },
  ],
};

const SESSION: Session = {
  id: '33333333-3333-4333-8333-333333333333',
  client_id: CLIENT_ID,
  created_at: '2026-01-01T00:00:00.000Z',
  duration_ms: 41200,
  transcript: 'the token refresh is broken',
  summary: PLAN.summary,
  session_type: 'coding',
};

const STORED: SessionWithItems = { session: SESSION, action_items: [] };

const audioInput = {
  userId: USER_ID,
  clientId: CLIENT_ID,
  durationMs: 41200,
  audio: { buffer: Buffer.from('fake-audio'), filename: 'clip.m4a', mimetype: 'audio/m4a' },
};

beforeEach(() => {
  mockFindByClientId.mockResolvedValue(null);
  mockTranscribe.mockResolvedValue('the token refresh is broken');
  mockParse.mockResolvedValue(PLAN);
  mockCreate.mockResolvedValue(STORED);
});

describe('processAudio', () => {
  it('runs transcribe → parse → persist in order', async () => {
    const stages: Stage[] = [];

    await processAudio({ ...audioInput, onStage: (s) => stages.push(s) });

    expect(stages).toEqual(['transcribing', 'parsing', 'persisting']);
    expect(mockTranscribe).toHaveBeenCalledTimes(1);
    expect(mockParse).toHaveBeenCalledWith('the token refresh is broken', undefined);
    expect(mockCreate).toHaveBeenCalledWith(
      expect.objectContaining({ clientId: CLIENT_ID, userId: USER_ID, plan: PLAN }),
    );
  });

  it('serves a replayed client_id from the store without calling the vendors', async () => {
    mockFindByClientId.mockResolvedValue(STORED);

    const result = await processAudio(audioInput);

    expect(result).toBe(STORED);
    expect(mockTranscribe).not.toHaveBeenCalled();
    expect(mockParse).not.toHaveBeenCalled();
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('does not parse or persist when transcription fails', async () => {
    mockTranscribe.mockRejectedValue(new AppError('TRANSCRIPTION_FAILED', 'bad audio'));

    await expect(processAudio(audioInput)).rejects.toMatchObject({
      code: 'TRANSCRIPTION_FAILED',
    });
    expect(mockParse).not.toHaveBeenCalled();
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('forwards the hint to the parser', async () => {
    await processAudio({ ...audioInput, hint: 'gaming' });

    expect(mockParse).toHaveBeenCalledWith('the token refresh is broken', 'gaming');
  });
});

describe('processTranscript', () => {
  it('persists the transcript even when extraction fails', async () => {
    mockParse.mockRejectedValue(new AppError('PARSE_FAILED', 'could not extract'));

    await expect(
      processTranscript({
        userId: USER_ID,
        clientId: CLIENT_ID,
        durationMs: 1000,
        transcript: 'mumbling',
      }),
    ).rejects.toMatchObject({ code: 'PARSE_FAILED' });

    // Nothing the user said is lost — the session lands with an empty plan.
    expect(mockCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        transcript: 'mumbling',
        plan: { session_type: 'general', summary: '', action_items: [] },
      }),
    );
  });

  it('still surfaces PARSE_FAILED when the salvage write also fails', async () => {
    mockParse.mockRejectedValue(new AppError('PARSE_FAILED', 'could not extract'));
    mockCreate.mockRejectedValue(new Error('db down'));

    await expect(
      processTranscript({
        userId: USER_ID,
        clientId: CLIENT_ID,
        durationMs: 1000,
        transcript: 'mumbling',
      }),
    ).rejects.toMatchObject({ code: 'PARSE_FAILED' });
  });

  it('does not attempt a salvage write for non-parse errors', async () => {
    mockParse.mockRejectedValue(new AppError('UPSTREAM_UNAVAILABLE', 'groq down'));

    await expect(
      processTranscript({
        userId: USER_ID,
        clientId: CLIENT_ID,
        durationMs: 1000,
        transcript: 'something',
      }),
    ).rejects.toMatchObject({ code: 'UPSTREAM_UNAVAILABLE' });

    expect(mockCreate).not.toHaveBeenCalled();
  });
});
