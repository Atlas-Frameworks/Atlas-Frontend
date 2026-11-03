import { faker } from '@faker-js/faker';
import { LinkedDependenciesDriver } from './linked-dependencies.driver.js';
import { findLinkedDependencies } from './linked-dependencies.js';

describe('findLinkedDependencies', () => {
  let driver: LinkedDependenciesDriver;

  beforeEach(async () => {
    driver = new LinkedDependenciesDriver();

    await driver.given.workspace();
  });

  it('should return no libraries when the project has no package.json', async () => {
    expect(
      await findLinkedDependencies(driver.get.projectRoot()),
    ).toStrictEqual([]);
  });

  it('should return no libraries when the declared dependency is not installed', async () => {
    const packageName = faker.string.alpha({ length: 10, casing: 'lower' });

    await driver.given.dependencies({ [packageName]: faker.system.semver() });

    expect(
      await findLinkedDependencies(driver.get.projectRoot()),
    ).toStrictEqual([]);
  });

  it('should return no libraries when the dependency is installed as a plain directory', async () => {
    const packageName = faker.string.alpha({ length: 10, casing: 'lower' });

    await driver.given.dependencies({ [packageName]: faker.system.semver() });
    await driver.given.installedLibrary(packageName);

    expect(
      await findLinkedDependencies(driver.get.projectRoot()),
    ).toStrictEqual([]);
  });

  it('should return no libraries when the dependency links into node_modules', async () => {
    const packageName = faker.string.alpha({ length: 10, casing: 'lower' });

    await driver.given.dependencies({ [packageName]: faker.system.semver() });
    await driver.given.storeLibrary(packageName);

    expect(
      await findLinkedDependencies(driver.get.projectRoot()),
    ).toStrictEqual([]);
  });

  it('should return no libraries when the dependency link points to a missing folder', async () => {
    const packageName = faker.string.alpha({ length: 10, casing: 'lower' });

    await driver.given.dependencies({ [packageName]: faker.system.semver() });
    await driver.given.danglingLibrary(packageName);

    expect(
      await findLinkedDependencies(driver.get.projectRoot()),
    ).toStrictEqual([]);
  });

  it('should return the real directory when the dependency links outside node_modules', async () => {
    const packageName = `@${faker.string.alpha({ length: 6, casing: 'lower' })}/${faker.string.alpha({ length: 6, casing: 'lower' })}`;

    await driver.given.dependencies({ [packageName]: faker.system.semver() });
    await driver.given.workspaceLibrary(packageName);

    expect(
      await findLinkedDependencies(driver.get.projectRoot()),
    ).toStrictEqual([
      {
        packageName,
        realDirectory:
          await driver.get.workspaceLibraryRealDirectory(packageName),
      },
    ]);
  });

  it('should return the real directory when the dependency is linked from a parent node_modules', async () => {
    const packageName = `@${faker.string.alpha({ length: 6, casing: 'lower' })}/${faker.string.alpha({ length: 6, casing: 'lower' })}`;

    await driver.given.dependencies({ [packageName]: faker.system.semver() });
    await driver.given.hoistedWorkspaceLibrary(packageName);

    expect(
      await findLinkedDependencies(driver.get.projectRoot()),
    ).toStrictEqual([
      {
        packageName,
        realDirectory:
          await driver.get.workspaceLibraryRealDirectory(packageName),
      },
    ]);
  });
});
