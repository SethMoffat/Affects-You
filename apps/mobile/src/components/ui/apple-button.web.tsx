/**
 * Sign in with Apple is iOS-only here, so the web bundle renders nothing and
 * never pulls in the native module. Screens gate on `useAppleSignIn().available`
 * anyway; this keeps the import itself safe.
 */
export function AppleButton(_props: { onPress: () => void; loading?: boolean }) {
  return null;
}
