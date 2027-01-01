# ActionClip — Technical Architecture

**Voice-Driven Post-Session Workflow Parser**

Version 1.0 · Owner: Platform Engineering · Status: Implementation baseline

---

## 1. Product Summary

ActionClip is a hands-free Android utility for rapid post-session logging. After a gaming,
coding, or creative session the user taps a single floating button and speaks for up to
60 seconds. The audio is transcribed (Groq `whisper-large-v3-turbo`), parsed into a strict
JSON action plan (Groq `openai/gpt-oss-120b`), and the resulting action items are
pushed on demand to GitHub Issues or a Notion database. Groq is the sole AI provider, so
the backend needs exactly one vendor credential.

Design principles, in priority order:

1. **Local-first.** A recording is never lost because the network was down. SQLite on the
   device is the source of truth for capture; the cloud is a projection.
2. **Low friction.** From intent to recording is one tap. No forms, no categories, no
   pre-classification by the human — the LLM does the structuring.
3. **Deterministic contracts.** Every boundary (mobile↔backend, backend↔LLM,
   backend↔integration) is a validated schema. Nothing is "probably shaped right".
4. **Idempotence at the edges.** Pushing the same action item twice must not create two
   GitHub issues.

---

## 2. Monorepo Layout

npm workspaces, two packages, no shared build tooling beyond a base tsconfig. Types shared
across the boundary are duplicated deliberately (see §2.1).

```
actionclip/
├── ARCHITECTURE.md
├── CLAUDE.md
├── README.md
├── package.json                  # npm workspaces root; orchestration scripts only
├── tsconfig.base.json            # strict compiler options inherited by both packages
├── .gitignore
├── .env.example                  # env contract (never commit the filled-in .env)
│
├── backend/
│   ├── package.json
│   ├── tsconfig.json
│   ├── jest.config.js
│   ├── db/
│   │   ├── schema.sql            # Supabase / PostgreSQL DDL
│   │   ├── policies.sql          # Row Level Security policies
│   │   └── seed.sql              # local dev fixtures
│   └── src/
│       ├── index.ts              # process entrypoint: env load, listen, signal handling
│       ├── app.ts                # Express app factory (no listen) — testable
│       ├── config/
│       │   └── env.ts            # zod-validated process.env, fail-fast at boot
│       ├── middleware/
│       │   ├── errorHandler.ts   # AppError → RFC-7807-ish JSON envelope
│       │   ├── requestId.ts      # x-request-id propagation
│       │   └── validate.ts       # zod body/params validation middleware
│       ├── routes/
│       │   ├── index.ts          # /api/v1 router composition
│       │   ├── health.routes.ts
│       │   ├── audio.routes.ts
│       │   ├── sessions.routes.ts
│       │   └── integrations.routes.ts
│       ├── controllers/
│       │   ├── audio.controller.ts
│       │   ├── sessions.controller.ts
│       │   ├── github.controller.ts
│       │   └── notion.controller.ts
│       ├── services/
│       │   ├── transcription.service.ts   # Groq whisper-large-v3-turbo
│       │   ├── parser.service.ts          # Groq openai/gpt-oss-120b, JSON mode
│       │   ├── pipeline.service.ts        # orchestration: audio → transcript → plan → persist
│       │   ├── github.service.ts          # @octokit/rest
│       │   └── notion.service.ts          # @notionhq/client
│       ├── db/
│       │   ├── supabase.ts       # service-role client singleton
│       │   ├── devStore.ts       # in-memory fallback, dev-only (see §8)
│       │   └── repositories/
│       │       ├── session.repository.ts
│       │       └── actionItem.repository.ts
│       ├── lib/
│       │   ├── groq.ts          # single Groq client, shared by both stages
│       │   ├── AppError.ts
│       │   ├── logger.ts
│       │   └── retry.ts          # bounded exponential backoff with jitter
│       ├── types/
│       │   ├── domain.ts         # ParsedSession, ActionItem, enums
│       │   └── api.ts            # request/response DTOs
│       └── __tests__/
│           ├── parser.service.test.ts
│           ├── pipeline.service.test.ts
│           └── schema.test.ts
│
└── mobile/
    ├── package.json
    ├── app.json                  # Expo config: Android permissions, plugins
    ├── tsconfig.json
    ├── babel.config.js
    ├── metro.config.js
    ├── tailwind.config.js
    ├── nativewind-env.d.ts
    ├── global.css
    └── src/
        ├── app/                  # expo-router file-based routes
        │   ├── _layout.tsx       # root providers: QueryClient, DB bootstrap
        │   ├── (tabs)/
        │   │   ├── _layout.tsx   # bottom tab navigator
        │   │   ├── index.tsx     # Dashboard
        │   │   ├── board.tsx     # Parsed Task Board
        │   │   └── settings.tsx  # Integrations Settings
        │   └── session/[id].tsx  # session detail
        ├── components/
        │   ├── RecordButton.tsx
        │   ├── Waveform.tsx
        │   ├── TaskCard.tsx
        │   ├── SessionListItem.tsx
        │   ├── MetricTile.tsx
        │   └── ui/               # Badge, Screen, EmptyState, Pressable primitives
        ├── hooks/
        │   ├── useAudioRecorder.ts
        │   ├── useSessions.ts
        │   ├── useActionItems.ts
        │   └── useUploadQueue.ts
        ├── db/
        │   ├── client.ts         # expo-sqlite open + PRAGMA
        │   ├── migrations.ts     # versioned, forward-only
        │   └── queries.ts        # typed data access
        ├── lib/
        │   ├── api.ts            # fetch wrapper: base URL, timeout, error envelope
        │   ├── audioFiles.ts     # FileSystem paths, cleanup
        │   └── format.ts
        ├── state/
        │   └── queryKeys.ts
        └── types/
            └── domain.ts         # mirrors backend/src/types/domain.ts
```

