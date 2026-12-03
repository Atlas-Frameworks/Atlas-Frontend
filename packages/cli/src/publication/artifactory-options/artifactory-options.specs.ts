import { faker } from '@faker-js/faker';
import { CliArguments } from '../../shared/index.js';
import { ArtifactoryOptionsDriver } from './artifactory-options.driver.js';
import { readArtifactoryOptionsFromEnvironment } from './artifactory-options.js';

describe('readArtifactoryOptionsFromEnvironment', () => {
  let driver: ArtifactoryOptionsDriver;

  beforeEach(() => {
    driver = new ArtifactoryOptionsDriver();
  });

  afterEach(() => {
    driver.when.environmentRestored();
  });

  describe('when source scope is selected', () => {
    it('should read ATLAS_SOURCE_ARTIFACTORY_ACCESS_TOKEN when source scope is selected', () => {
      const accessToken = faker.string.alphanumeric(32);
      driver.given.environment({
        ATLAS_SOURCE_STORAGE_API_URL: faker.internet.url(),
        ATLAS_SOURCE_ARTIFACTORY_REPOSITORY: faker.word.noun(),
        ATLAS_SOURCE_ARTIFACTORY_ACCESS_TOKEN: accessToken,
        ATLAS_ARTIFACTORY_ACCESS_TOKEN: faker.string.alphanumeric(32),
      });

      expect(
        readArtifactoryOptionsFromEnvironment(
          new CliArguments(['import']),
          'source',
        ),
      ).toMatchObject({ accessToken });
    });

    it('should use the source storage api url as public url when source scope is selected', () => {
      const url = faker.internet.url();
      driver.given.environment({
        ATLAS_SOURCE_STORAGE_API_URL: url,
        ATLAS_SOURCE_ARTIFACTORY_REPOSITORY: faker.word.noun(),
        ATLAS_SOURCE_ARTIFACTORY_ACCESS_TOKEN: faker.string.alphanumeric(32),
      });

      expect(
        readArtifactoryOptionsFromEnvironment(
          new CliArguments(['import']),
          'source',
        ),
      ).toMatchObject({
        url,
        publicUrl: url,
      });
    });

    it('should read the --source-repository flag when source scope is selected', () => {
      const repository = faker.word.noun();
      driver.given.environment({
        ATLAS_SOURCE_STORAGE_API_URL: faker.internet.url(),
        ATLAS_SOURCE_ARTIFACTORY_ACCESS_TOKEN: faker.string.alphanumeric(32),
      });

      expect(
        readArtifactoryOptionsFromEnvironment(
          new CliArguments(['import', '--source-repository', repository]),
          'source',
        ),
      ).toMatchObject({ repository });
    });

    it('should name the scoped variable when the source access token is missing', () => {
      driver.given.environment({
        ATLAS_SOURCE_STORAGE_API_URL: faker.internet.url(),
        ATLAS_SOURCE_ARTIFACTORY_REPOSITORY: faker.word.noun(),
        ATLAS_ARTIFACTORY_ACCESS_TOKEN: faker.string.alphanumeric(32),
      });

      expect(() =>
        readArtifactoryOptionsFromEnvironment(
          new CliArguments(['import']),
          'source',
        ),
      ).toThrow(
        'ATLAS_SOURCE_ARTIFACTORY_ACCESS_TOKEN is required for Artifactory storage.',
      );
    });
  });

  describe('when target scope is selected', () => {
    it('should use ATLAS_TARGET_REGISTRY_URL as public url when target scope is selected', () => {
      const publicUrl = faker.internet.url();
      driver.given.environment({
        ATLAS_TARGET_STORAGE_API_URL: faker.internet.url(),
        ATLAS_TARGET_ARTIFACTORY_REPOSITORY: faker.word.noun(),
        ATLAS_TARGET_ARTIFACTORY_ACCESS_TOKEN: faker.string.alphanumeric(32),
        ATLAS_TARGET_REGISTRY_URL: publicUrl,
        ATLAS_REGISTRY_URL: faker.internet.url(),
      });

      expect(
        readArtifactoryOptionsFromEnvironment(
          new CliArguments(['import']),
          'target',
        ),
      ).toMatchObject({ publicUrl });
    });

    it('should require ATLAS_TARGET_REGISTRY_URL when target scope has no registry url', () => {
      driver.given.environment({
        ATLAS_TARGET_STORAGE_API_URL: faker.internet.url(),
        ATLAS_TARGET_ARTIFACTORY_REPOSITORY: faker.word.noun(),
        ATLAS_TARGET_ARTIFACTORY_ACCESS_TOKEN: faker.string.alphanumeric(32),
        ATLAS_REGISTRY_URL: faker.internet.url(),
      });

      expect(() =>
        readArtifactoryOptionsFromEnvironment(
          new CliArguments(['import']),
          'target',
        ),
      ).toThrow(
        'ATLAS_TARGET_REGISTRY_URL (or --target-registry-url) is required for Artifactory storage.',
      );
    });

    it('should read scoped operational limits when target scope is selected', () => {
      driver.given.environment({
        ATLAS_TARGET_STORAGE_API_URL: faker.internet.url(),
        ATLAS_TARGET_ARTIFACTORY_REPOSITORY: faker.word.noun(),
        ATLAS_TARGET_ARTIFACTORY_ACCESS_TOKEN: faker.string.alphanumeric(32),
        ATLAS_TARGET_REGISTRY_URL: faker.internet.url(),
        ATLAS_TARGET_ARTIFACTORY_REQUEST_TIMEOUT_MS: '1500',
        ATLAS_ARTIFACTORY_REQUEST_TIMEOUT_MS: '9',
      });

      expect(
        readArtifactoryOptionsFromEnvironment(
          new CliArguments(['import']),
          'target',
        ),
      ).toMatchObject({
        requestTimeoutMs: 1500,
      });
    });
  });

  describe('when no scope is selected', () => {
    it('should require ATLAS_REGISTRY_URL when no scope is selected', () => {
      driver.given.environment({
        ATLAS_STORAGE_API_URL: faker.internet.url(),
        ATLAS_ARTIFACTORY_REPOSITORY: faker.word.noun(),
        ATLAS_ARTIFACTORY_ACCESS_TOKEN: faker.string.alphanumeric(32),
        ATLAS_TARGET_REGISTRY_URL: faker.internet.url(),
      });

      expect(() =>
        readArtifactoryOptionsFromEnvironment(new CliArguments(['import'])),
      ).toThrow(
        'ATLAS_REGISTRY_URL (or --registry-url) is required for Artifactory storage.',
      );
    });
  });
});
