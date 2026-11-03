import {
  mkdir,
  readlink,
  realpath,
  stat,
  symlink,
  utimes,
  writeFile,
} from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { faker } from '@faker-js/faker';
import { jest } from '@jest/globals';
import type * as UiModule from '../../shared/ui/ui.js';
import { TemporaryDirectory } from '../../shared/fs/fs.testkit.js';

const uiModule = await import('../../shared/ui/ui.js');
const warning = jest.fn<typeof UiModule.ui.warning>();

jest.unstable_mockModule('../../shared/ui/ui.js', () => ({
  ...uiModule,
  ui: { ...uiModule.ui, warning },
}));

const RELOAD_WAIT_MS = 1500;
const SETTLE_WAIT_MS = 600;

export class LinkedDependenciesWatcherDriver {
  private readonly directory = new TemporaryDirectory();
  private packageName = faker.string.alpha({ length: 10, casing: 'lower' });

  constructor() {
    warning.mockReset();
  }

  readonly given = {
    workspace: async () => {
      await this.directory.create('atlas-linked-dependencies-watcher-');

      await this.writeProjectPackageJson();

      return this;
    },
    packageName: async (packageName: string) => {
      this.packageName = packageName;

      await this.writeProjectPackageJson();

      return this;
    },
    linkedLibrary: async () => {
      const installed = this.directory.path(
        `app/node_modules/${this.packageName}`,
      );

      await this.directory.mkdir(`libs/${this.packageName}/dist`);

      await mkdir(dirname(installed), { recursive: true });

      await symlink(
        this.directory.path(`libs/${this.packageName}`),
        installed,
        'dir',
      );

      return this;
    },
    regularFileAtAtlasDirectory: async () => {
      await this.directory.writeFile('app/.atlas', '');

      return this;
    },
    mainEntryModifiedAt: async (modifiedAt: Date) => {
      await this.directory.writeFile('app/src/main.ts', '');

      await utimes(
        this.directory.path('app/src/main.ts'),
        modifiedAt,
        modifiedAt,
      );

      return this;
    },
  };

  readonly when = {
    libraryFileWritten: async (relativePath: string) => {
      const before = await this.mainEntryModifiedTime();

      await this.writeLibraryFile(relativePath);

      await this.waitForModifiedTimeChange(before);
    },
    libraryFileWrittenThenDirectoryCreated: async (options: {
      filePath: string;
      directoryPath: string;
    }) => {
      const before = await this.mainEntryModifiedTime();

      await this.writeLibraryFile(options.filePath);

      await mkdir(
        this.directory.path(
          `libs/${this.packageName}/${options.directoryPath}`,
        ),
        {
          recursive: true,
        },
      );

      await this.waitForModifiedTimeChange(before);
    },
    libraryFileWrittenWithoutWaiting: (relativePath: string) =>
      this.writeLibraryFile(relativePath),
    libraryFileWrittenAndSettled: async (relativePath: string) => {
      await this.writeLibraryFile(relativePath);

      await new Promise((resolve) => setTimeout(resolve, SETTLE_WAIT_MS));
    },
  };

  readonly get = {
    projectRoot: () => this.directory.path('app'),
    warningMock: () => warning,
    libraryFile: async (relativePath: string) =>
      join(
        await realpath(this.directory.path(`libs/${this.packageName}`)),
        relativePath,
      ),
    linkedChangeTarget: () =>
      readlink(
        this.directory.path(
          `app/.atlas/linked-changes/${this.packageName.replaceAll('/', '__')}`,
        ),
      ),
    linkedChangesDirectoryExists: () =>
      stat(this.directory.path('app/.atlas/linked-changes')).then(
        () => true,
        () => false,
      ),
    mainEntryModifiedTime: () => this.mainEntryModifiedTime(),
  };

  private writeProjectPackageJson() {
    return this.directory.writeJson('app/package.json', {
      dependencies: { [this.packageName]: 'workspace:*' },
    });
  }

  private async mainEntryModifiedTime() {
    return (await stat(this.directory.path('app/src/main.ts'))).mtimeMs;
  }

  private async writeLibraryFile(relativePath: string) {
    const path = this.directory.path(
      `libs/${this.packageName}/${relativePath}`,
    );

    await mkdir(dirname(path), { recursive: true });

    await writeFile(path, faker.lorem.sentence());
  }

  private async waitForModifiedTimeChange(before: number) {
    const deadline = Date.now() + RELOAD_WAIT_MS;

    while (
      Date.now() < deadline &&
      (await this.mainEntryModifiedTime()) === before
    ) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  }
}