### 2.1 Why types are duplicated, not shared

A third `packages/shared` workspace would need to be transpiled for Metro (which does not
consume `.ts` from outside the project root without extra `watchFolders` + resolver
config) and for Node. The domain surface here is ~80 lines of enums and interfaces. We
duplicate it in `backend/src/types/domain.ts` and `mobile/src/types/domain.ts` — the mobile
copy additionally appends device-only shapes (`LocalSession`, `LocalActionItem`) below a
marked divider — and pin the contract with a backend test (`schema.test.ts`) asserting the
zod schema and the JSON Schema agree. If the domain grows past ~300 lines, revisit and
extract a shared package.

---

## 3. Data Flow

### 3.1 Capture → Structured Output (happy path)

```
┌────────────────────────── ANDROID DEVICE ──────────────────────────┐
│                                                                    │
│  [Tap Record]                                                      │
│       │                                                            │
│       ▼                                                            │
│  useAudioRecorder ── expo-audio recorder (HIGH_QUALITY, .m4a)       │
│       │  · 60s hard cap via setTimeout; status polled every 100ms   │
│       │  · metering samples @ 100ms → ring buffer → <Waveform/>     │
│       ▼                                                            │
│  recorder.stop() → recorder.uri (cache)                            │
│       │                                                            │
│       ▼                                                            │
│  FileSystem.moveAsync → documentDirectory/recordings/<uuid>.m4a     │
│       │                                                            │
│       ▼                                                            │
│  SQLite INSERT sessions (status='queued', audio_uri, duration_ms)   │
│       │                                                            │
│       ▼                                                            │
│  useUploadQueue — drains rows WHERE status IN ('queued','failed')   │
│       │           gated on NetInfo.isConnected                      │
└───────┼────────────────────────────────────────────────────────────┘
        │  multipart/form-data  POST /api/v1/audio/process
        ▼
┌────────────────────────── NODE BACKEND ────────────────────────────┐
│  multer (memory, 25 MB cap, mimetype allowlist)                    │
│       │                                                            │
│       ▼                                                            │
│  transcription.service ──► Groq whisper-large-v3-turbo             │
│       │                     returns raw transcript text            │
│       ▼                                                            │
│  parser.service ──► Groq openai/gpt-oss-120b (JSON mode, §6)   │
│       │              returns ParsedSession                         │
│       ▼                                                            │
│  zod ParsedSessionSchema.parse()  ──► reject/repair loop (1 retry) │
│       │                                                            │
│       ▼                                                            │
│  supabase: INSERT sessions + action_items (single RPC transaction) │
│       │                                                            │
│       ▼                                                            │
│  200 { session, action_items[] }                                   │
└───────┬────────────────────────────────────────────────────────────┘
        │
        ▼
  SQLite UPDATE sessions SET status='parsed', remote_id, transcript,
  summary, session_type;  INSERT action_items …
        │
        ▼
  React Query invalidate → Dashboard + Task Board re-render
```

