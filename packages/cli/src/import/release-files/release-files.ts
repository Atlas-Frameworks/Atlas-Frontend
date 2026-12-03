import {
  assertPublishedArtifactManifest,
  ATLAS_IMMUTABLE_CACHE_CONTROL,
  type AtlasManifestDescriptor,
  type AtlasPublishedArtifactManifest,
} from '@atlas/schema';
import type {
  AtlasPublicationStorage,
  PublicationFile,
  PublicationFiles,
} from '../../publication/index.js';
import {
  computeSha256Digest,
  forEachConcurrently,
} from '../../shared/index.js';

export interface ReleaseFiles {
  manifest: AtlasPublishedArtifactManifest;
  files: PublicationFiles;
}

export async function readReleaseFiles(options: {
  storage: AtlasPublicationStorage;
  descriptor: AtlasManifestDescriptor;
  concurrency: number;
}): Promise<ReleaseFiles> {
  const { storage, descriptor, concurrency } = options;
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

  const prefix = descriptor.path.slice(0, -'/manifest.json'.length);
  const payloadsByPath = new Map<string, PublicationFile>();

  await forEachConcurrently({
    items: parsed.files,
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

  const payloads = parsed.files.map(({ path }) => payloadsByPath.get(path)!);

  return {
    manifest: parsed,
    files: {
      payloads,
      manifest: {
        path: descriptor.path,
        bytes: manifestBytes,
        metadata: {
          cacheControl: ATLAS_IMMUTABLE_CACHE_CONTROL,
          contentType: 'application/json',
        },
      },
    },
  };
}
