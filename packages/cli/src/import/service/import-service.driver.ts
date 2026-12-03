import { jest } from '@jest/globals';
import type { AtlasStaticRegistry } from '@atlas/schema';
import { assertStaticRegistry } from '../../publication/index.js';
import { InMemoryPublicationStorage } from '../../publication/publication-storage/publication-storage.testkit.js';

export class ImportServiceDriver {
  private readonly source = new InMemoryPublicationStorage();
  private readonly target = new InMemoryPublicationStorage();
  private readonly originalFetch = globalThis.fetch;
  private readonly fetch = jest.fn<typeof fetch>(
    async () =>
      new Response(
        new TextDecoder().decode(
          this.target.objects.get('registry.json')?.bytes,
        ),
      ),
  );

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
    fetchRejection: (error: Error) => {
      this.fetch.mockRejectedValueOnce(error);

      return this;
    },
    targetRegistry: (registry: AtlasStaticRegistry) => {
      this.target.seed('registry.json', JSON.stringify(registry));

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
