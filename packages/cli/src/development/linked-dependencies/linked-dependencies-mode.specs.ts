import { faker } from '@faker-js/faker';
import { LinkedDependenciesModeDriver } from './linked-dependencies-mode.driver.js';
import { resolveLinkedDependenciesMode } from './linked-dependencies-mode.js';

describe('resolveLinkedDependenciesMode', () => {
  let driver: LinkedDependenciesModeDriver;

  beforeEach(async () => {
    driver = new LinkedDependenciesModeDriver();

    await driver.given.project();
  });

  it('should return none when the project has no angular.json and no project.json', async () => {
    expect(await resolveLinkedDependenciesMode(driver.get.projectRoot())).toBe(
      'none',
    );
  });

  it('should return none when the serve builder package is not installed', async () => {
    await driver.given.angularServeBuilder(
      `@${faker.string.alpha(8)}/${faker.string.alpha(8)}:build`,
    );

    expect(await resolveLinkedDependenciesMode(driver.get.projectRoot())).toBe(
      'none',
    );
  });

  it('should return none when angular.json is not valid JSON', async () => {
    await driver.given.angularWorkspaceSource(`{ ${faker.string.alpha(10)}`);

    expect(await resolveLinkedDependenciesMode(driver.get.projectRoot())).toBe(
      'none',
    );
  });

  it('should return upstream when the serve builder schema declares watchLinkedDeps', async () => {
    const packageName = `@${faker.string.alpha({ length: 8, casing: 'lower' })}/${faker.string.alpha({ length: 8, casing: 'lower' })}`;
    const builderName = faker.string.alpha({ length: 6, casing: 'lower' });

    await driver.given.angularServeBuilder(`${packageName}:${builderName}`);
    await driver.given.builderPackage({
      packageName,
      builderName,
      properties: { watchLinkedDeps: { type: 'boolean' } },
    });

    expect(await resolveLinkedDependenciesMode(driver.get.projectRoot())).toBe(
      'upstream',
    );
  });

  it('should return upstream when the nx serve executor schema declares watchLinkedDeps', async () => {
    const packageName = `@${faker.string.alpha({ length: 8, casing: 'lower' })}/${faker.string.alpha({ length: 8, casing: 'lower' })}`;
    const builderName = faker.string.alpha({ length: 6, casing: 'lower' });

    await driver.given.nxServeExecutor(`${packageName}:${builderName}`);
    await driver.given.builderPackage({
      packageName,
      builderName,
      properties: { watchLinkedDeps: { type: 'boolean' } },
    });

    expect(await resolveLinkedDependenciesMode(driver.get.projectRoot())).toBe(
      'upstream',
    );
  });

  it('should return atlas when native-federation-v4 schema does not declare watchLinkedDeps', async () => {
    await driver.given.angularServeBuilder(
      '@angular-architects/native-federation-v4:build',
    );
    await driver.given.builderPackage({
      packageName: '@angular-architects/native-federation-v4',
      builderName: 'build',
      properties: { dev: { type: 'boolean' } },
    });

    expect(await resolveLinkedDependenciesMode(driver.get.projectRoot())).toBe(
      'atlas',
    );
  });

  it('should return upstream when native-federation-v4 schema declares watchLinkedDeps', async () => {
    await driver.given.angularServeBuilder(
      '@angular-architects/native-federation-v4:build',
    );
    await driver.given.builderPackage({
      packageName: '@angular-architects/native-federation-v4',
      builderName: 'build',
      properties: { watchLinkedDeps: { type: 'boolean' } },
    });

    expect(await resolveLinkedDependenciesMode(driver.get.projectRoot())).toBe(
      'upstream',
    );
  });

  it('should return none when another builder schema does not declare watchLinkedDeps', async () => {
    const packageName = `@${faker.string.alpha({ length: 8, casing: 'lower' })}/${faker.string.alpha({ length: 8, casing: 'lower' })}`;

    await driver.given.angularServeBuilder(`${packageName}:build`);
    await driver.given.builderPackage({
      packageName,
      builderName: 'build',
      properties: { dev: { type: 'boolean' } },
    });

    expect(await resolveLinkedDependenciesMode(driver.get.projectRoot())).toBe(
      'none',
    );
  });

  it('should return none when the serve builder has no builder name', async () => {
    const packageName = faker.string.alpha({ length: 8, casing: 'lower' });
    const builder = `${packageName}${faker.string.alpha({ length: 1, casing: 'lower' })}`;

    await driver.given.angularServeBuilder(builder);
    await driver.given.builderPackage({
      packageName,
      builderName: builder,
      properties: { watchLinkedDeps: { type: 'boolean' } },
    });

    expect(await resolveLinkedDependenciesMode(driver.get.projectRoot())).toBe(
      'none',
    );
  });
});
