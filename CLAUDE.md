# CLAUDE.md — ActionClip

Project memory for Claude Code. Read `ARCHITECTURE.md` for the design rationale; this file
is the operating manual.

**ActionClip** is an Android utility that records 60-second post-session voice dumps,
transcribes them (Groq Whisper), extracts structured action items (Groq Llama), and pushes them to
GitHub Issues or Notion. npm workspaces monorepo: `mobile/` (Expo RN) + `backend/` (Node
Express).

---

## Commands

Run everything from the repo root unless noted. `npm@8+` / Node 20+ required.

```bash
npm install                 # installs both workspaces
npm run dev                 # backend (tsx watch, :4000) + mobile (expo start) concurrently
npm run typecheck           # tsc --noEmit across both workspaces — run before declaring done
npm run lint
npm run test                # backend jest suite
npm run build               # backend tsc build (tsconfig.build.json — excludes tests)
```

Per workspace:

```bash
npm run dev  -w backend     # tsx watch src/index.ts
npm run test -w backend     # jest
npm run test:watch -w backend
npm run start -w mobile     # expo start
npm run android -w mobile   # expo run:android (development build — needed for mic FGS)
```

Single test file: `npm run test -w backend -- parser.service.test.ts`

**Before you report work as done:** `npm run typecheck && npm run test`. Both must be
clean. Do not report a task complete on the strength of "it should compile".

---

## Environment Variables

`backend/.env` is loaded by `src/config/env.ts` and validated with zod at boot. A missing
or malformed variable **crashes the process at startup on purpose** — never add a silent
fallback to make a boot error go away.

| Var | Required | Notes |
|---|---|---|
| `PORT` | no (4000) | |
| `NODE_ENV` | no (`development`) | `development` \| `production` \| `test` |
| `GROQ_API_KEY` | yes | The only AI credential — covers transcription **and** extraction |
| `GROQ_TRANSCRIPTION_MODEL` | no | defaults to `whisper-large-v3-turbo` |
| `GROQ_MODEL` | no | defaults to `llama-3.3-70b-versatile` |
| `SUPABASE_URL` | yes | Project REST endpoint `https://<ref>.supabase.co` — **not** the Postgres DSN |
| `SUPABASE_SERVICE_ROLE_KEY` | yes | backend only — never reference from `mobile/` |
| `SUPABASE_DB_URL` | no | Postgres DSN; used only to apply `db/*.sql`, never read by the app |
| `DEV_BYPASS_AUTH` | no | `true` only when `NODE_ENV=development` |
| `MAX_UPLOAD_MB` | no (25) | Groq's audio upload ceiling; do not raise |
| `GITHUB_PAT` | no | needs the `repo` scope; without it GitHub push returns 503 |
| `GITHUB_OWNER` / `GITHUB_REPO` | no | the fixed destination for every issue |
| `NOTION_SECRET` | no | internal integration secret; the database must be shared with it |
| `NOTION_DATABASE_ID` | no | the fixed destination database |

The five integration vars are optional on purpose: the capture pipeline is useful without
them, so a missing credential disables one button (503 `INTEGRATION_NOT_CONFIGURED`)
rather than stopping the server.

Mobile env (`mobile/.env`): `EXPO_PUBLIC_API_BASE_URL`, `EXPO_PUBLIC_SUPABASE_URL`, and
`EXPO_PUBLIC_SUPABASE_ANON_KEY`. The anon key is *meant* to ship in the client — RLS is
what protects the data — but the **service-role key must never** appear under `mobile/`;
`lib/supabase.ts` throws if it detects one. Cloud builds do not receive `mobile/.env`
(it is gitignored), so every one of these must also be listed in the `env` block of the
build profile in `mobile/eas.json` or the APK crashes on launch. Anything prefixed
`EXPO_PUBLIC_` **ships inside the app bundle and is readable by anyone** — so no vendor
keys, no service-role key, no secrets of any kind may ever carry that prefix or appear
anywhere under `mobile/`.

Rules:
- Never commit `.env`. Add every new var to `.env.example` with a placeholder
  value in the same change that introduces it.
- Never `console.log` a value read from env. `lib/logger.ts` redacts keys matching
  `/token|secret|key|pat|authorization/i` — use it rather than bare `console`.
