import {
  optionalStorageValue,
  readPositiveEnvironmentInteger,
  requiredStorageValue,
  resolveParallelUploads,
  selectStorageFromEnvironment,
  type StorageScope,
} from './storage-environment.js';
import { CliArguments } from '../../shared/index.js';

const SCOPED_ENVIRONMENT_SUFFIXES = [
  'STORAGE',
  'S3_BUCKET',
  'STORAGE_API_URL',
  'STORAGE_KEY_PREFIX',
  'S3_REGION',
  'S3_FORCE_PATH_STYLE',
  'S3_LOCK_MODE',
  'STORAGE_ACCESS_KEY_ID',
  'STORAGE_SECRET_ACCESS_KEY',
  'STORAGE_SESSION_TOKEN',
];

const ENVIRONMENT_KEYS = [
  ...['SOURCE', 'TARGET'].flatMap((scope) =>
    SCOPED_ENVIRONMENT_SUFFIXES.map((suffix) => `ATLAS_${scope}_${suffix}`),
  ),
  'ATLAS_STORAGE',
  'ATLAS_S3_BUCKET',
  'ATLAS_STORAGE_API_URL',
  'ATLAS_STORAGE_KEY_PREFIX',
  'ATLAS_S3_REGION',
  'AWS_REGION',
  'AWS_DEFAULT_REGION',
  'ATLAS_S3_FORCE_PATH_STYLE',
  'ATLAS_S3_LOCK_MODE',
  'ATLAS_STORAGE_ACCESS_KEY_ID',
  'ATLAS_STORAGE_SECRET_ACCESS_KEY',
  'ATLAS_STORAGE_SESSION_TOKEN',
  'ATLAS_PARALLEL_UPLOADS',
  'ATLAS_TEST_LIMIT',
  'ATLAS_TEST_REQUIRED',
  'ATLAS_TEST_OPTIONAL',
];

export class StorageEnvironmentDriver {
  private flags: string[] = [];
  private environment: NodeJS.ProcessEnv = {};

  readonly given = {
    flags: (flags: string[]) => {
      this.flags = flags;

      return this;
    },
    environment: (environment: NodeJS.ProcessEnv) => {
      this.environment = environment;

      return this;
    },
  };

  readonly get = {
    selection: (scope?: StorageScope) =>
      this.withEnvironment(() =>
        selectStorageFromEnvironment(
          new CliArguments(['publish', 'x', ...this.flags]),
          scope,
        ),
      ),
    requiredValue: (flag: string | undefined, environmentName: string) =>
      this.withEnvironment(() =>
        requiredStorageValue({
          args: new CliArguments(['publish', 'x', ...this.flags]),
          flag,
          environmentName,
        }),
      ),
    optionalValue: (flag: string | undefined, environmentName: string) =>
      this.withEnvironment(() =>
        optionalStorageValue({
          args: new CliArguments(['publish', 'x', ...this.flags]),
          flag,
          environmentName,
        }),
      ),
    concurrency: () =>
      this.withEnvironment(() =>
        resolveParallelUploads(
          new CliArguments(['publish', 'x', ...this.flags]),
        ),
      ),
    positiveInteger: (name: string) =>
      this.withEnvironment(() => readPositiveEnvironmentInteger(name)),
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
