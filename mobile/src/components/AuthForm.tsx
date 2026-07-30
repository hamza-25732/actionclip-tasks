import { useState } from 'react';
import { ActivityIndicator, Pressable, Text, TextInput, View } from 'react-native';

type Props = {
  title: string;
  subtitle: string;
  submitLabel: string;
  /** Rejects with a message suitable for display. */
  onSubmit: (email: string, password: string) => Promise<void>;
  footerPrompt: string;
  footerAction: string;
  onFooterPress: () => void;
  /** Shown above the form after a successful action that needs no navigation. */
  notice?: string | null;
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD_LENGTH = 6;

export default function AuthForm({
  title,
  subtitle,
  submitLabel,
  onSubmit,
  footerPrompt,
  footerAction,
  onFooterPress,
  notice = null,
}: Props) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Validated locally so an obvious typo does not cost a network round trip.
  const emailValid = EMAIL_PATTERN.test(email.trim());
  const passwordValid = password.length >= MIN_PASSWORD_LENGTH;
  const canSubmit = emailValid && passwordValid && !busy;

  const handleSubmit = async () => {
    if (!canSubmit) return;
    setBusy(true);
    setError(null);
    try {
      await onSubmit(email, password);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View className="flex-1 justify-center px-6">
      <Text className="text-3xl font-bold text-ink">{title}</Text>
      <Text className="mb-8 mt-1 text-sm leading-5 text-muted">{subtitle}</Text>

      {notice ? (
        <View className="mb-4 rounded-xl border border-accent/30 bg-accent/10 px-4 py-3">
          <Text className="text-xs leading-4 text-accent">{notice}</Text>
        </View>
      ) : null}

      <Text className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted">
        Email
      </Text>
      <TextInput
        value={email}
        onChangeText={(next) => {
          setEmail(next);
          setError(null);
        }}
        placeholder="you@example.com"
        placeholderTextColor="#8A98A8"
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="email"
        keyboardType="email-address"
        editable={!busy}
        accessibilityLabel="Email address"
        className="mb-4 min-h-12 rounded-lg border border-line bg-surface px-3 text-[15px] text-ink"
      />

      <Text className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted">
        Password
      </Text>
      <TextInput
        value={password}
        onChangeText={(next) => {
          setPassword(next);
          setError(null);
        }}
        placeholder={`At least ${MIN_PASSWORD_LENGTH} characters`}
        placeholderTextColor="#8A98A8"
        autoCapitalize="none"
        autoCorrect={false}
        secureTextEntry
        editable={!busy}
        accessibilityLabel="Password"
        onSubmitEditing={() => void handleSubmit()}
        returnKeyType="go"
        className="min-h-12 rounded-lg border border-line bg-surface px-3 text-[15px] text-ink"
      />

      {error ? (
        <View className="mt-4 rounded-xl border border-danger/30 bg-danger/10 px-4 py-3">
          <Text accessibilityRole="alert" className="text-xs leading-4 text-danger">
            {error}
          </Text>
        </View>
      ) : null}

      <Pressable
        onPress={() => void handleSubmit()}
        disabled={!canSubmit}
        accessibilityRole="button"
        accessibilityLabel={submitLabel}
        accessibilityState={{ disabled: !canSubmit, busy }}
        className={`mt-6 min-h-12 items-center justify-center rounded-xl bg-accent active:opacity-80 ${
          canSubmit ? '' : 'opacity-40'
        }`}
      >
        {busy ? (
          <ActivityIndicator color="#062A14" />
        ) : (
          <Text className="text-base font-bold text-accent-ink">{submitLabel}</Text>
        )}
      </Pressable>

      <View className="mt-6 flex-row items-center justify-center gap-1">
        <Text className="text-sm text-muted">{footerPrompt}</Text>
        <Pressable
          onPress={onFooterPress}
          disabled={busy}
          accessibilityRole="link"
          accessibilityLabel={footerAction}
          className="min-h-11 justify-center px-1"
        >
          <Text className="text-sm font-semibold text-accent">{footerAction}</Text>
        </Pressable>
      </View>
    </View>
  );
}
