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
import { readReleaseManifest, readReleasePayloads } from './release-files.js';

describe('release-files', () => {
  let storage: InMemoryPublicationStorage;

  beforeEach(() => {
    storage = new InMemoryPublicationStorage();
  });

  describe('readReleaseManifest', () => {
    describe('when a release manifest is published', () => {
      const manifest = anAppArtifactManifest();
      const manifestBytes = encodeManifestBytes(manifest);
      const descriptor = createManifestDescriptor(
        `apps/${manifest.id}/${manifest.release!.version}/manifest.json`,
        manifestBytes,
      );

      beforeEach(() => {
        storage.seed(descriptor.path, manifestBytes);
      });

      it('should return the manifest when the release manifest is intact', async () => {
        const result = await readReleaseManifest({
          storage,
          descriptor,
          kind: 'app',
          artifactId: manifest.id,
          version: manifest.release!.version,
        });

        expect(result.manifest).toStrictEqual(manifest);
      });

      it('should return the manifest file as read when the release manifest is intact', async () => {
        const result = await readReleaseManifest({
          storage,
          descriptor,
          kind: 'app',
          artifactId: manifest.id,
          version: manifest.release!.version,
        });

        expect(result.file).toStrictEqual({
          path: descriptor.path,
          bytes: manifestBytes,
          metadata: {
            cacheControl: 'public, max-age=31536000, immutable',
            contentType: 'application/json',
          },
        });
      });

      it('should reject when the manifest bytes were tampered with', async () => {
        storage.seed(descriptor.path, faker.lorem.paragraph());

        await expect(
          readReleaseManifest({
            storage,
            descriptor,
            kind: 'app',
            artifactId: manifest.id,
            version: manifest.release!.version,
          }),
        ).rejects.toThrow(
          `Atlas artifact descriptor ${descriptor.path} failed integrity verification.`,
        );
      });

      it('should reject when the descriptor path does not end with manifest.json', async () => {
        const path = `apps/${manifest.id}/${manifest.release!.version}/${faker.string.alphanumeric(8)}.json`;

        await expect(
          readReleaseManifest({
            storage,
            descriptor: { ...descriptor, path },
            kind: 'app',
            artifactId: manifest.id,
            version: manifest.release!.version,
          }),
        ).rejects.toThrow(
          `Atlas artifact descriptor ${path} must end with /manifest.json.`,
        );
      });

      it('should reject when the manifest id differs from the selected artifact id', async () => {
        const artifactId = faker.string.uuid();

        await expect(
          readReleaseManifest({
            storage,
            descriptor,
            kind: 'app',
            artifactId,
            version: manifest.release!.version,
          }),
        ).rejects.toThrow(
          `Atlas artifact descriptor ${descriptor.path} does not match ${artifactId}@${manifest.release!.version}.`,
        );
      });

      it('should reject when the manifest kind differs from the selected artifact kind', async () => {
        await expect(
          readReleaseManifest({
            storage,
            descriptor,
            kind: 'host',
            artifactId: manifest.id,
            version: manifest.release!.version,
          }),
        ).rejects.toThrow(
          `Atlas artifact descriptor ${descriptor.path} does not match ${manifest.id}@${manifest.release!.version}.`,
        );
      });

      it('should reject when the manifest release version differs from the selected version', async () => {
        const version = `${manifest.release!.version}-${faker.string.alphanumeric(6)}`;

        await expect(
          readReleaseManifest({
            storage,
            descriptor,
            kind: 'app',
            artifactId: manifest.id,
            version,
          }),
        ).rejects.toThrow(
          `Atlas artifact descriptor ${descriptor.path} does not match ${manifest.id}@${version}.`,
        );
      });
    });

    describe('when the release manifest is missing from the source', () => {
      it('should reject when the release manifest is missing from the source', async () => {
        const manifest = anAppArtifactManifest();
        const descriptor = createManifestDescriptor(
          `apps/${manifest.id}/${manifest.release!.version}/manifest.json`,
          encodeManifestBytes(manifest),
        );

        await expect(
          readReleaseManifest({
            storage,
            descriptor,
            kind: 'app',
            artifactId: manifest.id,
            version: manifest.release!.version,
          }),
        ).rejects.toThrow(
          `Atlas artifact descriptor ${descriptor.path} is missing from the source registry.`,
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
          readReleaseManifest({
            storage,
            descriptor,
            kind: 'app',
            artifactId: manifest.id,
            version: String(manifest.preview!.number),
          }),
        ).rejects.toThrow(
          `Atlas import copies releases only; ${descriptor.path} is a preview.`,
        );
      });
    });
  });

  describe('readReleasePayloads', () => {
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
      const prefix = `apps/${manifest.id}/${manifest.release!.version}`;
      const descriptor = createManifestDescriptor(
        `${prefix}/manifest.json`,
        encodeManifestBytes(manifest),
      );
      const concurrency = faker.number.int({ min: 1, max: 4 });

      beforeEach(() => {
        storage.seed(`${prefix}/${file.path}`, content);
      });

      it('should return payloads at release-prefixed paths when the release is intact', async () => {
        await expect(
          readReleasePayloads({ storage, descriptor, manifest, concurrency }),
        ).resolves.toStrictEqual([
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

      it('should reject when a payload has a different digest than declared', async () => {
        storage.seed(`${prefix}/${file.path}`, 'x'.repeat(content.byteLength));

        await expect(
          readReleasePayloads({ storage, descriptor, manifest, concurrency }),
        ).rejects.toThrow(
          `Atlas release file ${prefix}/${file.path} failed integrity verification.`,
        );
      });

      it('should reject when a payload is missing from the source', async () => {
        await storage.remove(`${prefix}/${file.path}`);

        await expect(
          readReleasePayloads({ storage, descriptor, manifest, concurrency }),
        ).rejects.toThrow(
          `Atlas release file ${prefix}/${file.path} is missing from the source registry.`,
        );
      });
    });
  });
});
