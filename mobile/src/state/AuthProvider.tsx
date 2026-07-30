import { useQueryClient } from '@tanstack/react-query';
import type { Session } from '@supabase/supabase-js';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { supabase } from '../lib/supabase';

/**
 * Auth is the one piece of genuinely global state in this app: routing, the API client's
 * Authorization header, and several screens all depend on it. That is why it gets a
 * Context rather than living in a hook per screen — it is not a general-purpose store,
 * and the "no global store" rule in CLAUDE.md still stands for everything else.
 */

export interface AuthState {
  session: Session | null;
  /** True until the persisted session has been read from storage. */
  isLoading: boolean;
  email: string | null;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string) => Promise<{ needsEmailConfirmation: boolean }>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

/** Supabase error messages are terse and sometimes leak internals. Map the common ones. */
function friendlyAuthMessage(message: string): string {
  const m = message.toLowerCase();
  if (m.includes('invalid login credentials')) return 'That email or password is not correct.';
  if (m.includes('email not confirmed')) {
    return 'Confirm your email address first — check your inbox for the link.';
  }
  if (m.includes('user already registered') || m.includes('already been registered')) {
    return 'An account already exists for that email. Sign in instead.';
  }
  if (m.includes('password should be at least')) {
    return 'Password is too short — use at least 6 characters.';
  }
  if (m.includes('unable to validate email') || m.includes('invalid format')) {
    return 'That does not look like a valid email address.';
  }
  if (m.includes('network') || m.includes('fetch')) {
    return 'Could not reach the authentication server. Check your connection.';
  }
  return message;
}

export class AuthError extends Error {
  constructor(message: string) {
    super(friendlyAuthMessage(message));
    this.name = 'AuthError';
  }
}

type Props = { children: ReactNode };

export default function AuthProvider({ children }: Props) {
  const [session, setSession] = useState<Session | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const queryClient = useQueryClient();

  useEffect(() => {
    let active = true;

    // Read the persisted session first so a returning user is not bounced to the login
    // screen for a frame before storage is consulted.
    void supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      setSession(data.session);
      setIsLoading(false);
    });

    const { data: subscription } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next);
      setIsLoading(false);
    });

    return () => {
      active = false;
      subscription.subscription.unsubscribe();
    };
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    if (error) throw new AuthError(error.message);
  }, []);

  const signUp = useCallback(async (email: string, password: string) => {
    const { data, error } = await supabase.auth.signUp({ email: email.trim(), password });
    if (error) throw new AuthError(error.message);

    // With email confirmation enabled (the Supabase default) sign-up returns a user but
    // no session — the caller has to tell them to check their inbox rather than assuming
    // they are now signed in.
    return { needsEmailConfirmation: data.session === null };
  }, []);

  const signOut = useCallback(async () => {
    const { error } = await supabase.auth.signOut();
    if (error) throw new AuthError(error.message);
    // Cached sessions and tasks belong to the user who just left.
    queryClient.clear();
  }, [queryClient]);

  const value = useMemo<AuthState>(
    () => ({
      session,
      isLoading,
      email: session?.user.email ?? null,
      signIn,
      signUp,
      signOut,
    }),
    [session, isLoading, signIn, signUp, signOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside <AuthProvider>.');
  return context;
}
