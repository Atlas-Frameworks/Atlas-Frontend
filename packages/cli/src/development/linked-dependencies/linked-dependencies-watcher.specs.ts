import { LinkedDependenciesWatcherDriver } from './linked-dependencies-watcher.driver.js';
import type { LinkedDependenciesWatcher } from './linked-dependencies-watcher.js';

const { startLinkedDependenciesWatcher } = await import('./linked-dependencies-watcher.js');

describe('startLinkedDependenciesWatcher', () => {
  let driver: LinkedDependenciesWatcherDriver;
  let watcher: LinkedDependenciesWatcher | undefined;

  beforeEach(async () => {
    driver = new LinkedDependenciesWatcherDriver();
    watcher = undefined;

    await driver.given.workspace();
  });

  afterEach(async () => {
    await watcher?.close();
  });

  it('should return no watcher when the project has no linked library', async () => {
    expect(await startLinkedDependenciesWatcher(driver.get.projectRoot())).toBeUndefined();
  });

  describe('when the project links a library and has no main entry', () => {
    beforeEach(async () => {
      await driver.given.linkedLibrary();
    });

    it('should return no watcher when src/main.ts is missing', async () => {
      expect(await startLinkedDependenciesWatcher(driver.get.projectRoot())).toBeUndefined();
    });

    it('should warn once when src/main.ts is missing', async () => {
      await startLinkedDependenciesWatcher(driver.get.projectRoot());

      expect(driver.get.warningMock()).toHaveBeenCalledTimes(1);
    });
  });

  describe('when the project links a library and has a main entry', () => {
    const modifiedAt = new Date('2000-01-01T00:00:00Z');

    beforeEach(async () => {
      await driver.given.linkedLibrary();
      await driver.given.mainEntryModifiedAt(modifiedAt);

      watcher = await startLinkedDependenciesWatcher(driver.get.projectRoot());
    });

    it('should link the change to the changed file when a library file is written', async () => {
      await driver.when.libraryFileWritten('dist/index.js');

      expect(await driver.get.linkedChangeTarget()).toBe(await driver.get.libraryFile('dist/index.js'));
    });

    it('should link the change to the changed file when a directory change follows it', async () => {
      await driver.when.libraryFileWrittenThenDirectoryCreated('dist/index.js', 'dist/chunks');

      expect(await driver.get.linkedChangeTarget()).toBe(await driver.get.libraryFile('dist/index.js'));
    });

    it('should move the main entry modification time forward when a library file is written', async () => {
      await driver.when.libraryFileWritten('dist/index.js');

      expect(await driver.get.mainEntryModifiedTime()).toBeGreaterThan(modifiedAt.getTime());
    });

    it('should keep the main entry modification time when a file under node_modules is written', async () => {
      await driver.when.libraryFileWritten('node_modules/dependency/index.js');

      expect(await driver.get.mainEntryModifiedTime()).toBe(modifiedAt.getTime());
    });

    it('should remove the linked changes directory when the watcher is closed', async () => {
      await driver.when.libraryFileWritten('dist/index.js');
      await watcher?.close();

      expect(await driver.get.linkedChangesDirectoryExists()).toBe(false);
    });

    it('should remove the linked changes directory when the watcher is closed during a reload', async () => {
      await driver.when.libraryFileWrittenWithoutWaiting('dist/index.js');
      await watcher?.close();

      expect(await driver.get.linkedChangesDirectoryExists()).toBe(false);
    });
  });
});