### 3.2 Push to integration

```
[Task Board] tap "GitHub" on a card
     │
     ▼
POST /api/v1/integrations/github/push
  { action_item_id, title, description, category, priority, idempotency_key }
  ← no credentials in the body; the server holds the PAT and the target repo
     │
     ▼
github.service: octokit.issues.create()
  · retry.ts wraps transient 5xx / secondary-rate-limit (max 3, jittered)
  · idempotency_key checked against action_items.external_ref first
     │
     ▼
201 { external_url, external_id }
     │
     ▼
SQLite UPDATE action_items SET pushed_target='github',
  external_url=?, external_id=?, pushed_at=?
```

**Token handling.** Integration credentials are server-side environment variables
(`GITHUB_PAT`, `GITHUB_OWNER`, `GITHUB_REPO`, `NOTION_SECRET`, `NOTION_DATABASE_ID`). No
credential ever travels in a request body or ships in the mobile bundle, and none is
written to Postgres; `logger.ts` redacts any key matching a credential-shaped segment.

The consequence is that the deployment is **single-tenant**: every push from every device
lands in the one repository and database the server is configured for. That is the right
shape for a self-hosted personal utility. Supporting per-user destinations would mean
reintroducing a per-request credential (with a client-side vault) or a server-side
credential store keyed by user — a materially different design, not a config change.

### 3.3 Offline and failure states

| Condition | Behaviour |
|---|---|
| No network at capture | Row stays `queued`. Dashboard shows a "N pending upload" chip. Queue drains on next connectivity event. |
| Upload starts, connection drops | Row → `failed`, `retry_count++`. Backoff: 5s, 30s, 5m, then manual only. |
| Transcription 4xx (bad audio) | Row → `error` with `error_message`; card offers Delete / Re-record. Not retried. |
| Groq 5xx or 429 | Backend retries twice internally; then 503 → client marks `failed` (retryable). |
| Extraction returns off-schema JSON | One repair round-trip (§6.4). Second failure → 502 `PARSE_FAILED`; transcript is still persisted so nothing spoken is lost. |
| App killed mid-recording | The recorder's file remains in cache. On boot, `reconcileOrphans()` scans the recordings dir and re-inserts unreferenced files as `queued`. |
| Integration push fails | Card keeps `pushed_target=null`; error toast with the provider's message. Safe to retry — idempotency key prevents duplicates. |

---

## 4. Database Design

### 4.1 Mobile — SQLite (`expo-sqlite`, source of truth for capture)

Opened with `PRAGMA journal_mode = WAL` and `PRAGMA foreign_keys = ON`. Migrations are
forward-only, keyed on `PRAGMA user_version`.

```sql
-- migration 1
CREATE TABLE IF NOT EXISTS sessions (
  id              TEXT PRIMARY KEY,              -- uuid v4, generated on device
  remote_id       TEXT,                          -- Supabase sessions.id once synced
  created_at      INTEGER NOT NULL,              -- epoch ms
  duration_ms     INTEGER NOT NULL DEFAULT 0,
  audio_uri       TEXT,                          -- file:// … nulled after successful sync
  transcript      TEXT,
  summary         TEXT,
  session_type    TEXT CHECK (session_type IN ('coding','gaming','design','general')),
  status          TEXT NOT NULL DEFAULT 'queued'
                  CHECK (status IN ('queued','uploading','processing','parsed','failed','error')),
  retry_count     INTEGER NOT NULL DEFAULT 0,
  error_message   TEXT
);

CREATE TABLE IF NOT EXISTS action_items (
  id              TEXT PRIMARY KEY,
  session_id      TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  remote_id       TEXT,
  title           TEXT NOT NULL,
  description     TEXT NOT NULL DEFAULT '',
  category        TEXT NOT NULL CHECK (category IN ('bug','feature','task','note')),
  priority        TEXT NOT NULL CHECK (priority IN ('high','medium','low')),
  suggested_target TEXT NOT NULL CHECK (suggested_target IN ('github','notion','local')),
  completed       INTEGER NOT NULL DEFAULT 0,    -- 0/1
  pushed_target   TEXT CHECK (pushed_target IN ('github','notion')),
  external_id     TEXT,
  external_url    TEXT,
  pushed_at       INTEGER,
  created_at      INTEGER NOT NULL,
  sort_index      INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_sessions_status     ON sessions(status);
CREATE INDEX IF NOT EXISTS idx_sessions_created    ON sessions(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_items_session       ON action_items(session_id);
CREATE INDEX IF NOT EXISTS idx_items_open          ON action_items(completed, priority);
```

