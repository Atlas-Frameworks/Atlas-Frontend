import { faker } from '@faker-js/faker';
import {
  aRemoteEntryFile,
  anAppArtifactManifest,
} from '@atlas/testkit/internal';
import {
  createManifestDescriptor,
  encodeManifestBytes,
} from '../../publication/index.js';
import { InMemoryPublicationStorage } from '../../publication/publication-storage/publication-storage.testkit.js';
import { computeSha256Digest } from '../../shared/index.js';
import { readReleaseFiles } from './release-files.js';

describe('readReleaseFiles', () => {
  let storage: InMemoryPublicationStorage;

  beforeEach(() => {
    storage = new InMemoryPublicationStorage();
  });

  describe('when a release is published', () => {
    const content = new TextEncoder().encode(faker.lorem.paragraph());
    const file = aRemoteEntryFile({
      digest: computeSha256Digest(content),
      size: content.byteLength,
    });
    const manifest = anAppArtifactManifest({
      files: [file],
      entryPath: file.path,
    });
    const manifestBytes = encodeManifestBytes(manifest);
    const prefix = `apps/${manifest.id}/${manifest.release!.version}`;
    const descriptor = createManifestDescriptor(
      `${prefix}/manifest.json`,
      manifestBytes,
    );
    const concurrency = faker.number.int({ min: 1, max: 4 });

    beforeEach(() => {
      storage.seed(descriptor.path, manifestBytes);
      storage.seed(`${prefix}/${file.path}`, content);
    });

    it('should return the manifest when the release is intact', async () => {
      const result = await readReleaseFiles({
        storage,
        descriptor,
        concurrency,
      });

      expect(result.manifest).toStrictEqual(manifest);
    });

    it('should return payloads at release-prefixed paths when the release is intact', async () => {
      const result = await readReleaseFiles({
        storage,
        descriptor,
        concurrency,
      });

      expect(result.files.payloads).toStrictEqual([
        {
          path: `${prefix}/${file.path}`,
          bytes: content,
          metadata: {
            cacheControl: file.cacheControl,
            contentType: file.mediaType,
          },
        },
      ]);
    });

    it('should return the manifest bytes as read when the release is intact', async () => {
      const result = await readReleaseFiles({
        storage,
        descriptor,
        concurrency,
      });

      expect(result.files.manifest.bytes).toStrictEqual(manifestBytes);
    });

    it('should reject when the manifest bytes were tampered with', async () => {
      storage.seed(descriptor.path, faker.lorem.paragraph());

      await expect(
        readReleaseFiles({ storage, descriptor, concurrency }),
      ).rejects.toThrow(
        `Atlas artifact descriptor ${descriptor.path} failed integrity verification.`,
      );
    });

    it('should reject when a payload has a different digest than declared', async () => {
      storage.seed(`${prefix}/${file.path}`, 'x'.repeat(content.byteLength));

      await expect(
        readReleaseFiles({ storage, descriptor, concurrency }),
      ).rejects.toThrow(
        `Atlas release file ${prefix}/${file.path} failed integrity verification.`,
      );
    });

    it('should reject when a payload is missing from the source', async () => {
      await storage.remove(`${prefix}/${file.path}`);

      await expect(
        readReleaseFiles({ storage, descriptor, concurrency }),
      ).rejects.toThrow(
        `Atlas release file ${prefix}/${file.path} is missing from the source registry.`,
      );
    });
  });

  describe('when the manifest is a preview', () => {
    it('should reject when the manifest has a preview', async () => {
      const manifest = anAppArtifactManifest({
        release: undefined,
        preview: {
          number: faker.number.int({ min: 1, max: 1000 }),
          gitSha: faker.git.commitSha(),
        },
      });
      const manifestBytes = encodeManifestBytes(manifest);
      const descriptor = createManifestDescriptor(
        `apps/${manifest.id}/previews/${manifest.preview!.number}/manifest.json`,
        manifestBytes,
      );
      storage.seed(descriptor.path, manifestBytes);

      await expect(
        readReleaseFiles({
          storage,
          descriptor,
          concurrency: faker.number.int({ min: 1, max: 4 }),
        }),
      ).rejects.toThrow(
        `Atlas import copies releases only; ${descriptor.path} is a preview.`,
      );
    });
  });
});
