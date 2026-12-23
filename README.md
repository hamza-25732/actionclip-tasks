# ActionClip

**Voice-driven post-session workflow parser.** Tap once after a coding, gaming, or design
session, talk for up to 60 seconds, and get a structured list of bugs, features, tasks, and
notes — pushable to GitHub Issues or Notion with a single tap.

- **`ARCHITECTURE.md`** — the technical design: data flow, schemas, API spec, prompt
  strategy, Android configuration.
- **`CLAUDE.md`** — the operating manual: commands, env rules, code style, where things live.

## Layout

```
backend/   Node + TypeScript + Express — Groq transcription + extraction, GitHub/Notion dispatch
mobile/    Expo (React Native) + TypeScript — recorder, task board, integration settings
```

## Requirements

Node 20+ and npm 8+. Android work needs a development build (`npx expo run:android`) —
Expo Go cannot grant the foreground-service microphone permission that background capture
needs on API 34+.

## Setup

```bash
npm install
```

```bash
cp .env.example backend/.env
```

Fill in `backend/.env` — a [Groq API key](https://console.groq.com/keys) plus your Supabase
URL and service-role key. Groq covers both AI stages: `whisper-large-v3-turbo` for
transcription and `openai/gpt-oss-120b` for extraction. Then apply the database schema:

```bash
psql "$SUPABASE_DB_URL" -f backend/db/schema.sql -f backend/db/policies.sql -f backend/db/seed.sql
```

`seed.sql` is development-only. `sessions.user_id` is a foreign key onto `auth.users`, and
`DEV_BYPASS_AUTH=true` attributes every request to a fixed synthetic user that has never
signed up — without the seed row, every insert fails with a foreign key violation.

Note that `SUPABASE_URL` is the project **REST endpoint** (`https://<ref>.supabase.co`,
from Dashboard → Settings → API), not the Postgres connection string. The connection
string belongs in `SUPABASE_DB_URL` and is only used to apply the SQL above.

Point the app at your machine — `10.0.2.2` is the Android emulator's alias for the host:

```bash
echo "EXPO_PUBLIC_API_BASE_URL=http://10.0.2.2:4000" > mobile/.env
```

## Run

```bash
npm run dev
```

Backend only on `:4000`, or mobile only:

```bash
npm run dev -w backend
```

```bash
npm run start -w mobile
```

## Verify

```bash
npm run typecheck && npm run test
```

Optional live model smoke test (uses your local Groq key, sends only synthetic
transcripts, and does not connect to Supabase, GitHub, Notion, or Render):

```bash
npm run build
node backend/scripts/smoke-groq.cjs
```

If an existing configuration overrides `GROQ_MODEL`, set it to
`openai/gpt-oss-120b` in your test environment once the smoke test passes.
Whisper transcription is unchanged.

## Deploy (Render)

`render.yaml` at the repo root is a Blueprint for the backend as a Web Service. Render
Dashboard → **New → Blueprint** → point at this repo. It prompts for the eight secrets on
first deploy; nothing sensitive is committed.

Two details specific to this repo:

- **Build and start run from the repo root, not `backend/`.** This is an npm workspaces
  monorepo, so the lockfile lives at the root and `npm ci` must run there.
- **`npm ci --include=dev` is required.** Render sets `NODE_ENV=production`, and npm then
  omits devDependencies — which would strip TypeScript and fail the build with
  `tsc: not found`.

`PORT` is injected by the platform and read through `config/env.ts`; the server binds
`0.0.0.0`. Health checks hit `/health`, which needs no auth.

On the free plan the service sleeps after inactivity and a cold start takes ~30s. A phone
uploading a 60-second recording into a sleeping instance can hit the client's 90s timeout;
the upload queue retries, so nothing is lost, but the first push of the day looks slow.

After deploying, repoint the app at it:

```bash
echo "EXPO_PUBLIC_API_BASE_URL=https://<your-service>.onrender.com" > mobile/.env
```

The app also needs Supabase credentials for sign-in — `EXPO_PUBLIC_SUPABASE_URL` and
`EXPO_PUBLIC_SUPABASE_ANON_KEY` from Dashboard → Settings → API. Use the **anon** key, not
`service_role`. Both must be repeated in the `env` block of `mobile/eas.json`, because EAS
builds from your git archive and `mobile/.env` is gitignored.

## Integration tokens

GitHub and Notion credentials live in `backend/.env` as `GITHUB_PAT`, `GITHUB_OWNER`,
`GITHUB_REPO`, `NOTION_SECRET`, and `NOTION_DATABASE_ID`. They never reach the device: the
app sends only the task fields and reads `GET /api/v1/integrations/status` to learn whether
a push is available. All five are optional — without them the capture pipeline still works
and the push buttons report `503 INTEGRATION_NOT_CONFIGURED`.

The Notion integration must be shared with the target database from its **Connections**
menu, or Notion returns 404.