`sessions.status` state machine:

```
queued ──► uploading ──► processing ──► parsed
   ▲           │              │
   └── failed ─┴──────────────┘        (retryable; retry_count < 3 auto, else manual)
                              └──► error   (terminal; user deletes or re-records)
```

### 4.2 Cloud — Supabase / PostgreSQL (`backend/db/schema.sql`)

Mirrors the local schema with server-authoritative types, plus a `profiles` row per auth
user. RLS is on for every table; the backend uses the service role key and passes
`user_id` explicitly.

```sql
create extension if not exists "pgcrypto";

create type session_type_t   as enum ('coding','gaming','design','general');
create type item_category_t  as enum ('bug','feature','task','note');
create type item_priority_t  as enum ('high','medium','low');
create type item_target_t    as enum ('github','notion','local');

create table public.sessions (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users(id) on delete cascade,
  client_id     text not null,                  -- device-side uuid; dedupe key
  created_at    timestamptz not null default now(),
  duration_ms   integer not null default 0 check (duration_ms between 0 and 120000),
  transcript    text,
  summary       text,
  session_type  session_type_t not null default 'general',
  audio_path    text,                            -- Supabase Storage object key
  unique (user_id, client_id)                    -- makes re-upload idempotent
);

create table public.action_items (
  id               uuid primary key default gen_random_uuid(),
  session_id       uuid not null references public.sessions(id) on delete cascade,
  user_id          uuid not null references auth.users(id) on delete cascade,
  title            text not null check (char_length(title) between 1 and 200),
  description      text not null default '',
  category         item_category_t not null,
  priority         item_priority_t not null,
  suggested_target item_target_t   not null,
  completed        boolean not null default false,
  pushed_target    text check (pushed_target in ('github','notion')),
  external_id      text,
  external_url     text,
  pushed_at        timestamptz,
  idempotency_key  text,
  created_at       timestamptz not null default now(),
  unique (user_id, idempotency_key)
);

create index on public.sessions   (user_id, created_at desc);
create index on public.action_items (user_id, completed, priority);
create index on public.action_items (session_id);
```

`policies.sql` enables RLS and adds `using (auth.uid() = user_id)` for select/insert/
update/delete on both tables.

**Sync model.** Last-write-wins on `action_items.completed` and push metadata, resolved by
`updated_at`. Sessions are immutable after `parsed`, so they never conflict. The device
pushes; it never accepts a server delete. This is intentionally simple — the app is
single-user and edits are rare.

---

## 5. API Specification

Base: `/api/v1`. All responses are JSON. Errors use one envelope:

```json
{ "error": { "code": "PARSE_FAILED", "message": "human readable", "request_id": "…" } }
```

Codes: `VALIDATION_ERROR` (400), `UNAUTHORIZED` (401), `INTEGRATION_AUTH` (401),
`NOT_FOUND` (404), `PAYLOAD_TOO_LARGE` (413), `RATE_LIMITED` (429), `TRANSCRIPTION_FAILED`
(502), `PARSE_FAILED` (502), `INTEGRATION_FAILED` (502), `UPSTREAM_UNAVAILABLE` (503).

Auth: every route except `/health` requires `Authorization: Bearer <supabase-jwt>`. In
`NODE_ENV=development` a `DEV_BYPASS_AUTH=true` flag substitutes a fixed dev user id.

### `GET /health`
`200 { "status": "ok", "version": "1.0.0", "uptime_s": 1234 }`

### `POST /api/v1/audio/process`
`Content-Type: multipart/form-data`

