/**
 * Firebase singletons (modular JS SDK v12).
 *
 * The init guard makes hot reload / Fast Refresh safe: `initializeApp` and
 * `initializeAuth` both throw on double-init, so we reuse the existing app and
 * fall back to `getAuth` when auth was already initialized.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getApp, getApps, initializeApp } from 'firebase/app';
import {
  connectAuthEmulator,
  getAuth,
  // @ts-expect-error -- getReactNativePersistence is in the RN entry point the
  // bundler resolves for firebase/auth but missing from the public web types.
  getReactNativePersistence,
  initializeAuth,
  type Auth,
} from 'firebase/auth';
import { connectFirestoreEmulator, getFirestore } from 'firebase/firestore';
import { connectFunctionsEmulator, getFunctions } from 'firebase/functions';
import { Platform } from 'react-native';

import { env } from '@/lib/env';

const app = getApps().length ? getApp() : initializeApp(env.firebase);

function makeAuth(): Auth {
  if (Platform.OS === 'web') return getAuth(app);
  try {
    // Native: persist the session in AsyncStorage so sign-in survives restarts.
    return initializeAuth(app, {
      persistence: getReactNativePersistence(AsyncStorage),
    });
  } catch {
    // Already initialized (hot reload) — reuse it.
    return getAuth(app);
  }
}

export const auth = makeAuth();
export const db = getFirestore(app);
export const functions = getFunctions(app, 'us-central1');

if (env.useEmulators) {
  connectAuthEmulator(auth, 'http://localhost:9099');
  connectFirestoreEmulator(db, 'localhost', 8080);
  connectFunctionsEmulator(functions, 'localhost', 5001);
}
