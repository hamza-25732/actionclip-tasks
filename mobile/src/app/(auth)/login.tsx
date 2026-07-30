import { useRouter } from 'expo-router';
import AuthForm from '../../components/AuthForm';
import Screen from '../../components/ui/Screen';
import { useAuth } from '../../state/AuthProvider';

export default function LoginScreen() {
  const router = useRouter();
  const { signIn } = useAuth();

  // No navigation on success: the session change is observed in app/_layout.tsx, which
  // performs the redirect. Doing it here as well would race with that.
  return (
    <Screen>
      <AuthForm
        title="ActionClip"
        subtitle="Sign in to sync your recordings and push tasks to GitHub and Notion."
        submitLabel="Sign in"
        onSubmit={signIn}
        footerPrompt="No account yet?"
        footerAction="Create one"
        onFooterPress={() => router.push('/(auth)/signup')}
      />
    </Screen>
  );
}