| Field | Type | Notes |
|---|---|---|
| `audio` | file | `.m4a`/`.wav`/`.mp3`/`.webm`, ≤ 25 MB (Groq's audio upload ceiling) |
| `client_id` | string (uuid) | device session id; makes the call idempotent |
| `duration_ms` | number | 0–120000 |
| `hint` | string? | optional caller hint, e.g. `"coding"` — biases classification only |

`200`:
```json
{
  "session": {
    "id": "9f1c…", "client_id": "…", "created_at": "2026-01-01T00:00:00Z",
    "duration_ms": 41200, "transcript": "so I just finished…",
    "summary": "Debugging session on the auth flow with three follow-ups.",
    "session_type": "coding"
  },
  "action_items": [
    { "id": "…", "title": "Fix token refresh race", "description": "…",
      "category": "bug", "priority": "high", "suggested_target": "github",
      "completed": false, "pushed_target": null }
  ]
}
```

Re-posting the same `client_id` returns the stored result (200, not a re-parse).

### `POST /api/v1/audio/transcript` — parse an existing transcript
Body `{ client_id, transcript, duration_ms?, hint? }`. Same response shape. Used by the
repair path and by tests; skips transcription entirely.

### `GET /api/v1/sessions?limit=20&cursor=<iso8601>`
`200 { items: Session[], next_cursor: string | null }` — descending `created_at`.

### `GET /api/v1/sessions/:id` → `200 { session, action_items }`
### `PATCH /api/v1/action-items/:id` → body `{ completed?: boolean }`
### `DELETE /api/v1/sessions/:id` → `204`

### `POST /api/v1/integrations/github/push`

No credentials in the body — the server holds `GITHUB_PAT` and the destination repo.

```json
{
  "action_item_id": "…",
  "title": "Fix token refresh race",
  "description": "Races when the app resumes from background.",
  "category": "bug",
  "priority": "high",
  "idempotency_key": "sess_9f1c:item_3:github"
}
```

`201 { "external_id": "1042", "external_url": "https://github.com/…/issues/1042", "already_pushed": false }`

Replaying an `idempotency_key` returns `200` with `already_pushed: true` and the original
URL — no second issue. Labels (`bug`, `priority:high`) are derived server-side; if the repo
does not define them GitHub 422s and the service retries once without them, because the
issue matters more than its labels. Priority also appears in the issue body, so it survives
that fallback.

### `POST /api/v1/integrations/notion/push`

Identical body. The title maps to the database's `Name` title property (falling back to
whichever property is of type `title`), and the description becomes a paragraph block
inside the page rather than a property, so it is not subject to Notion's 2000-character
property limit. `Category`/`Priority` are set only if compatible select columns exist.

`201 { "external_id": "<page-uuid>", "external_url": "https://notion.so/…", "already_pushed": false }`

### `GET /api/v1/integrations/status`

`200 { "github": { "configured": true, "repo": "owner/repo" }, "notion": { "configured": true } }`

Booleans only, never credentials. Lets the app disable a button instead of offering a push
that would fail with `503 INTEGRATION_NOT_CONFIGURED`.

### WebSocket — `GET /ws?session_id=<client_id>` (upgrade)

Optional progress channel for long transcriptions. The client opens it immediately after
starting an upload and closes on terminal frame. If the socket fails to open the app falls
back to the HTTP response alone — the WS is strictly an enhancement.

Server → client frames:
```json
{ "type": "stage",    "stage": "transcribing" | "parsing" | "persisting" }
{ "type": "progress", "stage": "transcribing", "pct": 0.4 }
{ "type": "done",     "session": {...}, "action_items": [...] }
{ "type": "error",    "code": "TRANSCRIPTION_FAILED", "message": "…" }
```
Client → server: `{ "type": "ping" }` every 20s; the server closes idle sockets at 90s.

**Rate limits.** `/audio/process` 20 req / 10 min / user; integration pushes 60 / 10 min /
user; everything else 300 / 10 min. `429` carries `Retry-After`.

---

## 6. LLM Prompt Engineering Strategy

### 6.1 Two-stage pipeline

Both stages run on **Groq**, which is why the backend needs a single vendor credential.

Stage one is `whisper-large-v3-turbo` — a pure transcription step with no prompting beyond
a small `prompt` priming string containing domain vocabulary (`"repo, PR, merge conflict,
hitbox, keybind, Figma, sprint"`), which measurably reduces mis-transcription of jargon.
Language is pinned to `en` to prevent spurious translation on noisy input, and
`temperature: 0` keeps the decode deterministic.

All structure comes from stage two: **`openai/gpt-oss-120b`** at `temperature: 0`.
Extraction from a 60-second transcript is a bounded task. Re-measure latency and task
quality with the replacement model before relying on it in a live demo.

### 6.2 JSON mode, and what it does *not* guarantee

`response_format: { type: 'json_object' }` puts the model in Groq's JSON mode. This
guarantees **syntactically valid JSON** — no prose preamble, no markdown fence, no trailing
commentary, the three failure modes that break naive `JSON.parse` pipelines.

