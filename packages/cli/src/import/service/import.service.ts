import type {
  AtlasArtifactKind,
  AtlasManifestDescriptor,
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

interface CommitOptions {
  storage: AtlasPublicationStorage;
  files: PublicationFiles;
  selected: SelectedRelease;
  config: AtlasRegistryConfig | undefined;
  concurrency: number;
  uploaded: Set<string>;
  manifest: ReleaseFiles['manifest'];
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
    const uploaded = new Set<string>();

    return withExponentialRetry(
      () => this.runOnce({ artifactIdentifier, config, uploaded }),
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
    uploaded,
  }: {
    artifactIdentifier: string;
    config: AtlasRegistryConfig | undefined;
    uploaded: Set<string>;
  }): Promise<AtlasImportResult> {
    const selector = requireFlag(this.args, 'version');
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
    const existing = findTargetRelease(state.registry, selected);

    if (existing && existing.digest !== selected.descriptor.digest)
      throw new CliError(
        `Immutable release ${selected.artifactId}@${selected.version} already exists in the target with a different digest.`,
        'Publish a new version instead of re-importing this one.',
        { code: 'ATLAS_IMPORT_DIGEST_CONFLICT' },
      );

    const result = {
      artifactId: selected.artifactId,
      version: selected.version,
      imported: false,
      dryRun,
    };

    if (existing)
      return {
        ...result,
        registryRevision: state.registry!.revision,
      };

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

      return this.commit(lease, {
        storage: target,
        files: release.files,
        manifest: release.manifest,
        selected,
        config,
        concurrency,
        uploaded,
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

  private async commit(
    lease: AtlasPublicationLease,
    options: CommitOptions,
  ): Promise<AtlasStaticRegistry> {
    const { storage, files, manifest, selected, config, concurrency } = options;
    const paths = [...files.payloads, files.manifest].map(({ path }) => path);

    await uploadAndVerify({
      storage,
      files,
      concurrency,
      lease,
      progress: this.progress,
      uploaded: options.uploaded,
    });

    if (storage.verifyDelivery) {
      this.progress.start('Checking public delivery');
      await config?.invalidate?.(paths);
      await verifyDeliveryWhileHeld({ storage, lease, paths, concurrency });
      this.progress.succeed('Public URLs serve the release');
    }

    const state = await readRegistryState(storage);
    const mutation = publishArtifact(
      state.registry,
      manifest,
      selected.descriptor,
    );

    this.progress.start('Updating registry');

    if (mutation.changed)
      await writeRegistry({
        storage,
        lease,
        registry: mutation.registry,
        versionToken: state.versionToken,
      });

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

function findTargetRelease(
  registry: AtlasStaticRegistry | undefined,
  selected: SelectedRelease,
): AtlasManifestDescriptor | undefined {
  const collection = selected.kind === 'app' ? registry?.apps : registry?.hosts;

  return collection?.[selected.artifactId]?.releases[selected.version];
}

function requireFlag(args: CliArguments, name: string): string {
  const value = args.flag(name);

  if (!value || value === 'true') throw new Error(`--${name} is required.`);

  return value;
}
