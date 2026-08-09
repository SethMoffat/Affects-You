import { getAuth } from 'firebase-admin/auth';
import { onRequest } from 'firebase-functions/v2/https';
import { defineString } from 'firebase-functions/params';
import { REGISTRY } from '../../../../scripts/registry-data.mjs';
import { REGION } from '../config';
import { audit } from '../lib/audit';
import { COL, db, now } from '../lib/firestore';
import { log } from '../lib/logger';

/**
 * TEMPORARY one-time bootstrap endpoint — guarded by a random token that
 * lives only in the local (gitignored) .env. Used once to seed the registry
 * and grant the first admin, then this file is removed and functions are
 * redeployed. Kept deliberately boring: no user data access.
 */
const BOOTSTRAP_TOKEN = defineString('BOOTSTRAP_TOKEN', { default: '' });

export const bootstrap = onRequest({ region: REGION }, async (req, res) => {
  const token = BOOTSTRAP_TOKEN.value();
  if (!token || req.get('x-bootstrap-token') !== token) {
    res.status(403).json({ error: 'forbidden' });
    return;
  }

  const action = String(req.query.action ?? '');

  if (action === 'seed') {
    const t = now();
    let orgs = 0;
    let products = 0;
    let sources = 0;
    for (const org of REGISTRY) {
      await db.doc(`${COL.organizations}/${org.id}`).set(
        {
          name: org.name,
          aliases: org.aliases,
          domains: org.domains,
          countries: [],
          status: 'active',
          createdAt: t,
          updatedAt: t,
        },
        { merge: true },
      );
      orgs += 1;
      for (const product of org.products) {
        await db.doc(`${COL.products(org.id)}/${product.id}`).set(
          {
            orgId: org.id,
            name: product.name,
            aliases: product.aliases,
            plans: product.plans,
            status: 'active',
            createdAt: t,
            updatedAt: t,
          },
          { merge: true },
        );
        products += 1;
      }
      for (const source of org.sources) {
        await db.doc(`${COL.sources}/${source.id}`).set(
          {
            orgId: org.id,
            ...(source.productId ? { productId: source.productId } : {}),
            url: source.url,
            kind: source.kind,
            label: source.label,
            status: 'active',
            fetchIntervalHours: source.kind === 'pricing' ? 24 : 72,
            nextFetchAt: 0,
            failureCount: 0,
            createdAt: t,
            updatedAt: t,
          },
          { merge: true },
        );
        sources += 1;
      }
    }
    await audit('admin.action', { actor: 'bootstrap', action_detail: 'seed_registry', orgs });
    log.info('registry seeded via bootstrap', { orgs, products, sources });
    res.json({ ok: true, orgs, products, sources });
    return;
  }

  if (action === 'grant-admin') {
    const email = String(req.query.email ?? '');
    if (!email) {
      res.status(400).json({ error: 'email required' });
      return;
    }
    try {
      const user = await getAuth().getUserByEmail(email);
      await getAuth().setCustomUserClaims(user.uid, { admin: true });
      await audit('admin.action', {
        actor: 'bootstrap',
        action_detail: 'grant_admin',
        userId: user.uid,
      });
      res.json({ ok: true, uid: user.uid });
    } catch (err) {
      res.status(404).json({ error: `user not found for ${email}: ${String(err)}` });
    }
    return;
  }

  res.status(400).json({ error: 'unknown action' });
});
