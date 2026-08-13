import * as AppleAuthentication from 'expo-apple-authentication';
import { StyleSheet, useColorScheme } from 'react-native';

import { Radius } from '@/constants/theme';

/**
 * Sign in with Apple button.
 *
 * Uses Apple's own native button rather than a lookalike: App Review requires
 * the official presentation, and the native control handles localization and
 * accessibility for free. Height matches GoogleButton so the two stack evenly.
 */
export function AppleButton({ onPress }: { onPress: () => void; loading?: boolean }) {
  const scheme = useColorScheme();
  return (
    <AppleAuthentication.AppleAuthenticationButton
      buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE}
      buttonStyle={
        scheme === 'dark'
          ? AppleAuthentication.AppleAuthenticationButtonStyle.WHITE
          : AppleAuthentication.AppleAuthenticationButtonStyle.BLACK
      }
      cornerRadius={Radius.lg}
      style={styles.base}
      onPress={onPress}
    />
  );
}

const styles = StyleSheet.create({
  base: { height: 52, width: '100%' },
});
