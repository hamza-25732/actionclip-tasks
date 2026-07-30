import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { env } from '../config/env';

let client: SupabaseClient | null = null;

/**
 * Service-role client. It bypasses RLS by design, so every repository must filter by
 * `user_id` explicitly — the database will not do it for us on this connection.
 */
export function getSupabase(): SupabaseClient {
  client ??= createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return client;
}

/** Test seam. */
export function setSupabaseClient(injected: SupabaseClient | null): void {
  client = injected;
}
