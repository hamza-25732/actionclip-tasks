import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import '../../global.css';
import { getDb } from '../db/client';
import { reconcileOrphans } from '../lib/audioFiles';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Reads are local SQLite — cheap enough that staleness is the only real cost.
      staleTime: 5_000,
      retry: 1,
    },
  },
});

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

  if (!ready) {
    return (
      <View className="flex-1 items-center justify-center bg-canvas">
        <ActivityIndicator color="#4ADE80" />
      </View>
    );
  }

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
        <StatusBar style="light" />
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: '#0B0F14' } }}>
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
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}
