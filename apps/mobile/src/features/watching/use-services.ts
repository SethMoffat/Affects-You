import type { Service } from '@affects-you/shared';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { useEffect, useMemo, useState } from 'react';

import { db } from '@/lib/firebase';

interface ServicesState {
  services: Service[];
  settled: boolean;
}

/**
 * Live supported-services catalog. The whole catalog is signed-in-readable;
 * the query filters to status == 'active' (hidden services never show in
 * pickers), and sorting happens client-side to avoid needing a composite
 * (status, name) index.
 */
export function useServices(): {
  /** Active catalog services, sorted by name. */
  services: Service[];
  /** Lookup by service id (doc id). */
  servicesById: Map<string, Service>;
  loading: boolean;
} {
  const [state, setState] = useState<ServicesState>({ services: [], settled: false });

  useEffect(() => {
    const q = query(collection(db, 'services'), where('status', '==', 'active'));
    return onSnapshot(
      q,
      (snap) => {
        const services = snap.docs
          .map((d) => ({ ...(d.data() as Service), id: d.id }))
          .sort((a, b) => a.name.localeCompare(b.name));
        setState({ services, settled: true });
      },
      (err) => {
        console.warn('[services] subscription error', err);
        setState({ services: [], settled: true });
      },
    );
  }, []);

  const servicesById = useMemo(
    () => new Map(state.services.map((service) => [service.id, service])),
    [state.services],
  );

  return { services: state.services, servicesById, loading: !state.settled };
}
