import type {
  AtlasArtifactKind,
  AtlasManifestDescriptor,
  AtlasPublishedArtifactManifest,
  AtlasStaticRegistry,
} from '@atlas/schema';
import {
  createScopedPublicationStorage,
  publishArtifact,
  readRegistry,
  readRegistryState,
  REGISTRY_PATH,
  resolveParallelUploads,
  resolveRegistryArtifact,
  resolveTargetRegistryRoot,
  uploadAndVerify,
  verifyDeliveryWhileHeld,
  verifyPublicRegistry,
  withPublicationLease,
  writeRegistry,
  type AtlasPublicationLease,
  type AtlasPublicationStorage,
  type AtlasRegistryConfig,
  type PublicationFiles,
} from '../../publication/index.js';
import {
  CliArguments,
  CliError,
  formatDuration,
  silentProgress,
  withExponentialRetry,
  type AtlasProgressReporter,
} from '../../shared/index.js';
import {
  readReleaseFiles,
  type ReleaseFiles,
} from '../release-files/release-files.js';
import type { AtlasImportResult } from '../types.js';

interface ImportStorages {
  source?: AtlasPublicationStorage;
  target?: AtlasPublicationStorage;
}

interface SelectedRelease {
  kind: AtlasArtifactKind;
  artifactId: string;
  version: string;
  descriptor: AtlasManifestDescriptor;
}

interface ImportRunState {
  uploaded: Set<string>;
  committed: boolean;
}

interface CommitOptions {
  lease: AtlasPublicationLease;
  storage: AtlasPublicationStorage;
  files: PublicationFiles;
  selected: SelectedRelease;
  config: AtlasRegistryConfig | undefined;
  concurrency: number;
  run: ImportRunState;
  manifest: AtlasPublishedArtifactManifest;
}

export class AtlasImportService {
  constructor(
    private readonly args: CliArguments,
    private readonly progress: AtlasProgressReporter = silentProgress,
    private readonly storages: ImportStorages = {},
  ) {}

  run(
    artifactIdentifier: string,
    config?: AtlasRegistryConfig,
  ): Promise<AtlasImportResult> {
    const run: ImportRunState = {
      uploaded: new Set<string>(),
      committed: false,
    };

    return withExponentialRetry(
      () => this.runOnce({ artifactIdentifier, config, run }),
      {
        onRetry: (attempt, delayMs) =>
          this.progress.warn(
            `Storage request failed temporarily. Retrying in ${formatDuration(delayMs)} (attempt ${attempt + 1}).`,
          ),
      },
    );
  }

  private async runOnce({
    artifactIdentifier,
    config,
    run,
  }: {
    artifactIdentifier: string;
    config: AtlasRegistryConfig | undefined;
    run: ImportRunState;
  }): Promise<AtlasImportResult> {
    const selector = requireFlag({ args: this.args, name: 'version' });
    const root = config?.verifyRegistry
      ? undefined
      : resolveTargetRegistryRoot(this.args);
    const concurrency = resolveParallelUploads(this.args);
    const dryRun = this.args.hasFlag('dry-run');

    this.progress.start('Reading source registry');
    const source =
      this.storages.source ??
      (await createScopedPublicationStorage({
        args: this.args,
        scope: 'source',
      }));
    const target =
      this.storages.target ??
      (await createScopedPublicationStorage({
        args: this.args,
        scope: 'target',
        storage: config?.storage,
      }));
    const selected = await selectRelease({
      registry: await readRegistry(source),
      identifier: artifactIdentifier,
      selector,
    });
    const release = await readReleaseFiles({
      storage: source,
      descriptor: selected.descriptor,
      concurrency,
    });
    this.progress.succeed(
      `Selected ${artifactIdentifier} version ${selected.version}`,
    );

    const state = await readRegistryState(target);
    const existing = findTargetRelease({ registry: state.registry, selected });

    assertNoDigestConflict({ existing, selected });

    const result = {
      artifactId: selected.artifactId,
      version: selected.version,
      imported: false,
      dryRun,
    };

    if (existing && !run.committed)
      return { ...result, registryRevision: state.registry!.revision };

    if (dryRun)
      return {
        ...result,
        registryRevision: publishArtifact(
          state.registry,
          release.manifest,
          selected.descriptor,
        ).registryRevision,
      };

    this.progress.start('Waiting for publish lock');
    const registry = await withPublicationLease(target, async (lease) => {
      this.progress.succeed('Acquired publish lock');

      return this.commit({
        lease,
        storage: target,
        files: release.files,
        manifest: release.manifest,
        selected,
        config,
        concurrency,
        run,
      });
    });

    this.progress.start('Checking public registry');
    await verifyPublicRegistry({
      args: this.args,
      config,
      expected: registry,
      ...(root ? { root } : {}),
    });
    this.progress.succeed('Public registry serves the new revision');

    return { ...result, imported: true, registryRevision: registry.revision };
  }

