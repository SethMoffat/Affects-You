import type { User as FirebaseUser } from 'firebase/auth';
import { doc, getDoc, setDoc } from 'firebase/firestore';

import { db } from '@/lib/firebase';

/**
 * Idempotently create the Firestore user document on first sign-in.
 * Client-side so the app works even before backend functions are deployed;
 * security rules only allow the owner to create their own document.
 */
export async function ensureUserDoc(user: FirebaseUser): Promise<void> {
  const ref = doc(db, 'users', user.uid);
  const snap = await getDoc(ref);
  if (snap.exists()) return;

  const now = Date.now();
  await setDoc(ref, {
    uid: user.uid,
    email: user.email ?? 'unknown@example.com',
    ...(user.displayName ? { displayName: user.displayName } : {}),
    ...(user.photoURL ? { photoUrl: user.photoURL } : {}),
    notifications: { push: true, email: true, minSeverity: 'material' },
    gmail: { connected: false, scanStatus: 'never' },
    pushTokens: [],
    onboardingComplete: false,
    createdAt: now,
    updatedAt: now,
  });
}
