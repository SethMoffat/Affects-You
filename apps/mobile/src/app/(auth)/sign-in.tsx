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
import { useTheme } from '@/hooks/use-theme';

export default function SignInScreen() {
  const { signInEmail } = useAuth();
  const google = useGoogleSignIn();
  const apple = useAppleSignIn();
  const theme = useTheme();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();

  async function submit() {
    if (!email.trim() || !password) {
      setError('Enter your email and password.');
      return;
    }
    setBusy(true);
    setError(undefined);
    try {
      await signInEmail(email, password);
      // (auth) layout redirects into the app on success.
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
          <ThemedText type="title">Welcome back</ThemedText>

          {apple.available ? <AppleButton onPress={apple.signIn} loading={apple.busy} /> : null}
          {google.available ? (
            <GoogleButton onPress={google.signIn} loading={google.busy} />
          ) : null}

          <View style={styles.dividerRow}>
            <View style={[styles.divider, { backgroundColor: theme.border }]} />
            <ThemedText type="caption" themeColor="textTertiary">
              OR
            </ThemedText>
            <View style={[styles.divider, { backgroundColor: theme.border }]} />
          </View>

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
            autoComplete="current-password"
            value={password}
            onChangeText={setPassword}
            placeholder="Your password"
            onSubmitEditing={submit}
          />

          {(error ?? google.error ?? apple.error) ? (
            <ThemedText type="small" themeColor="danger">
              {error ?? google.error ?? apple.error}
            </ThemedText>
          ) : null}

          <Button title="Sign in" onPress={submit} loading={busy} />

          <View style={styles.links}>
            <Link href="/reset-password">
              <ThemedText type="link">Forgot password?</ThemedText>
            </Link>
            <Link href="/sign-up">
              <ThemedText type="link">Create an account</ThemedText>
            </Link>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, justifyContent: 'center' },
  form: { gap: Spacing.three },
  dividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  divider: { flex: 1, height: StyleSheet.hairlineWidth },
  links: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: Spacing.one,
  },
});
