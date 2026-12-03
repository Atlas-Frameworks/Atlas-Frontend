import {
  assertPublishedArtifactManifest,
  ATLAS_IMMUTABLE_CACHE_CONTROL,
  type AtlasArtifactKind,
  type AtlasManifestDescriptor,
  type AtlasPublishedArtifactManifest,
} from '@atlas/schema';
import type {
  AtlasPublicationStorage,
  PublicationFile,
} from '../../publication/index.js';
import {
  computeSha256Digest,
  forEachConcurrently,
} from '../../shared/index.js';

const MANIFEST_SUFFIX = '/manifest.json';

export interface ReleaseManifest {
  manifest: AtlasPublishedArtifactManifest;
  file: PublicationFile;
}

export async function readReleaseManifest(options: {
  storage: AtlasPublicationStorage;
  descriptor: AtlasManifestDescriptor;
  kind: AtlasArtifactKind;
  artifactId: string;
  version: string;
}): Promise<ReleaseManifest> {
  const { storage, descriptor, kind, artifactId, version } = options;

  if (!descriptor.path.endsWith(MANIFEST_SUFFIX)) {
    throw new Error(
      `Atlas artifact descriptor ${descriptor.path} must end with /manifest.json.`,
    );
  }

  const manifestBytes = await storage.read(descriptor.path);

  if (!manifestBytes) {
    throw new Error(
      `Atlas artifact descriptor ${descriptor.path} is missing from the source registry.`,
    );
  }

  if (
    manifestBytes.byteLength !== descriptor.size ||
    computeSha256Digest(manifestBytes) !== descriptor.digest
  ) {
    throw new Error(
      `Atlas artifact descriptor ${descriptor.path} failed integrity verification.`,
    );
  }

  const parsed: unknown = JSON.parse(new TextDecoder().decode(manifestBytes));

  assertPublishedArtifactManifest(parsed);

  if (parsed.preview) {
    throw new Error(
      `Atlas import copies releases only; ${descriptor.path} is a preview.`,
    );
  }

  if (
    parsed.id !== artifactId ||
    parsed.kind !== `${kind}-artifact` ||
    parsed.release?.version !== version
  ) {
    throw new Error(
      `Atlas artifact descriptor ${descriptor.path} does not match ${artifactId}@${version}.`,
    );
  }

  return {
    manifest: parsed,
    file: {
      path: descriptor.path,
      bytes: manifestBytes,
      metadata: {
        cacheControl: ATLAS_IMMUTABLE_CACHE_CONTROL,
        contentType: 'application/json',
      },
    },
  };
}

export async function readReleasePayloads(options: {
  storage: AtlasPublicationStorage;
  descriptor: AtlasManifestDescriptor;
  manifest: AtlasPublishedArtifactManifest;
  concurrency: number;
}): Promise<PublicationFile[]> {
  const { storage, descriptor, manifest, concurrency } = options;
  const prefix = descriptor.path.slice(0, -MANIFEST_SUFFIX.length);
  const payloadsByPath = new Map<string, PublicationFile>();

  await forEachConcurrently({
    items: manifest.files,
    concurrency,
    operation: async (file) => {
      const path = `${prefix}/${file.path}`;
      const bytes = await storage.read(path);

      if (!bytes) {
        throw new Error(
          `Atlas release file ${path} is missing from the source registry.`,
        );
      }

      if (
        bytes.byteLength !== file.size ||
        computeSha256Digest(bytes) !== file.digest
      ) {
        throw new Error(
          `Atlas release file ${path} failed integrity verification.`,
        );
      }

      payloadsByPath.set(file.path, {
        path,
        bytes,
        metadata: {
          cacheControl: file.cacheControl,
          contentType: file.mediaType,
        },
      });
    },
  });

  return manifest.files.map(({ path }) => payloadsByPath.get(path)!);
}