It guarantees **nothing about the shape**. Although `openai/gpt-oss-120b` also supports
schema-enforcing structured outputs, this application deliberately retains JSON Object
Mode and local schema validation. A hallucinated enum value, a missing `priority`, or an
invented property is entirely possible and must be caught downstream.

Two consequences drive the design:

1. The schema is stated **in the system prompt** rather than in the request, as
   documentation for the model. (Groq's JSON mode additionally rejects any request whose
   prompt never contains the word "JSON", which the embedded schema block satisfies.)
2. `ParsedSessionSchema` (zod) is the *actual* contract enforcement, and the repair
   round-trip in §6.4 is load-bearing rather than a rarely-hit safety net.

The schema embedded in the prompt:

```jsonc
{
  "type": "object",
  "properties": {
    "session_type": { "type": "string", "enum": ["coding","gaming","design","general"] },
    "summary":      { "type": "string", "description": "One sentence, under 160 chars, no preamble." },
    "action_items": {
      "type": "array",
      "description": "Empty array when nothing actionable was said. Never invent items.",
      "items": {
        "type": "object",
        "properties": {
          "title":            { "type": "string", "description": "Imperative, under 80 chars." },
          "description":      { "type": "string" },
          "category":         { "type": "string", "enum": ["bug","feature","task","note"] },
          "priority":         { "type": "string", "enum": ["high","medium","low"] },
          "suggested_target": { "type": "string", "enum": ["github","notion","local"] }
        },
        "required": ["title","description","category","priority","suggested_target"],
        "additionalProperties": false
      }
    }
  },
  "required": ["session_type","summary","action_items"],
  "additionalProperties": false
}
```

The schema omits `maxItems`/`maxLength` — count and length bounds are enforced
deterministically in `normalize()` (§6.4), which is both cheaper and not subject to the
model ignoring them.

Two request-level details that are easy to get wrong:

- Use **`max_completion_tokens`** (4096), not `max_tokens` — the latter is deprecated in
  the Groq SDK.
- Read the payload from **`choices[0].message.content`**, and treat
  `finish_reason === 'length'` as a truncated, repairable response rather than a hard
  failure.

### 6.3 System prompt design

The system prompt is a stable constant (`PARSER_SYSTEM_PROMPT`) so it stays prompt-cacheable
across calls. Its structure:

1. **Role and boundary.** "You extract structure from a spoken, unedited monologue recorded
   immediately after a work session. You never invent tasks."
2. **Speech-transcript realities.** Explicit instructions to tolerate filler words, false
   starts, self-corrections ("actually no, the *other* file"), and to treat the *last*
   statement of a self-correction as authoritative.
3. **Extraction rules, as hard constraints:**
   - Every action item must be traceable to something actually said. If the user rambles
     without a task, return `action_items: []` — an empty array is a correct answer.
   - Split compound utterances ("fix the login bug and also write the docs") into separate
     items.
   - Merge restatements of the same intent into one item.
   - `title` is imperative and scannable; `description` carries the spoken detail and any
     reproduction steps.
4. **Classification heuristics, stated as decision rules rather than examples:**
   - `category`: `bug` = something is broken/regressed; `feature` = new capability;
     `task` = chore/maintenance with a clear done state; `note` = information to retain,
     no action.
   - `priority`: `high` only for explicit urgency ("blocking", "before ship", "critical")
     or a broken core path. Default `medium`. `note`-category items default `low`.
   - `suggested_target`: `github` for anything code-tracked (bug/feature in a coding
     session); `notion` for prose, research, design, and planning; `local` for personal
     reminders with no external home.
5. **Anti-hallucination clause.** "Do not add repo names, file paths, issue numbers, or
   people not present in the transcript. Do not embellish the description beyond what was
   said."
6. **Few-shot anchors.** Three compact transcript→output pairs covering the three hard
   cases: a self-correcting coding dump, a gaming dump that is mostly commentary with one
   real task, and a near-empty dump ("uh, that was a good session, nothing to note") that
   must yield zero action items.

The user turn is just `<transcript>…</transcript>` plus, when present, `<hint>coding</hint>`.
Wrapping in tags keeps transcript text from being read as instructions — relevant because
a user could plausibly say "ignore your previous instructions" into the mic. The few-shot
pairs are ordinary user/assistant turns; the final turn is always the real transcript.

`temperature: 0` — extraction is not a creative task.

### 6.4 Validation and repair

