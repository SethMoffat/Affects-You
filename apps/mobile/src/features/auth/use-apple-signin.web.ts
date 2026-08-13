/**
 * Sign in with Apple is iOS-only in this app. Apple's web flow requires a
 * Services ID and a private key registered with Firebase, which we haven't
 * configured — so the web build reports it unavailable and the button never
 * renders. Public shape matches the native module's.
 */
export function useAppleSignIn() {
  return {
    signIn: async () => {},
    busy: false,
    error: undefined as string | undefined,
    available: false,
  };
}
