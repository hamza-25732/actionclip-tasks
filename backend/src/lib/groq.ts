import Groq from 'groq-sdk';
import { env } from '../config/env';

/**
 * One Groq client serves both pipeline stages — transcription (`whisper-large-v3-turbo`)
 * and extraction (`openai/gpt-oss-120b`) — so it lives here rather than being
 * constructed per service.
 */

let client: Groq | null = null;

export function getGroq(): Groq {
  client ??= new Groq({ apiKey: env.GROQ_API_KEY });
  return client;
}

/** Test seam — lets the suite inject a stub without reaching into module internals. */
export function setGroqClient(injected: Groq | null): void {
  client = injected;
}