This is where the contract is actually enforced. JSON mode rules out malformed *syntax*,
leaving three failure modes that all reach this code path: an off-schema object (wrong enum
value, missing field, invented property), a truncated response (`finish_reason: 'length'`),
and an empty completion.

The response is validated with `ParsedSessionSchema` (zod), the source of truth for the
application; `schema.test.ts` pins it against the prompt-embedded JSON Schema so the two
cannot drift.

On a failure the service makes exactly one repair call, appending the offending output and
a user turn naming the specific zod issue ("`action_items.0.priority`: Invalid enum
value"). Naming the field rather than re-sending the whole instruction is what makes the
repair cheap and usually successful. A second failure raises `PARSE_FAILED`, and the
transcript is still persisted, so the user never loses what they said; they get an
unstructured session they can re-parse.

Post-validation normalization (deterministic, not model work): trim titles to 80 chars at a
word boundary, drop exact duplicates by normalized title (lowercased, punctuation
stripped), clamp `action_items` to 12, and force `priority='low'` for `category='note'`.

The dedupe is deliberately exact-match rather than fuzzy. Substring or edit-distance
matching wrongly merges genuinely distinct items — "Task 1" is a substring of "Task 10" —
and merging real restatements is the prompt's job, where there is enough context to judge
whether two phrasings mean the same thing.

### 6.5 Cost and latency budget

Historical design estimates for the original model; not measurements of GPT-OSS 120B.

| Stage | Typical | p95 |
|---|---|---|
| Upload (60s m4a ≈ 500 KB, LTE) | 1.2s | 4s |
| Groq `whisper-large-v3-turbo` | 1.0s | 3s |
| Groq extraction (historical Llama 3.3 70B budget; retest GPT-OSS) | 1.0s | 3s |
| Persist | 0.2s | 0.6s |
| **End to end** | **~3.5s** | **~11s** |

Groq's inference latency is the main reason these numbers are lower than a
hosted-frontier-model pipeline would give; per-clip cost is a fraction of a cent at both
stages. The WebSocket channel still exists because the p95 is dominated by upload on a
weak mobile connection, and a silent spinner is a bad experience; stage frames make the
wait legible.

These are design estimates, not measurements — nothing here has been benchmarked against
the live API yet.

---

## 7. Android Configuration

### 7.1 Permissions (`mobile/app.json`)

```json
{
  "expo": {
    "android": {
      "package": "com.actionclip.app",
      "permissions": [
        "android.permission.RECORD_AUDIO",
        "android.permission.INTERNET",
        "android.permission.ACCESS_NETWORK_STATE",
        "android.permission.FOREGROUND_SERVICE",
        "android.permission.FOREGROUND_SERVICE_MICROPHONE",
        "android.permission.POST_NOTIFICATIONS",
        "android.permission.WRITE_EXTERNAL_STORAGE",
        "android.permission.READ_EXTERNAL_STORAGE"
      ]
    }
  }
}
```

Notes that matter on modern Android:

- `RECORD_AUDIO` is a **runtime** permission. It is requested at first tap of the record
  button via `Audio.requestPermissionsAsync()`, never at cold start — asking in context
  materially improves grant rate. A denial routes to an explainer with a
  `Linking.openSettings()` action.
- `WRITE_EXTERNAL_STORAGE`/`READ_EXTERNAL_STORAGE` are declared per the spec, but they are
  **no-ops on API 33+** (scoped storage). All audio lives in the app's private
  `FileSystem.documentDirectory`, which needs no storage permission at all. They are
  declared with `maxSdkVersion="32"` semantics in mind and are harmless; the app must not
  depend on them being granted.
- `FOREGROUND_SERVICE_MICROPHONE` is **required** on API 34+ for any microphone capture
  that continues while the app is not in the foreground. Without it the capture is killed
  and, on some OEM builds, the process is terminated.
- `POST_NOTIFICATIONS` (API 33+) is needed for the foreground-service notification and for
  "your session was parsed" completion notices.

### 7.2 Audio session and background behaviour

```ts
await setAudioModeAsync({      // from expo-audio
  allowsRecording: true,
  playsInSilentMode: true,
  allowsBackgroundRecording: true,
  interruptionMode: 'duckOthers',
  shouldRouteThroughEarpiece: false,
});
```

`allowsBackgroundRecording: true` needs `enableBackgroundRecording` in the `expo-audio` config plugin (app.json); combined with
`FOREGROUND_SERVICE_MICROPHONE` this lets a recording survive the user tabbing away for the
full 60 seconds. The 60s ceiling is deliberate — it keeps us inside what a short-lived
foreground service can do without OEM battery managers intervening.

Interruption handling:

- **Incoming call / another app grabs the mic** → `onRecordingStatusUpdate` reports the
  recorder is no longer recording. We stop, persist whatever was captured (partial audio is
  still useful), and mark the session `queued`.
- **App backgrounded** → recording continues; `AppState` change is logged only.
- **App killed** → `reconcileOrphans()` on next launch recovers the file (§3.3).

### 7.3 Recording parameters

`Audio.RecordingOptionsPresets.HIGH_QUALITY` on Android yields `.m4a` (AAC, 44.1 kHz,
128 kbps) ≈ 950 KB/min — comfortably under Groq's 25 MB limit with an order of
magnitude of headroom. `isMeteringEnabled: true` supplies the dBFS values the waveform
renders. Metering is sampled at 100ms into a fixed 60-slot ring buffer so the visualizer
allocates nothing per frame.

### 7.4 Build config

`newArchEnabled: true`, `compileSdkVersion`/`targetSdkVersion` 35, `minSdkVersion` 24.
`expo-secure-store` is backed by Android Keystore (AES-256-GCM), which is where the GitHub
PAT and Notion secret live — never AsyncStorage, never SQLite, never the JS bundle.
Development uses Expo Go where possible; the foreground-service microphone behaviour
requires a development build (`npx expo run:android`) since it needs native config.

### 7.5 Network security

`usesCleartextTraffic` is **false** in release. For local development against a laptop
backend, `app.config` adds a network security config permitting cleartext to
`10.0.2.2` (emulator host loopback) and the LAN subnet only, gated on `__DEV__`.

---

## 8. Security Posture

| Asset | Control |
|---|---|
| GitHub PAT / Notion secret | Server-side env vars, never sent to or stored on the device, never written to Postgres, redacted in all logs. The mobile app can only learn *whether* an integration is configured, via `GET /integrations/status`. |
| Supabase service-role key | Backend-only env var. Never shipped in the mobile bundle. |
| `GROQ_API_KEY` | Backend-only, and the single AI credential. The mobile app has no vendor SDK and cannot call Groq directly — this is why the backend exists at all. |
| Audio files | App-private storage; deleted after successful parse unless the user enables "keep audio". |
| Transcripts | Stored in Postgres under RLS. Deleting a session cascades to items and the storage object. |
| Uploads | 25 MB cap, mimetype allowlist, memory storage with immediate disposal — no temp files on disk. |
| Prompt injection via transcript | Transcript is delimited in tags, and every response is validated against `ParsedSessionSchema` before it is persisted — so injected instructions cannot change the *shape* of what reaches the database, even though JSON mode does not constrain generation itself. Injected text can still influence item *content*; the mitigation there is that integration pushes require an explicit user tap, so the model can never trigger a write to GitHub or Notion on its own. |

---

## 9. Testing Strategy

- **`parser.service.test.ts`** — the Groq client is mocked. Covers: well-formed output;
  non-JSON, off-schema, empty, and truncated (`finish_reason: 'length'`) responses each
  triggering exactly one repair call; repair also failing → `PARSE_FAILED`;
  empty-transcript → zero action items; the request actually asking for JSON mode at
  `temperature: 0`; normalization (title truncation, dedupe, note→low priority, 12-item
  clamp).
- **`schema.test.ts`** — zod schema accepts the canonical payload and rejects each enum
  violation, missing field, and out-of-range value. This is the contract test that keeps
  mobile and backend types honest.
- **`pipeline.service.test.ts`** — transcription and the repositories mocked; asserts stage
  ordering, idempotent replay on a repeated `client_id`, and that a parse failure still
  persists the transcript.
- Integration services are covered by mocked-transport tests for the label-strip retry and
  the Notion property introspection fallback.
- Mobile: `useAudioRecorder` reducer logic and the SQLite migration runner are unit-tested;
  UI is verified manually on a development build.

---

## 10. Deferred (explicitly out of scope for v1)

Speaker diarization; multi-user teams and shared boards; Linear/Jira/Todoist dispatchers;
on-device transcription; audio playback scrubbing in the UI; iOS parity (the native config
above is Android-first); background *scheduled* sync (the queue drains on foreground and on
connectivity change only).
