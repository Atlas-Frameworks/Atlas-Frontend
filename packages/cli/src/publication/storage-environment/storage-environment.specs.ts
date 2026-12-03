import { faker } from '@faker-js/faker';
import { StorageEnvironmentDriver } from './storage-environment.driver.js';
import { scopedEnvironmentName, scopedFlag } from './storage-environment.js';

describe('storage-environment', () => {
  let driver: StorageEnvironmentDriver;

  beforeEach(() => {
    driver = new StorageEnvironmentDriver();
  });

  describe('selectStorageFromEnvironment', () => {
    it('should return undefined when neither a provider nor a bucket is configured', () => {
      expect(driver.get.selection()).toBeUndefined();
    });

    it('should select artifactory when ATLAS_STORAGE names it', () => {
      driver.given.environment({ ATLAS_STORAGE: 'artifactory' });

      expect(driver.get.selection()).toStrictEqual({ provider: 'artifactory' });
    });

    it('should infer S3 with defaults when only a bucket is configured', () => {
      const bucket = faker.word.noun();
      driver.given.environment({ ATLAS_S3_BUCKET: bucket });

      expect(driver.get.selection()).toStrictEqual({
        provider: 's3',
        s3Options: {
          bucket,
          region: 'us-east-1',
          forcePathStyle: undefined,
          lockMode: 's3',
        },
      });
    });

    it('should prefer flags over environment when both are given', () => {
      driver.given
        .environment({
          ATLAS_S3_BUCKET: 'env-bucket',
          ATLAS_S3_REGION: 'eu-west-1',
        })
        .given.flags([
          '--bucket=flag-bucket',
          '--region=us-west-2',
          '--key-prefix=p',
        ]);

      expect(driver.get.selection()).toMatchObject({
        s3Options: { bucket: 'flag-bucket', region: 'us-west-2', prefix: 'p' },
      });
    });

    it('should include static credentials when both keys are set', () => {
      driver.given.environment({
        ATLAS_S3_BUCKET: 'b',
        ATLAS_STORAGE_ACCESS_KEY_ID: 'id',
        ATLAS_STORAGE_SECRET_ACCESS_KEY: 'secret',
        ATLAS_STORAGE_SESSION_TOKEN: 'token',
      });

      expect(driver.get.selection()).toMatchObject({
        s3Options: {
          accessKeyId: 'id',
          secretAccessKey: 'secret',
          sessionToken: 'token',
        },
      });
    });

    it('should throw when only one credential key is set', () => {
      driver.given.environment({
        ATLAS_S3_BUCKET: 'b',
        ATLAS_STORAGE_ACCESS_KEY_ID: 'id',
      });

      expect(() => driver.get.selection()).toThrow(
        'ATLAS_STORAGE_ACCESS_KEY_ID and ATLAS_STORAGE_SECRET_ACCESS_KEY must be set together.',
      );
    });

    it('should throw when the provider is unknown', () => {
      driver.given.environment({ ATLAS_STORAGE: 'gcs' });

      expect(() => driver.get.selection()).toThrow(
        'Unsupported storage provider "gcs". Use s3 or artifactory.',
      );
    });

    it('should throw when S3 is selected without a bucket', () => {
      driver.given.environment({ ATLAS_STORAGE: 's3' });

      expect(() => driver.get.selection()).toThrow(
        'ATLAS_S3_BUCKET is required when ATLAS_STORAGE=s3.',
      );
    });

    it('should throw when ATLAS_S3_FORCE_PATH_STYLE is not a boolean', () => {
      driver.given.environment({
        ATLAS_S3_BUCKET: 'b',
        ATLAS_S3_FORCE_PATH_STYLE: 'yes',
      });

      expect(() => driver.get.selection()).toThrow(
        'ATLAS_S3_FORCE_PATH_STYLE must be "true" or "false".',
      );
    });

    it('should throw when ATLAS_S3_LOCK_MODE is unsupported', () => {
      driver.given.environment({
        ATLAS_S3_BUCKET: 'b',
        ATLAS_S3_LOCK_MODE: 'redis',
      });

      expect(() => driver.get.selection()).toThrow(
        'ATLAS_S3_LOCK_MODE must be "s3" or "external".',
      );
    });
  });

  describe('selectStorageFromEnvironment with a scope', () => {
    it('should return undefined when target scope has only unscoped settings', () => {
      driver.given.environment({ ATLAS_S3_BUCKET: faker.word.noun() });

      expect(driver.get.selection('target')).toBeUndefined();
    });

    it('should select s3 with the source bucket when source scope reads ATLAS_SOURCE_S3_BUCKET', () => {
      const bucket = faker.word.noun();
      driver.given.environment({
        ATLAS_SOURCE_S3_BUCKET: bucket,
        ATLAS_S3_BUCKET: faker.word.noun(),
      });

      expect(driver.get.selection('source')).toMatchObject({
        provider: 's3',
        s3Options: { bucket },
      });
    });

    it('should read the --target-bucket flag when target scope is selected', () => {
      const bucket = faker.word.noun();
      driver.given.flags(['--target-bucket', bucket]);

      expect(driver.get.selection('target')).toMatchObject({
        provider: 's3',
        s3Options: { bucket },
      });
    });

    it('should select artifactory when ATLAS_TARGET_STORAGE names it with target scope', () => {
      driver.given.environment({ ATLAS_TARGET_STORAGE: 'artifactory' });

      expect(driver.get.selection('target')).toStrictEqual({
        provider: 'artifactory',
      });
    });

    it('should read ATLAS_SOURCE_STORAGE_KEY_PREFIX when source scope is selected', () => {
      const prefix = faker.string.alphanumeric(12);

      driver.given.environment({
        ATLAS_SOURCE_S3_BUCKET: faker.word.noun(),
        ATLAS_SOURCE_STORAGE_KEY_PREFIX: prefix,
        ATLAS_STORAGE_KEY_PREFIX: faker.string.alphanumeric(13),
      });

      expect(driver.get.selection('source')).toMatchObject({
        s3Options: { prefix },
      });
    });

    it('should read scoped credentials when source scope is selected', () => {
      const accessKeyId = faker.string.alphanumeric(12);
      const secretAccessKey = faker.string.alphanumeric(24);
      driver.given.environment({
        ATLAS_SOURCE_S3_BUCKET: faker.word.noun(),
        ATLAS_SOURCE_STORAGE_ACCESS_KEY_ID: accessKeyId,
        ATLAS_SOURCE_STORAGE_SECRET_ACCESS_KEY: secretAccessKey,
      });

      expect(driver.get.selection('source')).toMatchObject({
        s3Options: { accessKeyId, secretAccessKey },
      });
    });

    it('should name scoped variables when only one scoped credential key is set', () => {
      driver.given.environment({
        ATLAS_TARGET_S3_BUCKET: faker.word.noun(),
        ATLAS_TARGET_STORAGE_ACCESS_KEY_ID: faker.string.alphanumeric(12),
      });

      expect(() => driver.get.selection('target')).toThrow(
        'ATLAS_TARGET_STORAGE_ACCESS_KEY_ID and ATLAS_TARGET_STORAGE_SECRET_ACCESS_KEY must be set together.',
      );
    });

    it('should name scoped variables when S3 is selected without a bucket', () => {
      driver.given.environment({ ATLAS_SOURCE_STORAGE: 's3' });

      expect(() => driver.get.selection('source')).toThrow(
        'ATLAS_SOURCE_S3_BUCKET is required when ATLAS_SOURCE_STORAGE=s3.',
      );
    });

    it('should read AWS_REGION unscoped when scope is selected and no scoped region is set', () => {
      const region = faker.helpers.arrayElement(['eu-west-1', 'us-west-2']);
      driver.given.environment({
        ATLAS_SOURCE_S3_BUCKET: faker.word.noun(),
        AWS_REGION: region,
      });

      expect(driver.get.selection('source')).toMatchObject({
        s3Options: { region },
      });
    });
  });

  describe('scopedEnvironmentName', () => {
    it.each([
      ['source', 'ATLAS_S3_BUCKET', 'ATLAS_SOURCE_S3_BUCKET'],
      ['target', 'ATLAS_STORAGE_API_URL', 'ATLAS_TARGET_STORAGE_API_URL'],
    ] as const)(
      'should insert the %s scope after ATLAS_ when name is %s',
      (scope, name, expected) => {
        expect(scopedEnvironmentName({ name, scope })).toBe(expected);
      },
    );

    it.each(['AWS_REGION', 'AWS_DEFAULT_REGION', 'ATLAS_PUBLICATION_LOCK'])(
      'should return the name unchanged when it is %s',
      (name) => {
        expect(scopedEnvironmentName({ name, scope: 'source' })).toBe(name);
      },
    );

    it('should return the name unchanged when no scope is selected', () => {
      expect(scopedEnvironmentName({ name: 'ATLAS_S3_BUCKET' })).toBe(
        'ATLAS_S3_BUCKET',
      );
    });
  });

  describe('scopedFlag', () => {
    it.each(['source', 'target'] as const)(
      'should prefix the flag with %s when that scope is selected',
      (scope) => {
        expect(scopedFlag({ flag: 'bucket', scope })).toBe(`${scope}-bucket`);
      },
    );

    it('should return the flag unchanged when no scope is selected', () => {
      expect(scopedFlag({ flag: 'bucket' })).toBe('bucket');
    });
  });

  describe('requiredStorageValue', () => {
    it('should prefer the flag when both flag and variable are set', () => {
      driver.given
        .environment({ ATLAS_TEST_REQUIRED: 'env' })
        .given.flags(['--repo=flag']);

      expect(driver.get.requiredValue('repo', 'ATLAS_TEST_REQUIRED')).toBe(
        'flag',
      );
    });

    it('should throw naming both sources when neither is set', () => {
      expect(() =>
        driver.get.requiredValue('repo', 'ATLAS_TEST_REQUIRED'),
      ).toThrow(
        'ATLAS_TEST_REQUIRED (or --repo) is required for Artifactory storage.',
      );
    });
  });

  describe('optionalStorageValue', () => {
    it('should prefer the flag when both flag and variable are set', () => {
      driver.given
        .environment({ ATLAS_TEST_OPTIONAL: 'env' })
        .given.flags(['--lock=flag']);

      expect(driver.get.optionalValue('lock', 'ATLAS_TEST_OPTIONAL')).toBe(
        'flag',
      );
    });

    it('should return the trimmed variable when no flag is set', () => {
      driver.given.environment({ ATLAS_TEST_OPTIONAL: ' env ' });

      expect(driver.get.optionalValue('lock', 'ATLAS_TEST_OPTIONAL')).toBe(
        'env',
      );
    });

    it('should return undefined when the variable is unset', () => {
      expect(
        driver.get.optionalValue('lock', 'ATLAS_TEST_OPTIONAL'),
      ).toBeUndefined();
    });

    it('should return undefined when the variable is blank', () => {
      driver.given.environment({ ATLAS_TEST_OPTIONAL: ' ' });

      expect(
        driver.get.optionalValue('lock', 'ATLAS_TEST_OPTIONAL'),
      ).toBeUndefined();
    });
  });

  describe('positiveEnvironmentInteger', () => {
    it('should return undefined when the variable is unset', () => {
      expect(driver.get.positiveInteger('ATLAS_TEST_LIMIT')).toBeUndefined();
    });

    it('should parse the variable when it is a positive integer', () => {
      driver.given.environment({ ATLAS_TEST_LIMIT: '42' });

      expect(driver.get.positiveInteger('ATLAS_TEST_LIMIT')).toBe(42);
    });

    it.each(['0', '-1', '1.5', 'ten'])(
      'should throw when the variable is %s',
      (value) => {
        driver.given.environment({ ATLAS_TEST_LIMIT: value });

        expect(() => driver.get.positiveInteger('ATLAS_TEST_LIMIT')).toThrow(
          'ATLAS_TEST_LIMIT must be a positive safe integer.',
        );
      },
    );
  });

  describe('resolveParallelUploads', () => {
    it('should default to sixteen parallel uploads when nothing is configured', () => {
      expect(driver.get.concurrency()).toBe(16);
    });

    it('should read ATLAS_PARALLEL_UPLOADS when the flag is absent', () => {
      driver.given.environment({ ATLAS_PARALLEL_UPLOADS: '16' });

      expect(driver.get.concurrency()).toBe(16);
    });

    it('should prefer --parallel-uploads over ATLAS_PARALLEL_UPLOADS when both are set', () => {
      driver.given
        .environment({ ATLAS_PARALLEL_UPLOADS: '16' })
        .given.flags(['--parallel-uploads', '2']);

      expect(driver.get.concurrency()).toBe(2);
    });

    it.each(['0', '-1', '1.5', 'true'])(
      'should throw when --parallel-uploads is %s',
      (value) => {
        driver.given.flags([`--parallel-uploads=${value}`]);

        expect(() => driver.get.concurrency()).toThrow(
          '--parallel-uploads must be a positive integer.',
        );
      },
    );

    it('should name the variable when ATLAS_PARALLEL_UPLOADS is invalid', () => {
      driver.given.environment({ ATLAS_PARALLEL_UPLOADS: 'many' });

      expect(() => driver.get.concurrency()).toThrow(
        'ATLAS_PARALLEL_UPLOADS must be a positive integer.',
      );
    });
  });
});
