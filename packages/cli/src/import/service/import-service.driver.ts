import { jest } from '@jest/globals';
import type { AtlasStaticRegistry } from '@atlas/schema';
import {
  assertStaticRegistry,
  type AtlasPublicationLease,
} from '../../publication/index.js';
import { InMemoryPublicationStorage } from '../../publication/publication-storage/publication-storage.testkit.js';
import type { AtlasPublicationDeliveryOptions } from '../../publication/publication-storage/types.js';

type VerifyDelivery = (
  paths: readonly string[],
  options?: AtlasPublicationDeliveryOptions,
) => Promise<void>;

type Invalidate = (paths: string[]) => void | Promise<void>;

class TargetPublicationStorage extends InMemoryPublicationStorage {
  verifyDelivery?: VerifyDelivery;

  constructor(private readonly releaseLease: () => Promise<void>) {
    super();
  }

  override async acquireLock(): Promise<AtlasPublicationLease> {
    return {
      assertHeld: async () => undefined,
      release: this.releaseLease,
    };
  }
}

export class ImportServiceDriver {
  private readonly source = new InMemoryPublicationStorage();
  private readonly releaseLease = jest.fn<() => Promise<void>>();
  private readonly target = new TargetPublicationStorage(this.releaseLease);
  private readonly verifyDelivery = jest.fn<VerifyDelivery>();
  private readonly invalidate = jest.fn<Invalidate>();
  private readonly originalFetch = globalThis.fetch;
  private readonly fetch = jest.fn<typeof fetch>();

  constructor() {
    globalThis.fetch = this.fetch;
  }

  readonly given = {
    sourceObject: (path: string, bytes: Uint8Array) => {
      this.source.seed(path, bytes);

      return this;
    },
    sourceRegistry: (registry: AtlasStaticRegistry) => {
      this.source.seed('registry.json', JSON.stringify(registry));

      return this;
    },
    publicRegistry: (registry: AtlasStaticRegistry) => {
      this.fetch.mockResolvedValue(new Response(JSON.stringify(registry)));

      return this;
    },
    fetchRejection: (error: Error) => {
      this.fetch.mockRejectedValueOnce(error);

      return this;
    },
    targetRegistry: (registry: AtlasStaticRegistry) => {
      this.target.seed('registry.json', JSON.stringify(registry));

      return this;
    },
    targetDeliveryChecks: (enabled: boolean) => {
      this.target.verifyDelivery = enabled ? this.verifyDelivery : undefined;

      return this;
    },
  };

  readonly when = {
    fetchRestored: () => {
      globalThis.fetch = this.originalFetch;
    },
  };

  readonly get = {
    source: () => this.source,
    target: () => this.target,
    fetch: () => this.fetch,
    releaseLease: () => this.releaseLease,
    verifyDelivery: () => this.verifyDelivery,
    invalidate: () => this.invalidate,
    targetRegistry: () => {
      const value: unknown = JSON.parse(
        new TextDecoder().decode(
          this.target.objects.get('registry.json')!.bytes,
        ),
      );

      assertStaticRegistry(value);

      return value;
    },
  };
}
