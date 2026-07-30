import { Stack } from 'expo-router';

/** Redirection into and out of this group is handled centrally in `app/_layout.tsx`. */
export default function AuthLayout() {
  return (
    <Stack
      screenOptions={{ headerShown: false, contentStyle: { backgroundColor: '#0B0F14' } }}
    />
  );
}