- Integration credentials **are** server-side env vars (`GITHUB_PAT`, `NOTION_SECRET`, and
  their target ids). They must never travel in a request body or reach the mobile bundle —
  the app sends only what describes the task, and asks `GET /integrations/status` for a
  boolean. This is a deliberate single-tenant design: every push from every device lands in
  the one repo and database the server is configured for.

---

## Code Style

### TypeScript (both workspaces)

- `strict: true`, plus `noUncheckedIndexedAccess`, `noImplicitOverride`,
  `exactOptionalPropertyTypes`. Inherited from `tsconfig.base.json`.
- **`any` is not acceptable.** Use `unknown` at boundaries and narrow with zod. If you
  genuinely cannot type something, write `// eslint-disable-next-line` with a one-line
  reason — a reviewer should be able to judge it.
- No non-null assertions (`!`) on values that come from I/O, JSON, or the DB. Validate.
- Prefer `type` for unions/DTOs, `interface` for object contracts that get extended.
- Enums are string literal unions (`type Priority = 'high' | 'medium' | 'low'`), never
  TypeScript `enum`.
- Named exports only. One default export is permitted per React component file.
- `import type { … }` for type-only imports.

### Backend (Express)

- **Layering is enforced:** `routes → controllers → services → repositories`. A route file
  contains no logic. A controller does no I/O beyond calling services. A service never
  touches `req`/`res`. Never import `express` types into `services/`.
- Async handlers are wrapped in `asyncHandler` so rejections reach the error middleware.
  Never write `try/catch` in a controller just to `res.status(500)` — throw `AppError`.
- All input is validated by the `validate(schema)` middleware with a zod schema. A
  controller may assume `req.body` is already the parsed type.
- Errors: throw `new AppError(code, message, httpStatus)`. `errorHandler.ts` is the only
  place that formats an error response. Never leak an upstream provider's raw error body
  to the client — map it.
- External calls (Groq, Octokit, Notion) live in `services/` and are wrapped
  in `withRetry` for transient failures only (5xx, 429, network). Never retry a 4xx.
- No business logic in `app.ts`. It composes middleware and routers, nothing else.
- Every response goes through a typed DTO in `types/api.ts` — do not return a repository
  row straight to the client.
- **The dev fallback in `db/devStore.ts` is the one place allowed to invent data**, and
  only when `DEV_BYPASS_AUTH=true`, `NODE_ENV !== 'production'`, *and* a real query has
  already failed. It exists so the Groq pipeline is usable without a Supabase project.
  Never widen those conditions, and never add a fallback that fabricates data anywhere
  else — a production API serving invented rows is worse than a 500.

### React Native / Expo (mobile)

- Function components only. No class components, no `React.FC` annotation — type props
  with an explicit `Props` type.
- **One component per file**, named the same as the file. Components over ~150 lines get
  split; a screen that renders more than ~4 direct children should extract them.
- **Screens contain no data logic.** All fetching, SQLite access, and mutation lives in
  `src/hooks/`. A screen composes hooks and components.
- Styling is NativeWind `className` only. No `StyleSheet.create`, no inline `style={{…}}`
  except for genuinely dynamic values (animated widths, computed waveform bar heights).
- Use the design tokens in `tailwind.config.js` (`bg-surface`, `text-muted`,
  `border-line`, `text-accent`). No raw hex in components.
- Every `Pressable` needs `accessibilityRole`, an `accessibilityLabel`, and a hit area of
  at least 44×44.
- Server state → React Query. Local UI state → `useState`/`useReducer`. Do not add a
  global store; there is no Redux/Zustand here and adding one needs a reason in the PR.
- Query keys come from `src/state/queryKeys.ts`. Never inline a key array at a call site.
- All SQL lives in `src/db/queries.ts` as typed functions. No SQL string in a component or
  screen. Always parameterize — never interpolate a value into SQL.
- Clean up on unmount: recording objects, intervals, and subscriptions. `useAudioRecorder`
  owns the recorder lifecycle; nothing else may call `expo-av` directly.

### Naming

- Files: components `PascalCase.tsx`; hooks `useThing.ts`; backend modules
  `thing.service.ts`, `thing.controller.ts`, `thing.routes.ts`, `thing.repository.ts`.
