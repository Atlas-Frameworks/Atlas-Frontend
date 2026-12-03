import type {
  S3Options,
  S3PublicationLockMode,
} from '../s3-storage/s3-storage.js';
import type { CliArguments } from '../../shared/index.js';

export type StorageBackendSelection =
  { provider: 'artifactory' } | { provider: 's3'; s3Options: S3Options };

export type StorageScope = 'source' | 'target';

const UNSCOPED_ENVIRONMENT_NAMES = ['ATLAS_PUBLICATION_LOCK'];

export function scopedEnvironmentName({
  name,
  scope,
}: {
  name: string;
  scope?: StorageScope;
}): string {
  if (!scope) return name;

  if (!name.startsWith('ATLAS_')) return name;

  if (UNSCOPED_ENVIRONMENT_NAMES.includes(name)) return name;

  return `ATLAS_${scope.toUpperCase()}_${name.slice('ATLAS_'.length)}`;
}

export function scopedFlag({
  flag,
  scope,
}: {
  flag: string;
  scope?: StorageScope;
}): string {
  return scope ? `${scope}-${flag}` : flag;
}

export function selectStorageFromEnvironment(
  args: CliArguments | undefined,
  scope?: StorageScope,
): StorageBackendSelection | undefined {
  const providerName = scopedEnvironmentName({ name: 'ATLAS_STORAGE', scope });
  const bucketName = scopedEnvironmentName({ name: 'ATLAS_S3_BUCKET', scope });
  const provider =
    args?.flag(scopedFlag({ flag: 'storage', scope })) ??
    process.env[providerName];

  if (provider === 'artifactory') return { provider };
  const bucket =
    args?.flag(scopedFlag({ flag: 'bucket', scope })) ??
    process.env[bucketName];

  if (!provider && !bucket) return undefined;

  if (provider && provider !== 's3')
    throw new Error(
      `Unsupported storage provider "${provider}". Use s3 or artifactory.`,
    );

  if (!bucket)
    throw new Error(`${bucketName} is required when ${providerName}=s3.`);

  return {
    provider: 's3',
    s3Options: readS3OptionsFromEnvironment({ args, bucket, scope }),
  };
}

export function requiredStorageValue(options: {
  args?: CliArguments;
  flag?: string;
  environmentName: string;
  scope?: StorageScope;
}): string {
  const { args, flag, environmentName, scope } = options;
  const name = scopedEnvironmentName({ name: environmentName, scope });
  const flagName = flag ? scopedFlag({ flag, scope }) : undefined;
  const value =
    (flagName ? args?.flag(flagName) : undefined) ?? process.env[name];
  if (!value?.trim()) {
    throw new Error(
      `${name}${flagName ? ` (or --${flagName})` : ''} is required for Artifactory storage.`,
    );
  }

  return value;
}

export function optionalStorageValue(options: {
  args?: CliArguments;
  flag?: string;
  environmentName: string;
  scope?: StorageScope;
}): string | undefined {
  const { args, flag, environmentName, scope } = options;
  const flagName = flag ? scopedFlag({ flag, scope }) : undefined;
  const value =
    (flagName ? args?.flag(flagName) : undefined) ??
    process.env[scopedEnvironmentName({ name: environmentName, scope })];

  return value?.trim() || undefined;
}

export const DEFAULT_PARALLEL_UPLOADS = 16;

export function resolveParallelUploads(args?: CliArguments): number {
  const flag = args?.flag('parallel-uploads');
  const value = flag ?? process.env.ATLAS_PARALLEL_UPLOADS;

  if (value === undefined) return DEFAULT_PARALLEL_UPLOADS;

  const number = Number(value);

  if (!/^\d+$/.test(value) || !Number.isSafeInteger(number) || number <= 0) {
    throw new Error(
      `${flag === undefined ? 'ATLAS_PARALLEL_UPLOADS' : '--parallel-uploads'} must be a positive integer.`,
    );
  }

  return number;
}

export function readPositiveEnvironmentInteger(
  name: string,
): number | undefined {
  const value = process.env[name];

  if (value === undefined) return undefined;
  const number = Number(value);

  if (!/^\d+$/.test(value) || !Number.isSafeInteger(number) || number <= 0) {
    throw new Error(`${name} must be a positive safe integer.`);
  }

  return number;
}

function readS3OptionsFromEnvironment({
  args,
  bucket,
  scope,
}: {
  args: CliArguments | undefined;
  bucket: string;
  scope?: StorageScope;
}): S3Options {
  const environmentName = (name: string) =>
    scopedEnvironmentName({ name, scope });
  const flagName = (flag: string) => scopedFlag({ flag, scope });
  const accessKeyIdName = environmentName('ATLAS_STORAGE_ACCESS_KEY_ID');
  const secretAccessKeyName = environmentName(
    'ATLAS_STORAGE_SECRET_ACCESS_KEY',
  );
  const sessionToken =
    process.env[environmentName('ATLAS_STORAGE_SESSION_TOKEN')];
  const accessKeyId = process.env[accessKeyIdName];
  const secretAccessKey = process.env[secretAccessKeyName];

  if (Boolean(accessKeyId) !== Boolean(secretAccessKey)) {
    throw new Error(
      `${accessKeyIdName} and ${secretAccessKeyName} must be set together.`,
    );
  }
  const endpoint =
    args?.flag(flagName('storage-api-url')) ??
    process.env[environmentName('ATLAS_STORAGE_API_URL')];
  const prefix =
    args?.flag(flagName('key-prefix')) ??
    process.env[environmentName('ATLAS_STORAGE_KEY_PREFIX')];

  return {
    bucket,
    ...(endpoint ? { endpoint } : {}),
    ...(prefix ? { prefix } : {}),
    region:
      args?.flag(flagName('region')) ??
      process.env[environmentName('ATLAS_S3_REGION')] ??
      process.env.AWS_REGION ??
      process.env.AWS_DEFAULT_REGION ??
      'us-east-1',
    forcePathStyle: readEnvironmentBoolean(
      environmentName('ATLAS_S3_FORCE_PATH_STYLE'),
    ),
    lockMode: readEnvironmentS3LockMode(environmentName('ATLAS_S3_LOCK_MODE')),
    ...(accessKeyId && secretAccessKey
      ? {
          accessKeyId,
          secretAccessKey,
          ...(sessionToken ? { sessionToken } : {}),
        }
      : {}),
  };
}

function readEnvironmentBoolean(name: string): boolean | undefined {
  const value = process.env[name];

  if (value === undefined) return undefined;

  if (value === 'true') return true;

  if (value === 'false') return false;
  throw new Error(`${name} must be "true" or "false".`);
}

function readEnvironmentS3LockMode(name: string): S3PublicationLockMode {
  const value = process.env[name];

  if (value === undefined || value === 's3') return 's3';

  if (value === 'external') return 'external';
  throw new Error(`${name} must be "s3" or "external".`);
}
