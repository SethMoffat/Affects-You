import type { PolicyKind } from '@affects-you/shared';

/**
 * The seam between Affects You and any change-data source. The policy
 * pipeline speaks ONLY this interface; Open Terms Archive is the first
 * implementation, and our own crawlers or another archive can be added by
 * implementing it and registering under a new provider name — no pipeline,
 * schema, or app changes required.
 */

export interface ProviderVersion {
  /** Provider's stable id for this version (OTA: a git-SHA-like id). */
  versionId: string;
  /** When the provider fetched this version (epoch ms). */
  fetchedAt: number;
  /** Full document text (Markdown or plain text). */
  content: string;
  /** True when this is the provider's first record for the document. */
  isFirstRecord: boolean;
  /** Provider's archived, human-viewable copy of this version, if any. */
  providerUrl?: string;
}

export interface ChangeDataProvider {
  readonly name: string;
  /**
   * Latest version of one policy document, or undefined when the provider
   * does not track it (a permanent condition callers may treat as config
   * drift, unlike thrown errors, which are transient and retried).
   */
  getLatestVersion(
    providerServiceId: string,
    kind: PolicyKind,
  ): Promise<ProviderVersion | undefined>;
  /** Live URL of the policy on the service's own site, if the provider knows it. */
  getPolicySourceUrl(providerServiceId: string, kind: PolicyKind): Promise<string | undefined>;
}