- DB columns are `snake_case`; TypeScript is `camelCase`. Conversion happens exactly once,
  in the repository layer (backend) and in `db/queries.ts` (mobile). Do not sprinkle
  `snake_case` through app code.
- Booleans read as predicates: `isRecording`, `hasPermission`, `canPush`.

### Comments

Comment *why*, not *what*. Non-obvious constraints deserve a line (the 25 MB audio cap,
the `FOREGROUND_SERVICE_MICROPHONE` requirement on API 34+, the reason for the one-shot
repair call). Do not narrate the code, do not leave commented-out code, and do not add a
banner comment to every function.

---

## Directory Navigation

| Looking for | Go to |
|---|---|
| Prompt text, tool schema, repair loop | `backend/src/services/parser.service.ts` |
| Groq client (shared by both stages) | `backend/src/lib/groq.ts` |
| Transcription call | `backend/src/services/transcription.service.ts` |
| Pipeline orchestration (audio→transcript→plan→persist) | `backend/src/services/pipeline.service.ts` |
| Dev-mode in-memory fallback (no Supabase needed) | `backend/src/db/devStore.ts` |
| GitHub / Notion push logic | `backend/src/services/{github,notion}.service.ts` |
| Route table | `backend/src/routes/index.ts` |
| Zod request schemas | co-located in `backend/src/routes/*.routes.ts` |
| Domain types (backend) | `backend/src/types/domain.ts` |
| Postgres DDL | `backend/db/schema.sql` · RLS in `backend/db/policies.sql` |
| SQLite schema / migrations | `mobile/src/db/migrations.ts` |
| Mobile SQL | `mobile/src/db/queries.ts` |
| Screens | `mobile/src/app/(tabs)/{index,board,settings}.tsx` |
| Auth screens | `mobile/src/app/(auth)/{login,signup}.tsx` |
| Session state + sign in/up/out | `mobile/src/state/AuthProvider.tsx` |
| Supabase client (mobile) | `mobile/src/lib/supabase.ts` |
| Route protection | `mobile/src/app/_layout.tsx` (`ProtectedRoutes`) |
| Recording logic | `mobile/src/hooks/useAudioRecorder.ts` |
| Upload queue / offline drain | `mobile/src/hooks/useUploadQueue.ts` |
| HTTP client | `mobile/src/lib/api.ts` |
| Integration credentials | `backend/.env` → `backend/src/config/env.ts` (server-side only) |
| Android permissions | `mobile/app.json` |

### Rules

- **Domain types are mirrored, not shared.** All of `backend/src/types/domain.ts` must
  stay byte-identical to the portion of `mobile/src/types/domain.ts` above its
  "Device-local shapes" divider; below that divider are device-only types (`LocalSession`,
  `LocalActionItem`) with no backend equivalent. Change one → change the other in the same
  commit, and update `backend/src/__tests__/schema.test.ts` if the contract moved.
- `mobile/` must never import from `backend/`, and vice versa. The only contract between
  them is the HTTP API in `ARCHITECTURE.md` §5.
- Adding an API endpoint touches four places: the route file, a controller, a service, and
  `ARCHITECTURE.md` §5. Update the doc in the same change.
- Adding a SQLite column means a **new** numbered migration in `migrations.ts` — never
  edit an existing migration; users have shipped databases at that version.
- New third-party dependency: install into the specific workspace
  (`npm i pkg -w backend`), never at the root. Root `package.json` holds orchestration
  scripts and dev tooling only.
- Generated/ignored, never edit: `mobile/android/`, `mobile/ios/`, `backend/dist/`,
  `node_modules/`, `.expo/`.

---

## Gotchas

- Groq's audio endpoint rejects payloads over 25 MB. A 60s AAC clip is ~1 MB, so this only
  bites if the duration cap is ever raised.
- `Audio.requestPermissionsAsync()` must be called in response to a user gesture, not on
  mount, or Android grant rates crater and some OEMs auto-deny.
- On API 34+, background mic capture without `FOREGROUND_SERVICE_MICROPHONE` is killed by
  the OS. This is why `mobile/app.json` declares it and why full recording behaviour needs
  a development build rather than Expo Go.
- `WRITE_EXTERNAL_STORAGE` is a no-op on API 33+. Audio goes to
  `FileSystem.documentDirectory` and needs no storage permission — do not write code that
  depends on that permission being granted.
