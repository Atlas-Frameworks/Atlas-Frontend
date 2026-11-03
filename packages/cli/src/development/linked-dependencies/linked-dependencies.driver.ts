import { mkdir, realpath, symlink } from 'node:fs/promises';
import { dirname } from 'node:path';
import { TemporaryDirectory } from '../../shared/fs/fs.testkit.js';

export class LinkedDependenciesDriver {
  private readonly directory = new TemporaryDirectory();

  readonly given = {
    workspace: async () => {
      await this.directory.create('atlas-linked-dependencies-');

      await this.directory.mkdir('app');

      return this;
    },
    dependencies: async (dependencies: Record<string, string>) => {
      await this.directory.writeJson('app/package.json', { dependencies });

      return this;
    },
    workspaceLibrary: async (packageName: string) => {
      await this.directory.mkdir(`libs/${packageName}`);

      await this.linkInstalledPackage({
        packageName,
        target: this.directory.path(`libs/${packageName}`),
      });

      return this;
    },
    hoistedWorkspaceLibrary: async (packageName: string) => {
      await this.directory.mkdir(`libs/${packageName}`);

      const installed = this.directory.path(`node_modules/${packageName}`);

      await mkdir(dirname(installed), { recursive: true });

      await symlink(
        this.directory.path(`libs/${packageName}`),
        installed,
        'dir',
      );

      return this;
    },
    storeLibrary: async (packageName: string) => {
      await this.directory.mkdir(`app/node_modules/.pnpm/${packageName}`);

      await this.linkInstalledPackage({
        packageName,
        target: this.directory.path(`app/node_modules/.pnpm/${packageName}`),
      });

      return this;
    },
    installedLibrary: async (packageName: string) => {
      await this.directory.mkdir(`app/node_modules/${packageName}`);

      return this;
    },
    danglingLibrary: async (packageName: string) => {
      await this.linkInstalledPackage({
        packageName,
        target: this.directory.path(`libs/${packageName}`),
      });

      return this;
    },
  };

  readonly get = {
    projectRoot: () => this.directory.path('app'),
    workspaceLibraryRealDirectory: (packageName: string) =>
      realpath(this.directory.path(`libs/${packageName}`)),
  };

  private async linkInstalledPackage(options: {
    packageName: string;
    target: string;
  }) {
    const installed = this.directory.path(
      `app/node_modules/${options.packageName}`,
    );

    await mkdir(dirname(installed), { recursive: true });

    await symlink(options.target, installed, 'dir');
  }
}