  private async commit(options: CommitOptions): Promise<AtlasStaticRegistry> {
    const { lease, storage, files, manifest, selected, config, concurrency } =
      options;
    const paths = [...files.payloads, files.manifest].map(({ path }) => path);
    const state = await readRegistryState(storage);

    assertNoDigestConflict({
      existing: findTargetRelease({ registry: state.registry, selected }),
      selected,
    });
    const mutation = publishArtifact(
      state.registry,
      manifest,
      selected.descriptor,
    );

    await uploadAndVerify({
      storage,
      files,
      concurrency,
      lease,
      progress: this.progress,
      uploaded: options.run.uploaded,
    });

    if (storage.verifyDelivery) {
      this.progress.start('Checking public delivery');
      await config?.invalidate?.(paths);
      await verifyDeliveryWhileHeld({ storage, lease, paths, concurrency });
      this.progress.succeed('Public URLs serve the release');
    }

    this.progress.start('Updating registry');

    if (mutation.changed) {
      await writeRegistry({
        storage,
        lease,
        registry: mutation.registry,
        versionToken: state.versionToken,
      });
      options.run.committed = true;
    }

    if (storage.verifyDelivery) {
      await config?.invalidate?.([REGISTRY_PATH]);
      await verifyDeliveryWhileHeld({ storage, lease, paths: [REGISTRY_PATH] });
    } else if (mutation.changed) {
      await config?.invalidate?.([REGISTRY_PATH]);
    }

    this.progress.succeed(
      mutation.changed
        ? `Registry now lists version ${selected.version}`
        : `Registry already lists version ${selected.version}`,
    );

    return mutation.registry;
  }
}

async function selectRelease({
  registry,
  identifier,
  selector,
}: {
  registry: AtlasStaticRegistry | undefined;
  identifier: string;
  selector: string;
}): Promise<SelectedRelease> {
  if (!registry)
    throw new CliError(
      'Source registry.json is missing.',
      'Check the source storage settings.',
      { code: 'ATLAS_IMPORT_SOURCE_REGISTRY_MISSING' },
    );

  const { kind, artifact } = resolveRegistryArtifact(registry, identifier);
  const version = selector === 'latest' ? artifact.latest : selector;
  const descriptor = version ? artifact.releases[version] : undefined;

  if (!version || !descriptor)
    throw new CliError(
      `Atlas selector "${selector}" is neither a published release nor latest for "${identifier}".`,
      'Pass a published release version or latest to --version.',
      { code: 'ATLAS_IMPORT_SELECTOR_INVALID' },
    );

  return { kind, artifactId: artifact.id, version, descriptor };
}

function assertNoDigestConflict({
  existing,
  selected,
}: {
  existing: AtlasManifestDescriptor | undefined;
  selected: SelectedRelease;
}): void {
  if (existing && existing.digest !== selected.descriptor.digest)
    throw new CliError(
      `Immutable release ${selected.artifactId}@${selected.version} already exists in the target with a different digest.`,
      'Publish a new version instead of re-importing this one.',
      { code: 'ATLAS_IMPORT_DIGEST_CONFLICT' },
    );
}

function findTargetRelease({
  registry,
  selected,
}: {
  registry: AtlasStaticRegistry | undefined;
  selected: SelectedRelease;
}): AtlasManifestDescriptor | undefined {
  const collection = selected.kind === 'app' ? registry?.apps : registry?.hosts;

  return collection?.[selected.artifactId]?.releases[selected.version];
}

function requireFlag({
  args,
  name,
}: {
  args: CliArguments;
  name: string;
}): string {
  const value = args.flag(name);

  if (!value || value === 'true') throw new Error(`--${name} is required.`);

  return value;
}
