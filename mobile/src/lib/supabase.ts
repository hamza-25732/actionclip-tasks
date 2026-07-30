// supabase-js expects a WHATWG URL implementation; React Native's is incomplete.
// This import must come before createClient runs.
import 'react-native-url-polyfill/auto';

import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';
import { AppState } from 'react-native';

/**
 * Session storage is AsyncStorage, not SecureStore.
 *
 * `expo-secure-store` caps a value at 2048 bytes and warns above it. A Supabase session
 * is an access token, a refresh token, and the serialised user — routinely larger than
 * that, so SecureStore would truncate or reject it. AsyncStorage is what Supabase's own
 * React Native guidance uses.
 *
 * The tradeoff: AsyncStorage is not encrypted at rest. The stored access token is short
 * lived, the refresh token is revocable from the Supabase dashboard, and neither grants
 * more than the signed-in user's own rows under RLS — so on a non-rooted device this is
 * an acceptable exposure for this app. Storing anything of higher value would need a
 * chunked SecureStore adapter instead.
 */

function required(name: string, value: string | undefined): string {
  const trimmed = value?.trim() ?? '';

  if (trimmed.length === 0) {
    throw new Error(
      `${name} is not set. Add it to mobile/.env (and to the env block of the build ` +
        'profile in mobile/eas.json for cloud builds), then restart the bundler with ' +
        '`npx expo start -c` — EXPO_PUBLIC_ values are inlined at build time.',
    );
  }

  // Catches a placeholder that was committed but never filled in, which would otherwise
  // surface as an opaque 401 on every request.
  if (/^(replace|your|todo|changeme|xxx)/i.test(trimmed)) {
    throw new Error(`${name} still holds a placeholder value: ${JSON.stringify(trimmed)}.`);
  }

  return trimmed;
}

const supabaseUrl = required('EXPO_PUBLIC_SUPABASE_URL', process.env.EXPO_PUBLIC_SUPABASE_URL);
const supabaseAnonKey = required(
  'EXPO_PUBLIC_SUPABASE_ANON_KEY',
  process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY,
);

// The anon key is designed to ship in clients — RLS is what protects the data. The
// service-role key must never appear here; it bypasses RLS entirely.
if (/service_role/.test(supabaseAnonKey)) {
  throw new Error(
    'EXPO_PUBLIC_SUPABASE_ANON_KEY contains a service_role key. That key bypasses Row ' +
      'Level Security and must never ship in the app bundle. Use the anon/public key.',
  );
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    storage: AsyncStorage,
    persistSession: true,
    autoRefreshToken: true,
    // There is no URL to read a session from on native; leaving this on causes
    // supabase-js to look for browser-only globals.
    detectSessionInUrl: false,
  },
});

/**
 * supabase-js refreshes tokens on a timer, which the OS suspends in the background.
 * Without this, a session can be silently expired on resume and every request 401s until
 * the next manual refresh.
 */
AppState.addEventListener('change', (state) => {
  if (state === 'active') void supabase.auth.startAutoRefresh();
  else void supabase.auth.stopAutoRefresh();
});
