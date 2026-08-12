import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { MAX_WATCHED_SERVICES, ServiceSchema, WatchSchema } from '@affects-you/shared';
import { REGION } from '../config';
import { audit } from '../lib/audit';
import { COL, db, now } from '../lib/firestore';
import { log } from '../lib/logger';

/**
 * The ONLY writer of users/{uid}/watches. The free-tier limit and catalog
 * membership are enforced here transactionally; firestore.rules deny direct
 * client writes so the limit cannot be bypassed. The full desired set comes
 * in each call (add/remove/replace are all "send the new list").
 */
export const setWatchedServices = onCall({ region: REGION }, async (request) => {
  const auth = request.auth;
  if (!auth) throw new HttpsError('unauthenticated', 'Sign in first.');

  const raw = request.data?.serviceIds;
  if (!Array.isArray(raw) || raw.some((s) => typeof s !== 'string')) {
    throw new HttpsError('invalid-argument', 'serviceIds must be an array of ids.');
  }
  const serviceIds = [...new Set(raw as string[])];
  if (serviceIds.length > MAX_WATCHED_SERVICES) {
    throw new HttpsError(
      'failed-precondition',
      `The free plan watches up to ${MAX_WATCHED_SERVICES} services.`,
    );
  }

  // Validate catalog membership before touching anything.
  const services = await Promise.all(
    serviceIds.map((id) => db.collection(COL.services).doc(id).get()),
  );
  const named = new Map<string, string>();
  for (const snap of services) {
    const parsed = ServiceSchema.safeParse({ ...snap.data(), id: snap.id });
    if (!snap.exists || !parsed.success || parsed.data.status !== 'active') {
      throw new HttpsError('invalid-argument', `Unknown or unavailable service '${snap.id}'.`);
    }
    named.set(snap.id, parsed.data.name);
  }

  const uid = auth.uid;
  const watchesRef = db.collection(COL.watches(uid));
  const t = now();

  await db.runTransaction(async (txn) => {
    const existing = await txn.get(watchesRef);
    const keep = new Set(serviceIds);
    for (const doc of existing.docs) {
      if (!keep.has(doc.id)) txn.delete(doc.ref);
    }
    const have = new Set(existing.docs.map((d) => d.id));
    for (const serviceId of serviceIds) {
      if (!have.has(serviceId)) {
        txn.set(
          watchesRef.doc(serviceId),
          WatchSchema.parse({
            serviceId,
            userId: uid,
            serviceName: named.get(serviceId)!,
            addedAt: t,
          }),
        );
      }
    }
    txn.set(
      db.collection(COL.users).doc(uid),
      { watchedServiceIds: serviceIds, updatedAt: t },
      { merge: true },
    );
  });

  await audit('watches.updated', { userId: uid, count: serviceIds.length });
  log.info('watches updated', { uid, count: serviceIds.length });
  return { watchedServiceIds: serviceIds };
});
