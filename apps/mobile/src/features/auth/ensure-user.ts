import type { User as FirebaseUser } from 'firebase/auth';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';

import { db, functions } from '@/lib/firebase';

/**
 * Idempotently create the Firestore user document on first sign-in.
 * Client-side so the app works even before backend functions are deployed;
 * security rules only allow the owner to create their own document, and pin
 * the email field to the auth token's email.
 */
export async function ensureUserDoc(user: FirebaseUser): Promise<void> {
  const ref = doc(db, 'users', user.uid);
  const snap = await getDoc(ref);
  if (snap.exists()) return;

  if (!user.email) {
    // No email on the auth token (rare): the create rule pins email to the
    // token, so provision through the backend callable instead.
    await httpsCallable(functions, 'ensureUser')({});
    return;
  }

  const now = Date.now();
  await setDoc(ref, {
    uid: user.uid,
    email: user.email,
    ...(user.displayName ? { displayName: user.displayName } : {}),
    ...(user.photoURL ? { photoUrl: user.photoURL } : {}),
    notifications: { push: true, email: true },
    gmail: { connected: false, scanStatus: 'never' },
    pushTokens: [],
    watchedServiceIds: [],
    onboardingComplete: false,
    createdAt: now,
    updatedAt: now,
  });
}
