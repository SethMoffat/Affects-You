import {
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithCredential,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type PropsWithChildren,
} from 'react';
import { Platform } from 'react-native';

import { auth } from '@/lib/firebase';
import { ensureUserDoc } from './ensure-user';

interface AuthContextValue {
  /** undefined = still restoring the session; null = signed out. */
  user: FirebaseUser | null | undefined;
  initializing: boolean;
  signInEmail(email: string, password: string): Promise<void>;
  signUpEmail(name: string, email: string, password: string): Promise<void>;
  resetPassword(email: string): Promise<void>;
  signOutUser(): Promise<void>;
  /** Web only — native goes through useGoogleSignIn (@react-native-google-signin). */
  signInGoogleWeb(): Promise<void>;
  /** Completes a native Google sign-in from an id token. */
  signInGoogleToken(idToken: string): Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: PropsWithChildren) {
  const [user, setUser] = useState<FirebaseUser | null | undefined>(undefined);

  useEffect(() => {
    return onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      if (nextUser) {
        // Fire-and-forget: provisioning must never block rendering.
        ensureUserDoc(nextUser).catch((err) =>
          console.warn('[auth] failed to provision user doc', err),
        );
      }
    });
  }, []);

  const signInEmail = useCallback(async (email: string, password: string) => {
    await signInWithEmailAndPassword(auth, email.trim(), password);
  }, []);

  const signUpEmail = useCallback(async (name: string, email: string, password: string) => {
    const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
    if (name.trim()) {
      await updateProfile(cred.user, { displayName: name.trim() });
    }
    await ensureUserDoc(cred.user);
  }, []);

  const resetPassword = useCallback(async (email: string) => {
    await sendPasswordResetEmail(auth, email.trim());
  }, []);

  const signOutUser = useCallback(async () => {
    await signOut(auth);
  }, []);

  const signInGoogleWeb = useCallback(async () => {
    if (Platform.OS !== 'web') {
      throw new Error('signInGoogleWeb is web-only; use useGoogleSignIn on native.');
    }
    const provider = new GoogleAuthProvider();
    await signInWithPopup(auth, provider);
  }, []);

  const signInGoogleToken = useCallback(async (idToken: string) => {
    const credential = GoogleAuthProvider.credential(idToken);
    await signInWithCredential(auth, credential);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      initializing: user === undefined,
      signInEmail,
      signUpEmail,
      resetPassword,
      signOutUser,
      signInGoogleWeb,
      signInGoogleToken,
    }),
    [
      user,
      signInEmail,
      signUpEmail,
      resetPassword,
      signOutUser,
      signInGoogleWeb,
      signInGoogleToken,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
