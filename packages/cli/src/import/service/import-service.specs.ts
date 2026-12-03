import { faker } from '@faker-js/faker';
import {
  aHostArtifactManifest,
  aRemoteEntryFile,
  anAppArtifactManifest,
} from '@atlas/testkit/internal';
import {
  createManifestDescriptor,
  encodeManifestBytes,
  publishArtifact,
} from '../../publication/index.js';
import { CliArguments, computeSha256Digest } from '../../shared/index.js';
import { ImportServiceDriver } from './import-service.driver.js';
import { AtlasImportService } from './import.service.js';

describe('AtlasImportService', () => {
  let driver: ImportServiceDriver;

  beforeEach(() => {
    driver = new ImportServiceDriver();
  });

  afterEach(() => {
    driver.when.fetchRestored();
  });

  describe('when a release is published in the source registry', () => {
    const content = new TextEncoder().encode(faker.lorem.paragraph());
    const file = aRemoteEntryFile({
      digest: computeSha256Digest(content),
      size: content.byteLength,
    });
    const manifest = anAppArtifactManifest({
      files: [file],
      entryPath: file.path,
      release: { version: '1.0.0' },
    });
    const manifestBytes = encodeManifestBytes(manifest);
    const prefix = `apps/${manifest.id}/1.0.0`;
    const descriptor = createManifestDescriptor(
      `${prefix}/manifest.json`,
      manifestBytes,
    );
    const sourceRegistry = publishArtifact(
      undefined,
      manifest,
      descriptor,
    ).registry;
    const targetUrl = faker.internet.url({
      protocol: 'https',
      appendSlash: false,
    });

    beforeEach(() => {
      driver.given
        .sourceObject(descriptor.path, manifestBytes)
        .given.sourceObject(`${prefix}/${file.path}`, content)
        .given.sourceRegistry(sourceRegistry);
    });

    it('should reject with ATLAS_IMPORT_SELECTOR_INVALID when selector is a preview number of the artifact', async () => {
      const previewNumber = faker.number.int({ min: 1, max: 1000 });
      const preview = {
        ...manifest,
        release: undefined,
        preview: { number: previewNumber, gitSha: faker.git.commitSha() },
      };
      const previewBytes = encodeManifestBytes(preview);
      const previewDescriptor = createManifestDescriptor(
        `apps/${manifest.id}/previews/${previewNumber}/manifest.json`,
        previewBytes,
      );

      driver.given
        .sourceObject(previewDescriptor.path, previewBytes)
        .given.sourceRegistry(
          publishArtifact(sourceRegistry, preview, previewDescriptor).registry,
        );
      const service = new AtlasImportService(
        new CliArguments([
          'import',
          manifest.id,
          '--version',
          String(previewNumber),
          '--target-registry-url',
          targetUrl,
        ]),
        undefined,
        { source: driver.get.source(), target: driver.get.target() },
      );

      await expect(service.run(manifest.id)).rejects.toMatchObject({
        code: 'ATLAS_IMPORT_SELECTOR_INVALID',
      });
    });

    describe('when the public registry lists the imported registry', () => {
      beforeEach(() => {
        driver.given.publicRegistry(sourceRegistry);
      });

      it('should leave source storage unchanged when release is imported', async () => {
        const before = new Map(driver.get.source().objects);
        const service = new AtlasImportService(
          new CliArguments([
            'import',
            manifest.id,
            '--version',
            '1.0.0',
            '--target-registry-url',
            targetUrl,
          ]),
          undefined,
          { source: driver.get.source(), target: driver.get.target() },
        );

        await service.run(manifest.id);

        expect(driver.get.source().objects).toStrictEqual(before);
      });

      it('should write every release file to target paths when release is imported', async () => {
        const service = new AtlasImportService(
          new CliArguments([
            'import',
            manifest.id,
            '--version',
            '1.0.0',
            '--target-registry-url',
            targetUrl,
          ]),
          undefined,
          { source: driver.get.source(), target: driver.get.target() },
        );

        await service.run(manifest.id);

        expect(
          (await driver.get.target().list(`apps/${manifest.id}/`))
            .map(({ path }) => path)
            .sort(),
        ).toStrictEqual([descriptor.path, `${prefix}/${file.path}`].sort());
      });

      it('should list release in target registry when release is imported', async () => {
        const service = new AtlasImportService(
          new CliArguments([
            'import',
            manifest.id,
            '--version',
            '1.0.0',
            '--target-registry-url',
            targetUrl,
          ]),
          undefined,
          { source: driver.get.source(), target: driver.get.target() },
        );

        await service.run(manifest.id);

        expect(
          driver.get.targetRegistry().apps[manifest.id]?.releases['1.0.0'],
        ).toStrictEqual(descriptor);
      });

      it('should fetch registry.json from target registry url when import completes', async () => {
        const service = new AtlasImportService(
          new CliArguments([
            'import',
            manifest.id,
            '--version',
            '1.0.0',
            '--target-registry-url',
            targetUrl,
          ]),
          undefined,
          { source: driver.get.source(), target: driver.get.target() },
        );

        await service.run(manifest.id);

        expect(String(driver.get.fetch().mock.calls[0]![0])).toBe(
          `${targetUrl}/registry.json`,
        );
      });

      it('should check the public registry before releasing the publish lock when release is imported', async () => {
        const service = new AtlasImportService(
          new CliArguments([
            'import',
            manifest.id,
            '--version',
            '1.0.0',
            '--target-registry-url',
            targetUrl,
          ]),
          undefined,
          { source: driver.get.source(), target: driver.get.target() },
        );

        await service.run(manifest.id);

        expect(driver.get.fetch().mock.invocationCallOrder[0]).toBeLessThan(
          driver.get.releaseLease().mock.invocationCallOrder[0],
        );
      });
    });

    it('should import the latest release when latest is selected and latest is not the first release', async () => {
      const newer = { ...manifest, release: { version: '2.0.0' } };
      const newerBytes = encodeManifestBytes(newer);
      const newerDescriptor = createManifestDescriptor(
        `apps/${manifest.id}/2.0.0/manifest.json`,
        newerBytes,
      );

      driver.given
        .sourceObject(newerDescriptor.path, newerBytes)
        .given.sourceObject(`apps/${manifest.id}/2.0.0/${file.path}`, content)
        .given.sourceRegistry(
          publishArtifact(sourceRegistry, newer, newerDescriptor).registry,
        )
        .given.publicRegistry(
          publishArtifact(undefined, newer, newerDescriptor).registry,
        );
      const service = new AtlasImportService(
        new CliArguments([
          'import',
          manifest.id,
          '--version',
          'latest',
          '--target-registry-url',
          targetUrl,
        ]),
        undefined,
        { source: driver.get.source(), target: driver.get.target() },
      );

      await expect(service.run(manifest.id)).resolves.toMatchObject({
        version: '2.0.0',
        status: 'imported',
      });
    });

    describe('when the target checks public delivery and the public registry lists the imported registry', () => {
      beforeEach(() => {
        driver.given
          .targetDeliveryChecks(true)
          .given.publicRegistry(sourceRegistry);
      });

      it('should invalidate release paths and then registry.json when release is imported', async () => {
        const service = new AtlasImportService(
          new CliArguments([
            'import',
            manifest.id,
            '--version',
            '1.0.0',
            '--target-registry-url',
            targetUrl,
          ]),
          undefined,
          { source: driver.get.source(), target: driver.get.target() },
        );

        await service.run(manifest.id, {
          invalidate: driver.get.invalidate(),
        });

        expect(driver.get.invalidate().mock.calls).toStrictEqual([
          [[`${prefix}/${file.path}`, descriptor.path]],
          [['registry.json']],
        ]);
      });

      it('should verify delivery of release paths and then registry.json when release is imported', async () => {
        const service = new AtlasImportService(
          new CliArguments([
            'import',
            manifest.id,
            '--version',
            '1.0.0',
            '--target-registry-url',
            targetUrl,
          ]),
          undefined,
          { source: driver.get.source(), target: driver.get.target() },
        );

        await service.run(manifest.id);

        expect(
          driver.get.verifyDelivery().mock.calls.map(([paths]) => paths),
        ).toStrictEqual([
          [`${prefix}/${file.path}`, descriptor.path],
          ['registry.json'],
        ]);
      });
    });

    describe('when dry run is selected', () => {
      it('should return importable status when dry run is selected', async () => {
        const service = new AtlasImportService(
          new CliArguments([
            'import',
            manifest.id,
            '--version',
            '1.0.0',
            '--target-registry-url',
            targetUrl,
            '--dry-run',
          ]),
          undefined,
          { source: driver.get.source(), target: driver.get.target() },
        );

        await expect(service.run(manifest.id)).resolves.toMatchObject({
          status: 'importable',
        });
      });

      it('should write nothing when dry run is selected', async () => {
        const service = new AtlasImportService(
          new CliArguments([
            'import',
            manifest.id,
            '--version',
            '1.0.0',
            '--target-registry-url',
            targetUrl,
            '--dry-run',
          ]),
          undefined,
          { source: driver.get.source(), target: driver.get.target() },
        );

        await service.run(manifest.id);

        expect(driver.get.target().objects.size).toBe(0);
      });
    });

    describe('when the target already lists the same digest', () => {
      beforeEach(() => {
        driver.given.targetRegistry(sourceRegistry);
      });

      it('should return already-imported status when target already lists the same digest', async () => {
        driver.given.publicRegistry(sourceRegistry);
        const service = new AtlasImportService(
          new CliArguments([
            'import',
            manifest.id,
            '--version',
            '1.0.0',
            '--target-registry-url',
            targetUrl,
          ]),
          undefined,
          { source: driver.get.source(), target: driver.get.target() },
        );

        await expect(service.run(manifest.id)).resolves.toMatchObject({
          status: 'already-imported',
        });
      });

      it('should return already-imported status when dry run is selected and target already lists the same digest', async () => {
        const service = new AtlasImportService(
          new CliArguments([
            'import',
            manifest.id,
            '--version',
            '1.0.0',
            '--target-registry-url',
            targetUrl,
            '--dry-run',
          ]),
          undefined,
          { source: driver.get.source(), target: driver.get.target() },
        );

        await expect(service.run(manifest.id)).resolves.toMatchObject({
          status: 'already-imported',
        });
      });

      it('should not fetch registry.json when dry run is selected and target already lists the same digest', async () => {
        const service = new AtlasImportService(
          new CliArguments([
            'import',
            manifest.id,
            '--version',
            '1.0.0',
            '--target-registry-url',
            targetUrl,
            '--dry-run',
          ]),
          undefined,
          { source: driver.get.source(), target: driver.get.target() },
        );

        await service.run(manifest.id);

        expect(driver.get.fetch()).not.toHaveBeenCalled();
      });

      it('should fetch registry.json from target registry url when target already lists the same digest', async () => {
        driver.given.publicRegistry(sourceRegistry);
        const service = new AtlasImportService(
          new CliArguments([
            'import',
            manifest.id,
            '--version',
            '1.0.0',
            '--target-registry-url',
            targetUrl,
          ]),
          undefined,
          { source: driver.get.source(), target: driver.get.target() },
        );

        await service.run(manifest.id);

        expect(String(driver.get.fetch().mock.calls[0]![0])).toBe(
          `${targetUrl}/registry.json`,
        );
      });

      it('should invalidate release paths and then registry.json when target already lists the same digest', async () => {
        driver.given.publicRegistry(sourceRegistry);
        const service = new AtlasImportService(
          new CliArguments([
            'import',
            manifest.id,
            '--version',
            '1.0.0',
            '--target-registry-url',
            targetUrl,
          ]),
          undefined,
          { source: driver.get.source(), target: driver.get.target() },
        );

        await service.run(manifest.id, {
          invalidate: driver.get.invalidate(),
        });

        expect(driver.get.invalidate().mock.calls).toStrictEqual([
          [[`${prefix}/${file.path}`, descriptor.path]],
          [['registry.json']],
        ]);
      });

      it('should return already-imported status without reading payloads when target already lists the same digest and the source payload is corrupt', async () => {
        driver.given
          .sourceObject(
            `${prefix}/${file.path}`,
            new TextEncoder().encode(faker.lorem.paragraph()),
          )
          .given.publicRegistry(sourceRegistry);
        const service = new AtlasImportService(
          new CliArguments([
            'import',
            manifest.id,
            '--version',
            '1.0.0',
            '--target-registry-url',
            targetUrl,
          ]),
          undefined,
          { source: driver.get.source(), target: driver.get.target() },
        );

        await expect(service.run(manifest.id)).resolves.toMatchObject({
          status: 'already-imported',
        });
      });

      it('should write nothing when target already lists the same digest', async () => {
        driver.given.publicRegistry(sourceRegistry);
        const service = new AtlasImportService(
          new CliArguments([
            'import',
            manifest.id,
            '--version',
            '1.0.0',
            '--target-registry-url',
            targetUrl,
          ]),
          undefined,
          { source: driver.get.source(), target: driver.get.target() },
        );

        await service.run(manifest.id);

        expect([...driver.get.target().objects.keys()]).toStrictEqual([
          'registry.json',
        ]);
      });
    });

    describe('when the target already lists the same digest and checks public delivery', () => {
      beforeEach(() => {
        driver.given
          .targetRegistry(sourceRegistry)
          .given.targetDeliveryChecks(true)
          .given.publicRegistry(sourceRegistry);
      });

      it('should verify delivery of release paths and then registry.json when target already lists the same digest', async () => {
        const service = new AtlasImportService(
          new CliArguments([
            'import',
            manifest.id,
            '--version',
            '1.0.0',
            '--target-registry-url',
            targetUrl,
          ]),
          undefined,
          { source: driver.get.source(), target: driver.get.target() },
        );

        await service.run(manifest.id);

        expect(
          driver.get.verifyDelivery().mock.calls.map(([paths]) => paths),
        ).toStrictEqual([
          [`${prefix}/${file.path}`, descriptor.path],
          ['registry.json'],
        ]);
      });
    });

    describe('when the target lists the version with a different digest', () => {
      beforeEach(() => {
        driver.given.targetRegistry(
          publishArtifact(undefined, manifest, {
            ...descriptor,
            digest: computeSha256Digest(
              new TextEncoder().encode(faker.lorem.paragraph()),
            ),
          }).registry,
        );
      });

      it('should reject when target lists the version with a different digest', async () => {
        const service = new AtlasImportService(
          new CliArguments([
            'import',
            manifest.id,
            '--version',
            '1.0.0',
            '--target-registry-url',
            targetUrl,
          ]),
          undefined,
          { source: driver.get.source(), target: driver.get.target() },
        );

        await expect(service.run(manifest.id)).rejects.toThrow(
          `Immutable release ${manifest.id}@1.0.0 already exists in the target with a different digest.`,
        );
      });

      it('should upload nothing when target lists the version with a different digest', async () => {
        const service = new AtlasImportService(
          new CliArguments([
            'import',
            manifest.id,
            '--version',
            '1.0.0',
            '--target-registry-url',
            targetUrl,
          ]),
          undefined,
          { source: driver.get.source(), target: driver.get.target() },
        );

        await service.run(manifest.id).catch(() => undefined);

        expect([...driver.get.target().objects.keys()]).toStrictEqual([
          'registry.json',
        ]);
      });
    });

    describe('when the target lists a newer release', () => {
      const newer = { ...manifest, release: { version: '2.0.0' } };
      const newerRegistry = publishArtifact(
        undefined,
        newer,
        createManifestDescriptor(
          `apps/${manifest.id}/2.0.0/manifest.json`,
          encodeManifestBytes(newer),
        ),
      ).registry;

      beforeEach(() => {
        driver.given
          .targetRegistry(newerRegistry)
          .given.publicRegistry(
            publishArtifact(newerRegistry, manifest, descriptor).registry,
          );
      });

      it('should set target latest to imported version when an older release is imported after a newer one', async () => {
        const service = new AtlasImportService(
          new CliArguments([
            'import',
            manifest.id,
            '--version',
            '1.0.0',
            '--target-registry-url',
            targetUrl,
          ]),
          undefined,
          { source: driver.get.source(), target: driver.get.target() },
        );

        await service.run(manifest.id);

        expect(driver.get.targetRegistry().apps[manifest.id]?.latest).toBe(
          '1.0.0',
        );
      });
    });

    describe('when the target registers the stable id as a host', () => {
      beforeEach(() => {
        const host = aHostArtifactManifest({ id: manifest.id });

        driver.given.targetRegistry(
          publishArtifact(
            undefined,
            host,
            createManifestDescriptor(
              `hosts/${host.id}/${host.release!.version}/manifest.json`,
              encodeManifestBytes(host),
            ),
          ).registry,
        );
      });

      it('should reject when target registers the stable id as another artifact kind', async () => {
        const service = new AtlasImportService(
          new CliArguments([
            'import',
            manifest.id,
            '--version',
            '1.0.0',
            '--target-registry-url',
            targetUrl,
          ]),
          undefined,
          { source: driver.get.source(), target: driver.get.target() },
        );

        await expect(service.run(manifest.id)).rejects.toThrow(
          `Atlas stable ID "${manifest.id}" is already registered to another artifact kind.`,
        );
      });

      it('should upload nothing when target registers the stable id as another artifact kind', async () => {
        const service = new AtlasImportService(
          new CliArguments([
            'import',
            manifest.id,
            '--version',
            '1.0.0',
            '--target-registry-url',
            targetUrl,
          ]),
          undefined,
          { source: driver.get.source(), target: driver.get.target() },
        );

        await service.run(manifest.id).catch(() => undefined);

        expect([...driver.get.target().objects.keys()]).toStrictEqual([
          'registry.json',
        ]);
      });
    });

    describe('when the public registry check fails transiently once', () => {
      beforeEach(() => {
        driver.given
          .fetchRejection(Object.assign(new Error(), { code: 'ECONNRESET' }))
          .given.publicRegistry(sourceRegistry);
      });

      it('should return imported status when the public registry check is retried', async () => {
        const service = new AtlasImportService(
          new CliArguments([
            'import',
            manifest.id,
            '--version',
            '1.0.0',
            '--target-registry-url',
            targetUrl,
          ]),
          undefined,
          { source: driver.get.source(), target: driver.get.target() },
        );

        await expect(service.run(manifest.id)).resolves.toMatchObject({
          status: 'imported',
        });
      });

      it('should fetch registry.json twice when the public registry check is retried', async () => {
        const service = new AtlasImportService(
          new CliArguments([
            'import',
            manifest.id,
            '--version',
            '1.0.0',
            '--target-registry-url',
            targetUrl,
          ]),
          undefined,
          { source: driver.get.source(), target: driver.get.target() },
        );

        await service.run(manifest.id);

        expect(driver.get.fetch()).toHaveBeenCalledTimes(2);
      });
    });
  });
});
