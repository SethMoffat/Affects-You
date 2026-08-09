import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { Screen } from '@/components/ui/screen';
import { TextField } from '@/components/ui/text-field';
import { Spacing } from '@/constants/theme';
import { useAuth } from '@/features/auth/auth-context';
import { friendlyAuthError } from '@/features/auth/use-google-signin';

export default function ResetPasswordScreen() {
  const { resetPassword } = useAuth();
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | undefined>();

  async function submit() {
    if (!email.trim()) {
      setError('Enter the email you signed up with.');
      return;
    }
    setBusy(true);
    setError(undefined);
    try {
      await resetPassword(email);
      setSent(true);
    } catch (err) {
      setError(friendlyAuthError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen scroll={false}>
      <View style={styles.form}>
        <ThemedText type="title">Reset password</ThemedText>

        {sent ? (
          <>
            <ThemedText themeColor="textSecondary">
              If an account exists for {email.trim()}, a reset link is on its way. Check your inbox.
            </ThemedText>
            <Button title="Back to sign in" onPress={() => router.back()} />
          </>
        ) : (
          <>
            <ThemedText themeColor="textSecondary">
              We’ll email you a link to choose a new password.
            </ThemedText>
            <TextField
              label="Email"
              autoCapitalize="none"
              autoComplete="email"
              keyboardType="email-address"
              value={email}
              onChangeText={setEmail}
              placeholder="you@example.com"
              onSubmitEditing={submit}
            />
            {error ? (
              <ThemedText type="small" themeColor="danger">
                {error}
              </ThemedText>
            ) : null}
            <Button title="Send reset link" onPress={submit} loading={busy} />
            <Button title="Back" variant="ghost" onPress={() => router.back()} />
          </>
        )}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  form: { flex: 1, justifyContent: 'center', gap: Spacing.three },
});
