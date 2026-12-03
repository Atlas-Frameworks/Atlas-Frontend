import type { ArtifactoryOptions } from '../artifactory-storage/artifactory-storage.js';
import {
  type StorageScope,
  optionalStorageValue,
  readPositiveEnvironmentInteger,
  requiredStorageValue,
  scopedEnvironmentName,
  scopedFlag,
} from '../storage-environment/storage-environment.js';
import type { CliArguments } from '../../shared/index.js';

export function readArtifactoryOptionsFromEnvironment(
  args?: CliArguments,
  scope?: StorageScope,
): ArtifactoryOptions {
  const lockResource = optionalStorageValue({
    args,
    flag: 'lock-resource',
    environmentName: 'ATLAS_ARTIFACTORY_LOCK_RESOURCE',
    scope,
  });
  const url = requiredStorageValue({
    args,
    flag: 'storage-api-url',
    environmentName: 'ATLAS_STORAGE_API_URL',
    scope,
  });

  return {
    url,
    repository: requiredStorageValue({
      args,
      flag: 'repository',
      environmentName: 'ATLAS_ARTIFACTORY_REPOSITORY',
      scope,
    }),
    prefix:
      args?.flag(scopedFlag({ flag: 'key-prefix', scope })) ??
      process.env[
        scopedEnvironmentName({ name: 'ATLAS_STORAGE_KEY_PREFIX', scope })
      ] ??
      'atlas',
    accessToken: requiredStorageValue({
      environmentName: 'ATLAS_ARTIFACTORY_ACCESS_TOKEN',
      scope,
    }),
    publicUrl:
      scope === 'source' ? url : resolveArtifactoryPublicUrl(args, scope),
    requestTimeoutMs: readPositiveEnvironmentInteger(
      scopedEnvironmentName({
        name: 'ATLAS_ARTIFACTORY_REQUEST_TIMEOUT_MS',
        scope,
      }),
    ),
    maxBufferedBytes: readPositiveEnvironmentInteger(
      scopedEnvironmentName({
        name: 'ATLAS_ARTIFACTORY_MAX_BUFFERED_BYTES',
        scope,
      }),
    ),
    assertExclusivePublishing: () => {
      if (!lockResource) return;

      if (process.env.ATLAS_PUBLICATION_LOCK !== lockResource) {
        throw new Error(
          `Artifactory writes require the shared external lock "${lockResource}". Run the entire Atlas command inside Jenkins lock(resource: '${lockResource}', variable: 'ATLAS_PUBLICATION_LOCK').`,
        );
      }
    },
  };
}

function resolveArtifactoryPublicUrl(
  args: CliArguments | undefined,
  scope: StorageScope | undefined,
): string {
  if (scope === 'target') {
    return requiredStorageValue({
      args,
      flag: 'registry-url',
      environmentName: 'ATLAS_REGISTRY_URL',
      scope,
    });
  }

  if (args?.command === 'deploy') {
    const target =
      args.flag('target-registry-url') ?? process.env.ATLAS_TARGET_REGISTRY_URL;
    if (target) return target;
  }

  return requiredStorageValue({
    args,
    flag: 'registry-url',
    environmentName: 'ATLAS_REGISTRY_URL',
  });
}
