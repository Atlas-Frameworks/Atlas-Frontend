import { readArtifactoryOptionsFromEnvironment } from './artifactory-options.js';
import type { StorageScope } from '../storage-environment/storage-environment.js';
import { CliArguments } from '../../shared/index.js';

const ENVIRONMENT_KEYS = [
  ...['', 'SOURCE_', 'TARGET_'].flatMap((scope) => [
    `ATLAS_${scope}STORAGE_API_URL`,
    `ATLAS_${scope}STORAGE_KEY_PREFIX`,
    `ATLAS_${scope}REGISTRY_URL`,
    `ATLAS_${scope}ARTIFACTORY_REPOSITORY`,
    `ATLAS_${scope}ARTIFACTORY_ACCESS_TOKEN`,
    `ATLAS_${scope}ARTIFACTORY_LOCK_RESOURCE`,
    `ATLAS_${scope}ARTIFACTORY_REQUEST_TIMEOUT_MS`,
    `ATLAS_${scope}ARTIFACTORY_MAX_BUFFERED_BYTES`,
  ]),
  'ATLAS_PUBLICATION_LOCK',
];

export class ArtifactoryOptionsDriver {
  private environment: NodeJS.ProcessEnv = {};
  private flags: string[] = [];

  readonly given = {
    environment: (environment: NodeJS.ProcessEnv) => {
      this.environment = environment;

      return this;
    },
    flags: (flags: string[]) => {
      this.flags = flags;

      return this;
    },
  };

  readonly get = {
    options: (scope?: StorageScope) =>
      this.withEnvironment(() =>
        readArtifactoryOptionsFromEnvironment(
          new CliArguments(['import', ...this.flags]),
          scope,
        ),
      ),
  };

  private withEnvironment<T>(action: () => T): T {
    const original = { ...process.env };
    for (const key of ENVIRONMENT_KEYS) delete process.env[key];
    Object.assign(process.env, this.environment);
    try {
      return action();
    } finally {
      for (const key of ENVIRONMENT_KEYS) {
        if (original[key] === undefined) delete process.env[key];
        else process.env[key] = original[key];
      }
    }
  }
}
