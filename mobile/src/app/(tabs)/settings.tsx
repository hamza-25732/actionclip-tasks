import { useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, Text, View } from 'react-native';
import Screen from '../../components/ui/Screen';
import { useIntegrationStatus } from '../../hooks/useActionItems';
import { API_BASE_URL } from '../../lib/api';
import { useAuth } from '../../state/AuthProvider';

type RowProps = {
  name: string;
  configured: boolean;
  detail: string;
};

function IntegrationRow({ name, configured, detail }: RowProps) {
  return (
    <View className="mb-3 rounded-xl border border-line bg-surface px-4 py-3">
      <View className="flex-row items-center justify-between">
        <Text className="text-sm font-semibold text-ink">{name}</Text>
        <View
          className={`rounded-full border px-2 py-0.5 ${
            configured ? 'border-accent/30 bg-accent/15' : 'border-line bg-muted/15'
          }`}
        >
          <Text
            className={`text-[11px] font-semibold uppercase ${
              configured ? 'text-accent' : 'text-muted'
            }`}
          >
            {configured ? '✓ Connected' : 'Not configured'}
          </Text>
        </View>
      </View>
      <Text className="mt-1.5 text-xs leading-4 text-muted">{detail}</Text>
    </View>
  );
}

export default function SettingsScreen() {
  const { data: status, isLoading, error } = useIntegrationStatus();
  const { email, signOut } = useAuth();
  const [signingOut, setSigningOut] = useState(false);

  const confirmSignOut = () => {
    Alert.alert('Sign out?', 'Recordings already on this device stay here.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign out',
        style: 'destructive',
        onPress: () => {
          setSigningOut(true);
          // The session change is observed in app/_layout.tsx, which redirects to login.
          void signOut()
            .catch((err: unknown) =>
              Alert.alert('Could not sign out', err instanceof Error ? err.message : ''),
            )
            .finally(() => setSigningOut(false));
        },
      },
    ]);
  };

  return (
    <Screen>
      <ScrollView contentContainerClassName="px-4 pb-12 pt-4">
        <Text className="text-2xl font-bold text-ink">Settings</Text>
        <Text className="mb-6 mt-0.5 text-sm leading-5 text-muted">
          Integration credentials are configured on the server, not on this device. Nothing
          secret is stored in the app.
        </Text>

        <Text className="mb-3 text-xs font-semibold uppercase tracking-wide text-muted">
          Integrations
        </Text>

        {isLoading ? (
          <View className="flex-row items-center gap-2 py-2">
            <ActivityIndicator size="small" color="#4ADE80" />
            <Text className="text-xs text-muted">Checking server configuration…</Text>
          </View>
        ) : error ? (
          <View className="mb-3 rounded-xl border border-danger/30 bg-danger/10 px-4 py-3">
            <Text className="text-xs leading-4 text-danger">
              Could not reach the backend at {API_BASE_URL}. Pushes will not work until it is
              running.
            </Text>
          </View>
        ) : (
          <>
            <IntegrationRow
              name="GitHub"
              configured={status?.github.configured ?? false}
              detail={
                status?.github.configured
                  ? `Issues are created in ${status.github.repo}.`
                  : 'Set GITHUB_PAT, GITHUB_OWNER, and GITHUB_REPO in the backend environment.'
              }
            />
            <IntegrationRow
              name="Notion"
              configured={status?.notion.configured ?? false}
              detail={
                status?.notion.configured
                  ? 'Tasks are added as rows in the configured database.'
                  : 'Set NOTION_SECRET and NOTION_DATABASE_ID in the backend environment.'
              }
            />
          </>
        )}

        <View className="my-2 h-px bg-line" />

        <Text className="mb-1 mt-4 text-xs font-semibold uppercase tracking-wide text-muted">
          Backend
        </Text>
        <Text className="text-xs text-muted">{API_BASE_URL}</Text>

        <View className="my-2 mt-6 h-px bg-line" />

        <Text className="mb-2 mt-4 text-xs font-semibold uppercase tracking-wide text-muted">
          Account
        </Text>
        <Text className="mb-3 text-sm text-ink">{email ?? 'Not signed in'}</Text>

        <Pressable
          onPress={confirmSignOut}
          disabled={signingOut}
          accessibilityRole="button"
          accessibilityLabel="Sign out"
          accessibilityState={{ disabled: signingOut, busy: signingOut }}
          className={`min-h-11 items-center justify-center rounded-lg border border-danger/30 bg-danger/10 active:opacity-70 ${
            signingOut ? 'opacity-50' : ''
          }`}
        >
          {signingOut ? (
            <ActivityIndicator size="small" color="#F87171" />
          ) : (
            <Text className="text-xs font-semibold text-danger">Sign out</Text>
          )}
        </Pressable>
      </ScrollView>
    </Screen>
  );
}
