import { TemporaryDirectory } from '../../shared/fs/fs.testkit.js';

export class LinkedDependenciesModeDriver {
  private readonly directory = new TemporaryDirectory();

  readonly given = {
    project: async () => {
      await this.directory.create('atlas-linked-dependencies-mode-');

      await this.directory.writeJson('package.json', {});

      return this;
    },
    angularServeBuilder: async (builder: string) => {
      await this.directory.writeJson('angular.json', {
        projects: { app: { architect: { serve: { builder } } } },
      });

      return this;
    },
    angularWorkspaceSource: async (source: string) => {
      await this.directory.writeFile('angular.json', source);

      return this;
    },
    nxServeExecutor: async (executor: string) => {
      await this.directory.writeJson('project.json', {
        targets: { serve: { executor } },
      });

      return this;
    },
    builderPackage: async (options: {
      packageName: string;
      builderName: string;
      properties: Record<string, unknown>;
    }) => {
      const root = `node_modules/${options.packageName}`;

      await this.directory.writeJson(`${root}/package.json`, {
        builders: './builders.json',
      });

      await this.directory.writeJson(`${root}/builders.json`, {
        builders: { [options.builderName]: { schema: './build/schema.json' } },
      });

      await this.directory.writeJson(`${root}/build/schema.json`, {
        properties: options.properties,
      });

      return this;
    },
  };

  readonly get = {
    projectRoot: () => this.directory.root,
  };
}
