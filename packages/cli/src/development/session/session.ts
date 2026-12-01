import type {
  AtlasDevelopmentOfferIds,
  AtlasHostManifest,
  AtlasRuntimeOverride,
} from '@atlas/schema';
import { LEASE_LIFETIME_MS } from '../constants.js';
import type { AtlasDevOverrideDocument, DevSessionStore } from '../types.js';
import { createDevSession, createLocalDevCatalog } from './dev-catalog.js';

interface DevSessionEntry {
  override: AtlasRuntimeOverride;
  offerId: string;
  ready: boolean;
  expiresAt: number;
}

interface HostDevSession {
  entries: Map<string, DevSessionEntry>;
  generatedAt: string;
  hostOverride?: AtlasHostManifest;
  hostOfferId?: string;
  hostReady: boolean;
  hostExpiresAt: number;
  previewOrigins: Set<string>;
}

export function createDevSessionStore(
  initial: AtlasDevOverrideDocument,
  overrideUrl: string,
): DevSessionStore {
  const hosts = new Map<string, HostDevSession>();

  const registerUntil = (
    document: AtlasDevOverrideDocument,
    expiresAt: number,
  ): void => {
    const host =
      hosts.get(document.hostId) ?? createHostDevSession(document.generatedAt);
    host.generatedAt = document.generatedAt;

    if (document.hostOverride) {
      const sameSession = host.hostOfferId === document.generatedAt;

      host.hostOverride = document.hostOverride;
      host.hostOfferId = document.generatedAt;
      host.hostReady = sameSession && host.hostReady;
      host.hostExpiresAt = Math.max(
        sameSession ? host.hostExpiresAt : 0,
        expiresAt,
      );
    }

    for (const override of document.overrides) {
      const existing = host.entries.get(override.manifest.id);
      const sameSession = existing?.offerId === document.generatedAt;

      host.entries.set(override.manifest.id, {
        override,
        offerId: document.generatedAt,
        ready: sameSession && existing.ready,
        expiresAt: Math.max(sameSession ? existing.expiresAt : 0, expiresAt),
      });
    }

    if (document.previewUrl)
      host.previewOrigins.add(previewOriginOf(document.previewUrl));

    hosts.set(document.hostId, host);
  };

  const removeExpiredSessions = (): void => {
    const now = Date.now();

    for (const [hostId, host] of hosts) {
      for (const [appId, entry] of host.entries)
        if (entry.expiresAt <= now) host.entries.delete(appId);

      if (host.hostOverride && host.hostExpiresAt <= now) {
        delete host.hostOverride;
        delete host.hostOfferId;
        host.hostReady = false;
      }

      if (host.entries.size === 0 && !host.hostOverride) hosts.delete(hostId);
    }
  };

  const currentDocument = (
    requestedHostId?: string,
  ): AtlasDevOverrideDocument | undefined => {
    removeExpiredSessions();

    const hostId = resolveHostId({ hosts, requestedHostId });
    const host = hostId ? hosts.get(hostId) : undefined;

    if (!hostId || !host) return undefined;

    const overrides = [...host.entries.values()]
      .filter((entry) => entry.ready)
      .map((entry) => entry.override);
    const hostOverride = host.hostReady ? host.hostOverride : undefined;

    if (overrides.length === 0 && !hostOverride) return undefined;

    return {
      schemaVersion: '1',
      hostId,
      overrides,
      generatedAt: host.generatedAt,
      ...(hostOverride ? { hostOverride } : {}),
    };
  };

  const currentOfferIds = (hostId: string): AtlasDevelopmentOfferIds => {
    const host = hosts.get(hostId);

    if (!host) return {};

    const readyEntries = [...host.entries.values()].filter(
      (entry) => entry.ready,
    );

    return Object.fromEntries([
      ...readyEntries.map((entry) => [entry.override.appId, entry.offerId]),
      ...(host.hostReady && host.hostOverride && host.hostOfferId
        ? [[host.hostOverride.id, host.hostOfferId]]
        : []),
    ]);
  };

  const markReady = (appId: string, requestedHostId?: string): void => {
    for (const host of findMatchingHosts({ hosts, appId, requestedHostId })) {
      const entry = host.entries.get(appId);

      if (entry) entry.ready = true;
    }
  };

  registerUntil(initial, Number.POSITIVE_INFINITY);

  return {
    register: (document) =>
      registerUntil(document, Date.now() + LEASE_LIFETIME_MS),
    unregister(appId, requestedHostId) {
      for (const [hostId, host] of hosts) {
        if (requestedHostId && requestedHostId !== hostId) continue;

        host.entries.delete(appId);

        if (host.entries.size === 0 && !host.hostOverride) hosts.delete(hostId);
      }
    },
    unregisterHost(hostId) {
      const host = hosts.get(hostId);

      if (!host) return;

      delete host.hostOverride;
      delete host.hostOfferId;
      host.hostReady = false;

      if (host.entries.size === 0) hosts.delete(hostId);
    },
    markReady,
    markHostReady(hostId) {
      const host = hosts.get(hostId);

      if (host?.hostOverride) host.hostReady = true;
    },
    markDocumentReady(document) {
      if (document.hostOverride) {
        const host = hosts.get(document.hostId);

        if (host) host.hostReady = true;
      }

      for (const override of document.overrides)
        markReady(override.appId, document.hostId);
    },
    document: currentDocument,
    devSession(hostId, publishedCatalog) {
      const document = currentDocument(hostId);

      if (!document) return undefined;

      return createDevSession({
        document,
        catalog: publishedCatalog ?? createLocalDevCatalog(document),
        offerIds: currentOfferIds(document.hostId),
        overrideUrl,
      });
    },
    hasReadySession() {
      return [...hosts.keys()].some(
        (hostId) => currentDocument(hostId) !== undefined,
      );
    },
    previewAllowed(hostId, previewUrl) {
      const resolvedHostId = resolveHostId({ hosts, requestedHostId: hostId });

      if (!resolvedHostId) return false;

      try {
        return (
          hosts
            .get(resolvedHostId)
            ?.previewOrigins.has(previewOriginOf(previewUrl)) ?? false
        );
      } catch {
        return false;
      }
    },
  };
}

function createHostDevSession(generatedAt: string): HostDevSession {
  return {
    entries: new Map<string, DevSessionEntry>(),
    generatedAt,
    hostReady: false,
    hostExpiresAt: 0,
    previewOrigins: new Set<string>(),
  };
}

function findMatchingHosts({
  hosts,
  appId,
  requestedHostId,
}: {
  hosts: Map<string, HostDevSession>;
  appId: string;
  requestedHostId?: string;
}): HostDevSession[] {
  if (requestedHostId) {
    const host = hosts.get(requestedHostId);

    return host ? [host] : [];
  }

  return [...hosts.values()].filter((host) => host.entries.has(appId));
}

function previewOriginOf(value: string): string {
  const url = new URL(value);

  if (url.protocol !== 'http:' && url.protocol !== 'https:')
    throw new Error('Atlas preview URL must use HTTP or HTTPS.');

  return url.origin;
}

function resolveHostId({
  hosts,
  requestedHostId,
}: {
  hosts: Map<string, HostDevSession>;
  requestedHostId?: string;
}): string | undefined {
  if (requestedHostId) return requestedHostId;

  if (hosts.size !== 1) return undefined;

  return hosts.keys().next().value;
}
