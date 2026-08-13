import { Link } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { AppleButton } from '@/components/ui/apple-button';
import { Button } from '@/components/ui/button';
import { GoogleButton } from '@/components/ui/google-button';
import { Screen } from '@/components/ui/screen';
import { TextField } from '@/components/ui/text-field';
import { Spacing } from '@/constants/theme';
import { useAuth } from '@/features/auth/auth-context';
import { friendlyAuthError } from '@/features/auth/auth-errors';
import { useAppleSignIn } from '@/features/auth/use-apple-signin';
import { useGoogleSignIn } from '@/features/auth/use-google-signin';

export default function SignUpScreen() {
  const { signUpEmail } = useAuth();
  const google = useGoogleSignIn();
  const apple = useAppleSignIn();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();

  async function submit() {
    if (!email.trim() || !password) {
      setError('Enter an email and choose a password.');
      return;
    }
    setBusy(true);
    setError(undefined);
    try {
      await signUpEmail(name, email, password);
    } catch (err) {
      setError(friendlyAuthError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen scroll={false}>
      <KeyboardAvoidingView
        style={styles.fill}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.form}>
          <ThemedText type="title">Create your account</ThemedText>
          <ThemedText themeColor="textSecondary">
            Affects You watches the rules of the services you use and tells you when something
            important changes.
          </ThemedText>

          {apple.available ? <AppleButton onPress={apple.signIn} loading={apple.busy} /> : null}
          {google.available ? (
            <GoogleButton onPress={google.signIn} loading={google.busy} />
          ) : null}

          <TextField label="Name" value={name} onChangeText={setName} placeholder="Your name" />
          <TextField
            label="Email"
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
            value={email}
            onChangeText={setEmail}
            placeholder="you@example.com"
          />
          <TextField
            label="Password"
            secureTextEntry
            autoComplete="new-password"
            value={password}
            onChangeText={setPassword}
            placeholder="At least 6 characters"
            onSubmitEditing={submit}
          />

          {(error ?? google.error ?? apple.error) ? (
            <ThemedText type="small" themeColor="danger">
              {error ?? google.error ?? apple.error}
            </ThemedText>
          ) : null}

          <Button title="Create account" onPress={submit} loading={busy} />

          <Link href="/sign-in" style={styles.centerLink}>
            <ThemedText type="link">Already have an account? Sign in</ThemedText>
          </Link>
        </View>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, justifyContent: 'center' },
  form: { gap: Spacing.three },
  centerLink: { alignSelf: 'center' },
});
