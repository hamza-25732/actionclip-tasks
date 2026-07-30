import path from 'node:path';
import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

/**
 * A malformed or missing variable crashes the process at boot on purpose. Never add a
 * fallback here to silence a startup failure — a backend running without an API key is
 * a worse outcome than one that refuses to start.
 */
const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),

  // One key covers both stages: Groq serves transcription and extraction.
  GROQ_API_KEY: z.string().min(1, 'GROQ_API_KEY is required for transcription and extraction'),
  GROQ_TRANSCRIPTION_MODEL: z.string().min(1).default('whisper-large-v3-turbo'),
  GROQ_MODEL: z.string().min(1).default('llama-3.3-70b-versatile'),

  SUPABASE_URL: z.string().url(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),

  // Integration credentials. Optional at boot on purpose: the capture pipeline is useful
  // without them, and a missing one should disable a single button rather than stop the
  // server. The push endpoints check at call time and return a specific error.
  GITHUB_PAT: z.string().min(1).optional(),
  GITHUB_OWNER: z.string().min(1).optional(),
  GITHUB_REPO: z.string().min(1).optional(),
  NOTION_SECRET: z.string().min(1).optional(),
  NOTION_DATABASE_ID: z.string().min(1).optional(),

  DEV_BYPASS_AUTH: z
    .string()
    .optional()
    .transform((v) => v === 'true'),

  MAX_UPLOAD_MB: z.coerce.number().int().positive().max(25).default(25),
});

export type Env = z.infer<typeof EnvSchema>;

function load(): Env {
  // The test suite never talks to a real provider; supply inert values so importing a
  // service under test does not require a populated .env.
  if (process.env.NODE_ENV === 'test') {
    return EnvSchema.parse({
      NODE_ENV: 'test',
      GROQ_API_KEY: 'test-groq-key',
      SUPABASE_URL: 'http://localhost:54321',
      SUPABASE_SERVICE_ROLE_KEY: 'test-service-role-key',
      DEV_BYPASS_AUTH: 'true',
    });
  }

  const parsed = EnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const detail = parsed.error.issues
      .map((i) => `  - ${i.path.join('.')}: ${i.message}`)
      .join('\n');
    // eslint-disable-next-line no-console -- logger depends on env; cannot use it here.
    console.error(
      `Invalid environment configuration:\n${detail}\n\nSee .env.example at the repo root.`,
    );
    process.exit(1);
  }

  if (parsed.data.DEV_BYPASS_AUTH && parsed.data.NODE_ENV === 'production') {
    // eslint-disable-next-line no-console
    console.error('DEV_BYPASS_AUTH must not be enabled in production.');
    process.exit(1);
  }

  return parsed.data;
}

export const env = load();

export const isProduction = env.NODE_ENV === 'production';
export const isTest = env.NODE_ENV === 'test';
export const maxUploadBytes = env.MAX_UPLOAD_MB * 1024 * 1024;
