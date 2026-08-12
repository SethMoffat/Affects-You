import { OtaProvider } from './ota';
import type { ChangeDataProvider } from './types';

export type { ChangeDataProvider, ProviderVersion } from './types';

const providers: Record<string, ChangeDataProvider> = {
  ota: new OtaProvider(),
};

/** Test seam: register or replace a provider (e.g. a fixture provider). */
export function registerProvider(provider: ChangeDataProvider): void {
  providers[provider.name] = provider;
}

export function getProvider(name: string): ChangeDataProvider {
  const provider = providers[name];
  if (!provider) throw new Error(`Unknown change-data provider '${name}'.`);
  return provider;
}
