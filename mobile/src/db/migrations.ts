import type { SQLiteDatabase } from 'expo-sqlite';

/**
 * Forward-only migrations keyed on `PRAGMA user_version`.
 *
 * NEVER edit an existing entry — users have shipped databases at that version. Add a new
 * one instead.
 */
const MIGRATIONS: ReadonlyArray<string> = [
  // 1 — initial schema
  `
  CREATE TABLE IF NOT EXISTS sessions (
    id              TEXT PRIMARY KEY,
    remote_id       TEXT,
    created_at      INTEGER NOT NULL,
    duration_ms     INTEGER NOT NULL DEFAULT 0,
    audio_uri       TEXT,
    transcript      TEXT,
    summary         TEXT,
    session_type    TEXT CHECK (session_type IN ('coding','gaming','design','general')),
    status          TEXT NOT NULL DEFAULT 'queued'
                    CHECK (status IN ('queued','uploading','processing','parsed','failed','error')),
    retry_count     INTEGER NOT NULL DEFAULT 0,
    error_message   TEXT
  );

  CREATE TABLE IF NOT EXISTS action_items (
    id               TEXT PRIMARY KEY,
    session_id       TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    remote_id        TEXT,
    title            TEXT NOT NULL,
    description      TEXT NOT NULL DEFAULT '',
    category         TEXT NOT NULL CHECK (category IN ('bug','feature','task','note')),
    priority         TEXT NOT NULL CHECK (priority IN ('high','medium','low')),
    suggested_target TEXT NOT NULL CHECK (suggested_target IN ('github','notion','local')),
    completed        INTEGER NOT NULL DEFAULT 0,
    pushed_target    TEXT CHECK (pushed_target IN ('github','notion')),
    external_id      TEXT,
    external_url     TEXT,
    pushed_at        INTEGER,
    created_at       INTEGER NOT NULL,
    sort_index       INTEGER NOT NULL DEFAULT 0
  );

  CREATE INDEX IF NOT EXISTS idx_sessions_status  ON sessions(status);
  CREATE INDEX IF NOT EXISTS idx_sessions_created ON sessions(created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_items_session    ON action_items(session_id);
  CREATE INDEX IF NOT EXISTS idx_items_open       ON action_items(completed, priority);
  `,
];

export const LATEST_VERSION = MIGRATIONS.length;

export async function migrate(db: SQLiteDatabase): Promise<void> {
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  let version = row?.user_version ?? 0;

  while (version < LATEST_VERSION) {
    const sql = MIGRATIONS[version];
    if (!sql) break;
    await db.execAsync(sql);
    version += 1;
    // PRAGMA does not accept bound parameters, hence the interpolation. `version` is a
    // loop counter, never user input.
    await db.execAsync(`PRAGMA user_version = ${version}`);
  }
}
