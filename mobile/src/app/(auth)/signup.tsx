import { useRouter } from 'expo-router';
import { useState } from 'react';
import AuthForm from '../../components/AuthForm';
import Screen from '../../components/ui/Screen';
import { useAuth } from '../../state/AuthProvider';

export default function SignUpScreen() {
  const router = useRouter();
  const { signUp } = useAuth();
  const [notice, setNotice] = useState<string | null>(null);

  const handleSignUp = async (email: string, password: string) => {
    const { needsEmailConfirmation } = await signUp(email, password);

    // With email confirmation on (the Supabase default) there is no session yet, so no
    // redirect happens. Say so explicitly — otherwise the screen looks like it did
    // nothing at all.
    if (needsEmailConfirmation) {
      setNotice(
        `Account created. Check ${email.trim()} for a confirmation link, then sign in.`,
      );
    }
  };

  return (
    <Screen>
      <AuthForm
        title="Create account"
        subtitle="Your recordings and tasks are private to your account."
        submitLabel="Sign up"
        onSubmit={handleSignUp}
        footerPrompt="Already have an account?"
        footerAction="Sign in"
        onFooterPress={() => router.replace('/(auth)/login')}
        notice={notice}
      />
    </Screen>
  );
}
