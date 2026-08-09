import { normalizeKey } from '@affects-you/shared';
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { useEffect, useState } from 'react';

import { useAuth } from '@/features/auth/auth-context';
import { db } from '@/lib/firebase';

export interface OrgDoc {
  id: string;
  name: string;
  aliases: string[];
  domains: string[];
  countries: string[];
  status: 'active' | 'archived';
  createdAt: number;
  updatedAt: number;
}

export interface ProductDoc {
  id: string;
  orgId: string;
  name: string;
  aliases: string[];
  plans: { id: string; name: string; aliases: string[] }[];
  status: 'active' | 'archived';
  createdAt: number;
  updatedAt: number;
}

export interface SourceDoc {
  id: string;
  orgId: string;
  productId?: string;
  url: string;
  kind: 'pricing' | 'terms' | 'cancellation' | 'billing' | 'features' | 'plans' | 'other';
  label: string;
  status: 'active' | 'paused' | 'failing';
  fetchIntervalHours: number;
  nextFetchAt: number;
  lastFetchAt?: number;
  lastSuccessAt?: number;
  lastChangeAt?: number;
  lastHash?: string;
  failureCount: number;
  lastError?: string;
  createdAt: number;
  updatedAt: number;
}

function useCollection<T extends { id: string }>(path: string | undefined, orderField: string) {
  const { user } = useAuth();
  const [state, setState] = useState<{ key?: string; docs: T[]; settled: boolean }>({
    docs: [],
    settled: false,
  });

  useEffect(() => {
    if (!user || !path) return;
    const key = `${user.uid}:${path}`;
    const q = query(collection(db, path), orderBy(orderField));
    return onSnapshot(
      q,
      (snap) => {
        setState({
          key,
          docs: snap.docs.map((d) => ({ ...(d.data() as Omit<T, 'id'>), id: d.id }) as T),
          settled: true,
        });
      },
      (err) => {
        console.warn(`[registry] subscription error for ${path}`, err);
        setState({ key, docs: [], settled: true });
      },
    );
  }, [user, path, orderField]);

  const valid = user && path && state.key === `${user.uid}:${path}`;
  return { docs: valid ? state.docs : [], loading: Boolean(user && path) && !valid };
}

export function useOrganizations() {
  const { docs, loading } = useCollection<OrgDoc>('organizations', 'name');
  return { organizations: docs, loading };
}

export function useProducts(orgId: string | undefined) {
  const { docs, loading } = useCollection<ProductDoc>(
    orgId ? `organizations/${orgId}/products` : undefined,
    'name',
  );
  return { products: docs, loading };
}

export function useSources(orgId?: string) {
  const { user } = useAuth();
  const [state, setState] = useState<{ key?: string; docs: SourceDoc[]; settled: boolean }>({
    docs: [],
    settled: false,
  });

  useEffect(() => {
    if (!user) return;
    const key = `${user.uid}:${orgId ?? 'all'}`;
    const base = collection(db, 'sources');
    const q = orgId ? query(base, orderBy('label')) : query(base, orderBy('label'));
    return onSnapshot(
      q,
      (snap) => {
        const docs = snap.docs
          .map((d) => ({ ...(d.data() as Omit<SourceDoc, 'id'>), id: d.id }))
          .filter((s) => !orgId || s.orgId === orgId);
        setState({ key, docs, settled: true });
      },
      (err) => {
        console.warn('[registry] sources subscription error', err);
        setState({ key, docs: [], settled: true });
      },
    );
  }, [user, orgId]);

  const valid = user && state.key === `${user.uid}:${orgId ?? 'all'}`;
  return { sources: valid ? state.docs : [], loading: Boolean(user) && !valid };
}

/** Admin write helpers — permitted by rules only for admin-claim tokens. */
export const registryAdmin = {
  async upsertOrganization(org: Partial<OrgDoc> & { name: string }, id?: string) {
    const orgId = id ?? `org_${normalizeKey(org.name).replace(/\s+/g, '_')}`;
    const t = Date.now();
    await setDoc(
      doc(db, 'organizations', orgId),
      {
        name: org.name,
        aliases: org.aliases ?? [],
        domains: org.domains ?? [],
        countries: org.countries ?? [],
        status: org.status ?? 'active',
        ...(id ? {} : { createdAt: t }),
        updatedAt: t,
      },
      { merge: true },
    );
    return orgId;
  },

  async upsertProduct(orgId: string, product: Partial<ProductDoc> & { name: string }, id?: string) {
    const productId = id ?? `prod_${normalizeKey(product.name).replace(/\s+/g, '_')}`;
    const t = Date.now();
    await setDoc(
      doc(db, 'organizations', orgId, 'products', productId),
      {
        orgId,
        name: product.name,
        aliases: product.aliases ?? [],
        plans: product.plans ?? [],
        status: product.status ?? 'active',
        ...(id ? {} : { createdAt: t }),
        updatedAt: t,
      },
      { merge: true },
    );
    return productId;
  },

  async upsertSource(
    source: Partial<SourceDoc> & {
      orgId: string;
      url: string;
      label: string;
      kind: SourceDoc['kind'];
    },
    id?: string,
  ) {
    const sourceId =
      id ?? `src_${normalizeKey(`${source.orgId} ${source.label}`).replace(/\s+/g, '_')}`;
    const t = Date.now();
    await setDoc(
      doc(db, 'sources', sourceId),
      {
        orgId: source.orgId,
        ...(source.productId ? { productId: source.productId } : {}),
        url: source.url,
        kind: source.kind,
        label: source.label,
        status: source.status ?? 'active',
        fetchIntervalHours: source.fetchIntervalHours ?? 24,
        nextFetchAt: source.nextFetchAt ?? 0,
        failureCount: source.failureCount ?? 0,
        ...(id ? {} : { createdAt: t }),
        updatedAt: t,
      },
      { merge: true },
    );
    return sourceId;
  },

  async setSourceStatus(sourceId: string, status: SourceDoc['status']) {
    await updateDoc(doc(db, 'sources', sourceId), { status, updatedAt: Date.now() });
  },

  async deleteSource(sourceId: string) {
    await deleteDoc(doc(db, 'sources', sourceId));
  },
};
