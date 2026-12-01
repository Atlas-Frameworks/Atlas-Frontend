import { skipToken, useQuery } from '@tanstack/react-query';
import { useColumbusState } from '../../../../hooks';
import { versionKey } from '../../../../utils/artifact-version-keys/artifact-version-keys';
import { isDeployedVersionSelection } from '../../../../utils/artifact-version-utils/artifact-version-utils';
import { loadArtifactVersionFromHostTab } from '../../../../utils/host-tabs/host-tabs';
import type {
  ArtifactOverrideOptions,
  OverrideSelection,
} from '../../../../types/artifact';
import type { ArtifactVersion } from '../../../../types/artifact-version';

export interface HostArtifactVersionQueryOptions {
  overrideOptions: ArtifactOverrideOptions | undefined;
  selection: OverrideSelection;
}

export function useHostArtifactVersionQuery({
  overrideOptions,
  selection,
}: HostArtifactVersionQueryOptions) {
  const { columbusState } = useColumbusState();

  return useQuery<ArtifactVersion, Error>({
    queryKey: [
      'host-artifact-version',
      columbusState?.tabId,
      overrideOptions?.deployedArtifactVersion.id,
      selection.type,
      selection.value,
    ],
    queryFn:
      overrideOptions &&
      columbusState &&
      selectionNeedsHostArtifactVersion({ overrideOptions, selection })
        ? () =>
            loadArtifactVersionFromHostTab({
              tabId: columbusState.tabId,
              manifest: artifactVersionFromSelection({
                overrideOptions,
                selection,
              }),
            })
        : skipToken,
  });
}

function selectionNeedsHostArtifactVersion({
  overrideOptions,
  selection,
}: {
  overrideOptions: ArtifactOverrideOptions;
  selection: OverrideSelection;
}): boolean {
  return (
    selection.type !== 'custom' &&
    selection.value !== '' &&
    !isDeployedVersionSelection({
      deployedArtifactVersion: overrideOptions.deployedArtifactVersion,
      selection,
    })
  );
}

function artifactVersionFromSelection({
  overrideOptions: { productionArtifactVersions, prArtifactVersions },
  selection,
}: {
  overrideOptions: ArtifactOverrideOptions;
  selection: OverrideSelection;
}): ArtifactVersion {
  const artifactVersions =
    selection.type === 'production'
      ? productionArtifactVersions
      : prArtifactVersions;
  const artifactVersion = artifactVersions.find(
    (candidate) => versionKey(candidate) === selection.value,
  );
  if (!artifactVersion)
    throw new Error(
      selection.type === 'production'
        ? 'Choose a production version.'
        : 'Choose a PR version.',
    );

  return artifactVersion;
}
