import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Stack, useRootNavigationState, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import '../../global.css';
import { getDb } from '../db/client';
import { reconcileOrphans } from '../lib/audioFiles';
import AuthProvider, { useAuth } from '../state/AuthProvider';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Reads are local SQLite — cheap enough that staleness is the only real cost.
      staleTime: 5_000,
      retry: 1,
    },
  },
});

function Splash({ message }: { message?: string }) {
  return (
    <View className="flex-1 items-center justify-center bg-canvas px-8">
      <ActivityIndicator color="#4ADE80" />
      {message ? <Text className="mt-3 text-xs text-muted">{message}</Text> : null}
    </View>
  );
}

/**
 * Single redirect authority for the app.
 *
 * Both screen groups render the same rule, so an unauthenticated user cannot reach the
 * tabs and an authenticated one cannot sit on the login screen. Keeping it here rather
 * than in each screen avoids two components racing to navigate.
 */
function ProtectedRoutes() {
  const { session, isLoading } = useAuth();
  const segments = useSegments();
  const router = useRouter();
  const navigationState = useRootNavigationState();

  useEffect(() => {
    // Wait for persisted-session restore, or a returning user is bounced to login for a
    // frame before storage has been read.
    if (isLoading) return;

    // `router.replace` throws "Attempted to navigate before mounting the Root Layout
    // component" if the navigator is not ready yet, and an unhandled throw here is a
    // blank white screen in a release build. `key` is only set once it has mounted.
    if (!navigationState?.key) return;

    const inAuthGroup = segments[0] === '(auth)';

    if (!session && !inAuthGroup) router.replace('/(auth)/login');
    else if (session && inAuthGroup) router.replace('/(tabs)');
  }, [session, isLoading, segments, router, navigationState?.key]);

  // The navigator is rendered unconditionally, always. Returning anything else — even a
  // loading state — means expo-router has nothing to navigate with, so the redirect above
  // throws and `segments` can never change: a permanent blank screen rather than a brief
  // one. Screens that must not run while signed out gate on the session themselves
  // (see useUploadQueue).
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: '#0B0F14' } }}>
      <Stack.Screen name="(auth)" />
      <Stack.Screen name="(tabs)" />
      <Stack.Screen
        name="session/[id]"
        options={{
          headerShown: true,
          title: 'Session',
          headerStyle: { backgroundColor: '#0B0F14' },
          headerTintColor: '#E8EDF3',
        }}
      />
    </Stack>
  );
}

export default function RootLayout() {
  const [ready, setReady] = useState(false);
  const [bootError, setBootError] = useState<string | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;

    void (async () => {
      try {
        // Migrations must land before any screen queries, and orphan recovery must run
        // before the upload queue reads pending rows.
        await getDb();
        await reconcileOrphans();
      } catch (err) {
        setBootError(err instanceof Error ? err.message : 'Failed to open local storage.');
      } finally {
        setReady(true);
      }
    })();
  }, []);

  if (!ready) return <Splash />;

  if (bootError) {
    return (
      <View className="flex-1 items-center justify-center bg-canvas px-8">
        <Text className="mb-2 text-base font-semibold text-danger">ActionClip could not start</Text>
        <Text className="text-center text-sm text-muted">{bootError}</Text>
      </View>
    );
  }

  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        {/* AuthProvider clears the query cache on sign-out, so it sits inside the
            QueryClientProvider. */}
        <AuthProvider>
          <StatusBar style="light" />
          <ProtectedRoutes />
        </AuthProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}