- Both `user_id` columns are foreign keys onto `auth.users`. `DEV_BYPASS_AUTH=true` uses a
  fixed synthetic user id that has never signed up, so a fresh Supabase project rejects
  every insert with a 23503 until `db/seed.sql` is applied.
- **Route types are generated, not committed.** `experiments.typedRoutes` writes
  `mobile/.expo/types/router.d.ts`, and `.expo/` is gitignored — so on a fresh clone
  `npm run typecheck` fails on every `router.push(...)` until the dev server has run once
  (`npx expo start`) to regenerate it. Adding a route means regenerating before the types
  will accept it.
- Auth state has exactly one redirect authority: `ProtectedRoutes` in
  `mobile/src/app/_layout.tsx`. Screens must not navigate on sign-in/out themselves —
  two components racing to redirect is how you get a navigation loop.
- `expo-sqlite` transactions are async; a missing `await` produces writes that silently
  interleave. Always await `withTransactionAsync`.
- **The backend has two tsconfigs and they are not interchangeable.** `tsconfig.json`
  covers `src/` including `__tests__` and is what `typecheck` uses. `tsconfig.build.json`
  is what `build` uses: it excludes tests and drops `"jest"` from `types`, so a production
  install without devDependencies cannot fail with TS2688. Add a compiler option to the
  base config, not to one of them, unless it is genuinely build-only.
- **`@octokit/rest` is held at v20 on purpose.** v21+ is ESM-only, and this package emits
  CommonJS, so v21 fails the build with TS1479 under `moduleResolution: node16`. v20 is
  CommonJS and resolves cleanly. Upgrading it means converting the backend to ESM —
  which also means reworking `__dirname` in `config/env.ts` and the ts-jest setup — so it
  is a migration, not a version bump. The API surface used here (`issues.create`) is
  identical between v20 and v21.
- `module` and `moduleResolution` are both `node16`, in `tsconfig.json` *and* in
  `jest.config.js`'s ts-jest override. They must stay equal; TypeScript rejects a mismatch
  with TS5095. Output is still CommonJS because the package has no `"type": "module"`.
- **Do not bump `nativewind` past 4.1.x on this SDK.** 4.2.x depends on
  `react-native-css-interop@0.2.x`, whose Babel preset hard-codes
  `react-native-worklets/plugin` — the Reanimated **4** plugin. Expo SDK 52 ships
  Reanimated 3, so the bundler dies with `Cannot find module
  'react-native-worklets/plugin'`. Installing `react-native-worklets` is the wrong fix:
  it declares `react-native: "0.83 - 0.86"` and would break the Android build. The pins
  are `nativewind@~4.1.23` + `react-native-css-interop@0.1.22`. Revisit only when the
  whole project moves to an SDK with Reanimated 4.
- `react-native-css-interop` is listed as a direct dependency of `mobile/` even though
  it is NativeWind's transitive dep. That is deliberate: it forces npm to hoist the
  package to the workspace root, where the root-level `expo-router` can resolve
  `react-native-css-interop/jsx-runtime`. Without it, Metro fails on that import.
- **`llama-3.3-70b-versatile` supports Groq JSON *mode*, not schema-enforced structured
  outputs.** `response_format: { type: 'json_object' }` guarantees valid JSON syntax and
  nothing about the shape. `ParsedSessionSchema` (zod) is the real enforcement, and the
  one-shot repair round-trip is load-bearing — do not delete it as redundant.
- Groq's JSON mode **rejects a request whose prompt never contains the word "JSON"**. The
  schema block in `PARSER_SYSTEM_PROMPT` satisfies that; a test pins it.
- Because the schema is not enforced by the API, `PARSED_SESSION_JSON_SCHEMA` is embedded
  in the system prompt as documentation for the model. It and the zod schema describe one
  contract — change both together, and update `schema.test.ts`, which catches that drift.
- Use `max_completion_tokens`, not `max_tokens` (deprecated in the Groq SDK).
- Read the result from `choices[0].message.content`, and treat
  `finish_reason === 'length'` as a truncated (repairable) response.
- `temperature: 0` for extraction. Raising it to "get more creative titles" is a bug.
- The dev backend on an Android emulator is at `http://10.0.2.2:4000`, not `localhost`.
