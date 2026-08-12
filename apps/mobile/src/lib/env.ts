/**
 * Typed access to the app's public environment.
 *
 * Every read is a STATIC `process.env.EXPO_PUBLIC_*` property access — Expo's
 * babel plugin inlines these at build time, and dynamic indexing would break
 * that. Missing values degrade gracefully: Firebase falls back to empty
 * strings (the SDK then fails at call time, not import time) and absent
 * Google client ids simply make Google sign-in unavailable.
 */

export const env = {
  firebase: {
    apiKey: process.env.EXPO_PUBLIC_FIREBASE_API_KEY ?? '',
    authDomain: process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN ?? '',
    projectId: process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID ?? '',
    storageBucket: process.env.EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET ?? '',
    messagingSenderId: process.env.EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID ?? '',
    appId: process.env.EXPO_PUBLIC_FIREBASE_APP_ID ?? '',
  },
  google: {
    webClientId: process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID,
    iosClientId: process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID,
    androidClientId: process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID,
  },
  useEmulators: process.env.EXPO_PUBLIC_USE_EMULATORS === '1',
} as const;
