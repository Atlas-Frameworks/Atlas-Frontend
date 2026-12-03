import { readArtifactoryOptionsFromEnvironment } from '../artifactory-options/artifactory-options.js';
import { ArtifactoryPublicationStorage } from '../artifactory-storage/artifactory-storage.js';
import { S3PublicationStorage } from '../s3-storage/s3-storage.js';
import {
  type StorageScope,
  scopedEnvironmentName,
  scopedFlag,
  selectStorageFromEnvironment,
} from '../storage-environment/storage-environment.js';
import { type CliArguments, CliError } from '../../shared/index.js';
import type {
  AtlasPublicationStorage,
  AtlasPublicationStorageSource,
  PublicationStorageFactories,
} from './types.js';

const DEFAULT_FACTORIES: PublicationStorageFactories = {
  s3: (options) => new S3PublicationStorage(options),
  artifactory: (options) => new ArtifactoryPublicationStorage(options),
};

export async function createPublicationStorage(
  storage?: AtlasPublicationStorageSource,
  args?: CliArguments,
  factories: PublicationStorageFactories = DEFAULT_FACTORIES,
): Promise<AtlasPublicationStorage> {
  return resolvePublicationStorage({ storage, args, factories });
}

export async function createScopedPublicationStorage({
  args,
  scope,
  storage,
}: {
  args: CliArguments;
  scope: StorageScope;
  storage?: AtlasPublicationStorageSource;
}): Promise<AtlasPublicationStorage> {
  return resolvePublicationStorage({
    storage,
    args,
    scope,
    factories: DEFAULT_FACTORIES,
  });
}

async function resolvePublicationStorage({
  storage,
  args,
  scope,
  factories,
}: {
  storage?: AtlasPublicationStorageSource;
  args?: CliArguments;
  scope?: StorageScope;
  factories: PublicationStorageFactories;
}): Promise<AtlasPublicationStorage> {
  const configured =
    storage ?? createStorageFromEnvironment({ args, scope, factories });

  if (!configured) {
    throw new CliError(
      'Publication storage is not configured.',
      notConfiguredHints(scope),
      { code: 'ATLAS_STORAGE_NOT_CONFIGURED' },
    );
  }
  const resolvedStorage =
    typeof configured === 'function' ? await configured() : configured;
  if (!isPublicationStorage(resolvedStorage))
    throw new Error(
      'Publication storage must implement AtlasPublicationStorage.',
    );

  return resolvedStorage;
}

function notConfiguredHints(scope?: StorageScope): string[] {
  const environmentName = (name: string) =>
    scopedEnvironmentName({ name, scope });
  const flagName = (flag: string) => scopedFlag({ flag, scope });

  return [
    `Pass --${flagName('storage')} s3 with --${flagName('bucket')} (or set ${environmentName('ATLAS_S3_BUCKET')}).`,
    `Pass --${flagName('storage')} artifactory (or set ${environmentName('ATLAS_STORAGE')}=artifactory).`,
    'Configure storage in atlas.registry.ts.',
  ];
}

export function isPublicationStorage(
  value: unknown,
): value is AtlasPublicationStorage {
  if (typeof value !== 'object' || value === null) return false;
  const storage = value as Partial<AtlasPublicationStorage>;

  return (
    typeof storage.read === 'function' &&
    typeof storage.readStream === 'function' &&
    typeof storage.inspect === 'function' &&
    (storage.verifiesWrites === undefined ||
      typeof storage.verifiesWrites === 'boolean') &&
    (storage.readWithVersion === undefined ||
      typeof storage.readWithVersion === 'function') &&
    (storage.verifyDelivery === undefined ||
      typeof storage.verifyDelivery === 'function') &&
    typeof storage.list === 'function' &&
    typeof storage.create === 'function' &&
    typeof storage.replace === 'function' &&
    typeof storage.remove === 'function' &&
    typeof storage.acquireLock === 'function'
  );
}

function createStorageFromEnvironment({
  args,
  scope,
  factories,
}: {
  args: CliArguments | undefined;
  scope?: StorageScope;
  factories: PublicationStorageFactories;
}): AtlasPublicationStorage | undefined {
  const selection = selectStorageFromEnvironment(args, scope);

  if (!selection) return undefined;

  if (selection.provider === 'artifactory')
    return factories.artifactory(
      readArtifactoryOptionsFromEnvironment(args, scope),
    );

  return factories.s3(selection.s3Options);
}
