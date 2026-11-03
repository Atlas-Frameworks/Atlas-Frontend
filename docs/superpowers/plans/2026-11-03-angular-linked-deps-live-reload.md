# Angular Linked Dependency Live Reload Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make `npx atlas dev` reload the page when a linked workspace library changes, for Angular projects on `@angular-architects/native-federation-v4`, with no developer setup and no project file changes.

**Architecture:** A new CLI development unit, `packages/cli/src/development/linked-dependencies/`, picks a mode from the project's Native Federation builder. In upstream mode the session passes `--watch-linked-deps` to the Angular dev server. In Atlas mode the session starts a watcher that, on each library change, writes a symbolic link to the changed file under `.atlas/linked-changes/` and bumps the modification time of `src/main.ts`. Native Federation then rebundles the library. The generators move Angular 21 projects to `^21.2.13`.

**Tech Stack:** TypeScript, Node `fs` and `fs/promises`, Jest 29 under ESM (`--experimental-vm-modules`), `@faker-js/faker`.

**Spec:** `docs/superpowers/specs/2026-11-03-angular-linked-deps-live-reload-design.md`

## Global Constraints

- Upstream mode: the builder `schema.json` declares `watchLinkedDeps`. Flag passed: `--watch-linked-deps`.
- Atlas mode: builder package `@angular-architects/native-federation-v4` whose schema does not declare `watchLinkedDeps`.
- Linked library: a `dependencies` entry whose `node_modules/<name>` is a symbolic link with a real path outside any `node_modules` directory.
- Debounce: 100 ms. Ignore changed paths with a `node_modules` segment.
- Change links: `.atlas/linked-changes/<name with "/" replaced by "__">`, pointing at the changed file. Removed when the session ends.
- Rebuild trigger: set the modification time of `src/main.ts` to now; never change its content.
- Angular 21 generated range: `@angular-architects/native-federation-v4` `^21.2.13`. Other majors keep `^<major>.0.0`.
- React and Vue projects: no change.
- Repo rules: no code comments; blank line before every `return`, before `if`, and around standalone calls; no inferable type annotations; no `as` casts; one options object unless a function takes a single parameter; relative imports in `packages/*` end in `.js`; specs are colocated `*.specs.ts` with a `*.driver.ts` for file system boundaries; real temporary directories, never mocked `node:fs`. Follow `.claude/skills/writing-atlas-tests/SKILL.md` for every spec and driver.
- Run one spec while iterating: `node --experimental-vm-modules node_modules/jest/bin/jest.js --config jest.config.json --testPathPattern='<path stem>'`. Do not pass `--maxWorkers`.

## File Structure

- Create `packages/cli/src/development/linked-dependencies/linked-dependencies.ts`: finds linked libraries of a project.
- Create `packages/cli/src/development/linked-dependencies/linked-dependencies.driver.ts` and `linked-dependencies.specs.ts`.
- Create `packages/cli/src/development/linked-dependencies/linked-dependencies-mode.ts`: reads the serve builder and returns `'upstream' | 'atlas' | 'none'`.
- Create `packages/cli/src/development/linked-dependencies/linked-dependencies-mode.driver.ts` and `linked-dependencies-mode.specs.ts`.
- Create `packages/cli/src/development/linked-dependencies/linked-dependencies-watcher.ts`: Atlas mode watcher.
- Create `packages/cli/src/development/linked-dependencies/linked-dependencies-watcher.driver.ts` and `linked-dependencies-watcher.specs.ts`.
- Create `packages/cli/src/development/linked-dependencies/index.ts`: barrel.
- Modify `packages/cli/src/development/session-runner/session-runner.ts`, its driver, and its spec: choose the mode, pass the flag, start and close the watcher.
- Modify `packages/generators/src/angular/federation/angular-federation.ts` and `packages/generators/src/angular/package/angular-package-generator.ts`, plus `angular-package-generator.specs.ts`: Angular 21 range.
- Modify `docs/guides/workspaces-and-ci.md`, `docs/guides/local-development.md`, `docs/guides/angular/troubleshooting.md`.

---

### Task 1: Find linked libraries

**Files:**
- Create: `packages/cli/src/development/linked-dependencies/linked-dependencies.ts`
- Create: `packages/cli/src/development/linked-dependencies/linked-dependencies.driver.ts`
- Test: `packages/cli/src/development/linked-dependencies/linked-dependencies.specs.ts`

**Interfaces:**
- Produces: `interface LinkedDependency { readonly packageName: string; readonly realDirectory: string }` and `findLinkedDependencies(projectRoot: string): Promise<LinkedDependency[]>`.

- [ ] **Step 1: Write the driver**

```ts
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
```

- [ ] **Step 2: Write the failing spec**

```ts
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
    expect(await findLinkedDependencies(driver.get.projectRoot())).toStrictEqual([]);
  });

  it('should return no libraries when the declared dependency is not installed', async () => {
    const packageName = faker.string.alpha({ length: 10, casing: 'lower' });

    await driver.given.dependencies({ [packageName]: 'workspace:*' });

    expect(await findLinkedDependencies(driver.get.projectRoot())).toStrictEqual([]);
  });

  it('should return no libraries when the dependency is installed as a plain directory', async () => {
    const packageName = faker.string.alpha({ length: 10, casing: 'lower' });

    await (await driver.given.dependencies({ [packageName]: faker.system.semver() })).given.installedLibrary(packageName);

    expect(await findLinkedDependencies(driver.get.projectRoot())).toStrictEqual([]);
  });

  it('should return no libraries when the dependency links into node_modules', async () => {
    const packageName = faker.string.alpha({ length: 10, casing: 'lower' });

    await (await driver.given.dependencies({ [packageName]: faker.system.semver() })).given.storeLibrary(packageName);

    expect(await findLinkedDependencies(driver.get.projectRoot())).toStrictEqual([]);
  });

  it('should return no libraries when the dependency link points to a missing folder', async () => {
    const packageName = faker.string.alpha({ length: 10, casing: 'lower' });

    await (await driver.given.dependencies({ [packageName]: 'workspace:*' })).given.danglingLibrary(packageName);

    expect(await findLinkedDependencies(driver.get.projectRoot())).toStrictEqual([]);
  });

  it('should return the real directory when the dependency links outside node_modules', async () => {
    const packageName = `@${faker.string.alpha({ length: 6, casing: 'lower' })}/${faker.string.alpha({ length: 6, casing: 'lower' })}`;

    await (await driver.given.dependencies({ [packageName]: 'workspace:*' })).given.workspaceLibrary(packageName);

    expect(await findLinkedDependencies(driver.get.projectRoot())).toStrictEqual([
      {
        packageName,
        realDirectory: await driver.get.workspaceLibraryRealDirectory(packageName),
      },
    ]);
  });
});
```

- [ ] **Step 3: Run the spec and confirm it fails**

Run: `node --experimental-vm-modules node_modules/jest/bin/jest.js --config jest.config.json --testPathPattern='packages/cli/src/development/linked-dependencies/linked-dependencies.specs'`
Expected: FAIL, `Cannot find module './linked-dependencies.js'`.

- [ ] **Step 4: Implement**

```ts
import { lstat, realpath } from 'node:fs/promises';
import { join, sep } from 'node:path';
import { readJsonFile } from '../../shared/index.js';

export interface LinkedDependency {
  readonly packageName: string;
  readonly realDirectory: string;
}

interface ProjectPackageJson {
  readonly dependencies?: Readonly<Record<string, string>>;
}

export async function findLinkedDependencies(
  projectRoot: string,
): Promise<LinkedDependency[]> {
  const packageJson = await readJsonFile<ProjectPackageJson>(
    join(projectRoot, 'package.json'),
  );
  const packageNames = Object.keys(packageJson?.dependencies ?? {});
  const dependencies = await Promise.all(
    packageNames.map((packageName) =>
      describeLinkedDependency({ projectRoot, packageName }),
    ),
  );

  return dependencies.filter((dependency) => dependency !== undefined);
}

async function describeLinkedDependency(options: {
  projectRoot: string;
  packageName: string;
}): Promise<LinkedDependency | undefined> {
  const installedDirectory = join(
    options.projectRoot,
    'node_modules',
    options.packageName,
  );
  const stats = await lstat(installedDirectory).catch(() => undefined);

  if (!stats?.isSymbolicLink()) return undefined;

  const realDirectory = await realpath(installedDirectory).catch(
    () => undefined,
  );

  if (!realDirectory || realDirectory.split(sep).includes('node_modules'))
    return undefined;

  return { packageName: options.packageName, realDirectory };
}
```

- [ ] **Step 5: Run the spec and confirm it passes**

Run the Step 3 command. Expected: 6 passed.

- [ ] **Step 6: Commit**

```bash
git add packages/cli/src/development/linked-dependencies/linked-dependencies.ts packages/cli/src/development/linked-dependencies/linked-dependencies.driver.ts packages/cli/src/development/linked-dependencies/linked-dependencies.specs.ts
git commit -m "feat(cli): detect linked workspace libraries of a project"
```

---

### Task 2: Choose the linked dependency mode

**Files:**
- Create: `packages/cli/src/development/linked-dependencies/linked-dependencies-mode.ts`
- Create: `packages/cli/src/development/linked-dependencies/linked-dependencies-mode.driver.ts`
- Test: `packages/cli/src/development/linked-dependencies/linked-dependencies-mode.specs.ts`

**Interfaces:**
- Produces: `type LinkedDependenciesMode = 'upstream' | 'atlas' | 'none'` and `resolveLinkedDependenciesMode(projectRoot: string): Promise<LinkedDependenciesMode>`.

- [ ] **Step 1: Write the driver**

The driver writes a project with an `angular.json` or an Nx `project.json`, and a fake builder package under `node_modules` with `package.json` → `builders.json` → `schema.json`.

```ts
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
```

- [ ] **Step 2: Write the failing spec**

```ts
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
    expect(await resolveLinkedDependenciesMode(driver.get.projectRoot())).toBe('none');
  });

  it('should return none when the serve builder package is not installed', async () => {
    await driver.given.angularServeBuilder(`@${faker.string.alpha(8)}/${faker.string.alpha(8)}:build`);

    expect(await resolveLinkedDependenciesMode(driver.get.projectRoot())).toBe('none');
  });

  it('should return upstream when the serve builder schema declares watchLinkedDeps', async () => {
    const packageName = `@${faker.string.alpha({ length: 8, casing: 'lower' })}/${faker.string.alpha({ length: 8, casing: 'lower' })}`;
    const builderName = faker.string.alpha({ length: 6, casing: 'lower' });

    await (await driver.given.angularServeBuilder(`${packageName}:${builderName}`)).given.builderPackage({
      packageName,
      builderName,
      properties: { watchLinkedDeps: { type: 'boolean' } },
    });

    expect(await resolveLinkedDependenciesMode(driver.get.projectRoot())).toBe('upstream');
  });

  it('should return upstream when the nx serve executor schema declares watchLinkedDeps', async () => {
    const packageName = `@${faker.string.alpha({ length: 8, casing: 'lower' })}/${faker.string.alpha({ length: 8, casing: 'lower' })}`;
    const builderName = faker.string.alpha({ length: 6, casing: 'lower' });

    await (await driver.given.nxServeExecutor(`${packageName}:${builderName}`)).given.builderPackage({
      packageName,
      builderName,
      properties: { watchLinkedDeps: { type: 'boolean' } },
    });

    expect(await resolveLinkedDependenciesMode(driver.get.projectRoot())).toBe('upstream');
  });

  it('should return atlas when native-federation-v4 schema does not declare watchLinkedDeps', async () => {
    await (await driver.given.angularServeBuilder('@angular-architects/native-federation-v4:build')).given.builderPackage({
      packageName: '@angular-architects/native-federation-v4',
      builderName: 'build',
      properties: { dev: { type: 'boolean' } },
    });

    expect(await resolveLinkedDependenciesMode(driver.get.projectRoot())).toBe('atlas');
  });

  it('should return none when another builder schema does not declare watchLinkedDeps', async () => {
    const packageName = `@${faker.string.alpha({ length: 8, casing: 'lower' })}/${faker.string.alpha({ length: 8, casing: 'lower' })}`;

    await (await driver.given.angularServeBuilder(`${packageName}:build`)).given.builderPackage({
      packageName,
      builderName: 'build',
      properties: { dev: { type: 'boolean' } },
    });

    expect(await resolveLinkedDependenciesMode(driver.get.projectRoot())).toBe('none');
  });
});
```

- [ ] **Step 3: Run the spec and confirm it fails**

Run: `node --experimental-vm-modules node_modules/jest/bin/jest.js --config jest.config.json --testPathPattern='packages/cli/src/development/linked-dependencies/linked-dependencies-mode.specs'`
Expected: FAIL, `Cannot find module './linked-dependencies-mode.js'`.

- [ ] **Step 4: Implement**

```ts
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { readJsonFile } from '../../shared/index.js';

export type LinkedDependenciesMode = 'upstream' | 'atlas' | 'none';

const ATLAS_MODE_BUILDER_PACKAGE = '@angular-architects/native-federation-v4';

interface AngularWorkspaceJson {
  readonly projects?: Readonly<
    Record<string, { readonly architect?: { readonly serve?: { readonly builder?: string } } }>
  >;
}

interface NxProjectJson {
  readonly targets?: { readonly serve?: { readonly executor?: string } };
}

interface BuilderPackageJson {
  readonly builders?: string;
}

interface BuildersJson {
  readonly builders?: Readonly<Record<string, { readonly schema?: string }>>;
}

interface BuilderSchemaJson {
  readonly properties?: Readonly<Record<string, unknown>>;
}

export async function resolveLinkedDependenciesMode(
  projectRoot: string,
): Promise<LinkedDependenciesMode> {
  const builder = await readServeBuilder(projectRoot);

  if (!builder) return 'none';

  const separator = builder.lastIndexOf(':');
  const packageName = builder.slice(0, separator);
  const builderName = builder.slice(separator + 1);
  const schema = await readBuilderSchema({ projectRoot, packageName, builderName });

  if (schema?.properties?.['watchLinkedDeps']) return 'upstream';

  return packageName === ATLAS_MODE_BUILDER_PACKAGE ? 'atlas' : 'none';
}

async function readServeBuilder(projectRoot: string): Promise<string | undefined> {
  const angularWorkspace = await readJsonFile<AngularWorkspaceJson>(
    join(projectRoot, 'angular.json'),
  );
  const angularBuilder = Object.values(angularWorkspace?.projects ?? {}).find(
    (project) => project.architect?.serve?.builder,
  )?.architect?.serve?.builder;

  if (angularBuilder) return angularBuilder;

  const nxProject = await readJsonFile<NxProjectJson>(join(projectRoot, 'project.json'));

  return nxProject?.targets?.serve?.executor;
}

async function readBuilderSchema(options: {
  projectRoot: string;
  packageName: string;
  builderName: string;
}): Promise<BuilderSchemaJson | undefined> {
  const requireFromProject = createRequire(join(options.projectRoot, 'package.json'));
  const packagePath = (requireFromProject.resolve.paths(options.packageName) ?? [])
    .map((directory) => join(directory, options.packageName, 'package.json'))
    .find((candidate) => existsSync(candidate));

  if (!packagePath) return undefined;

  const builderPackage = await readJsonFile<BuilderPackageJson>(packagePath);

  if (!builderPackage?.builders) return undefined;

  const buildersPath = join(dirname(packagePath), builderPackage.builders);
  const builders = await readJsonFile<BuildersJson>(buildersPath);
  const schemaPath = builders?.builders?.[options.builderName]?.schema;

  if (!schemaPath) return undefined;

  return readJsonFile<BuilderSchemaJson>(join(dirname(buildersPath), schemaPath));
}
```

- [ ] **Step 5: Run the spec and confirm it passes**

Run the Step 3 command. Expected: 6 passed.

- [ ] **Step 6: Check against the real packages**

Run from the repo root (downloads to the scratchpad only):

```bash
cd "$(mktemp -d)" && npm pack @angular-architects/native-federation-v4@20.4.3 @angular-architects/native-federation-v4@21.2.17 --silent && for f in *.tgz; do mkdir -p "${f%.tgz}" && tar xzf "$f" -C "${f%.tgz}"; node -e "const p=require('./${f%.tgz}/package/package.json');const b=require('./${f%.tgz}/package/'+p.builders);console.log('$f', b.builders.build.schema)"; done
```

Expected: both print a `schema` path for the `build` builder, which confirms the `package.json` → `builders` → `schema` chain the resolver follows. Delete the temporary directory afterwards.

- [ ] **Step 7: Commit**

```bash
git add packages/cli/src/development/linked-dependencies/linked-dependencies-mode.ts packages/cli/src/development/linked-dependencies/linked-dependencies-mode.driver.ts packages/cli/src/development/linked-dependencies/linked-dependencies-mode.specs.ts
git commit -m "feat(cli): choose linked dependency reload mode from the serve builder"
```

---

### Task 3: Atlas mode watcher

**Files:**
- Create: `packages/cli/src/development/linked-dependencies/linked-dependencies-watcher.ts`
- Create: `packages/cli/src/development/linked-dependencies/linked-dependencies-watcher.driver.ts`
- Create: `packages/cli/src/development/linked-dependencies/index.ts`
- Test: `packages/cli/src/development/linked-dependencies/linked-dependencies-watcher.specs.ts`

**Interfaces:**
- Consumes: `findLinkedDependencies` and `LinkedDependency` from Task 1.
- Produces: `interface LinkedDependenciesWatcher { close(): Promise<void> }` and `startLinkedDependenciesWatcher(projectRoot: string): Promise<LinkedDependenciesWatcher | undefined>`. The barrel `index.ts` exports these plus `resolveLinkedDependenciesMode` and `LinkedDependenciesMode`.

- [ ] **Step 1: Write the driver**

`ui.warning` is mocked the way `process.driver.ts` does it. `when.libraryFileWritten` writes a file inside the linked library and waits up to 1500 ms for the modification time of `src/main.ts` to change.

```ts
import { mkdir, readlink, realpath, stat, symlink, utimes, writeFile } from 'node:fs/promises';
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

export class LinkedDependenciesWatcherDriver {
  private readonly directory = new TemporaryDirectory();
  private readonly packageName = faker.string.alpha({ length: 10, casing: 'lower' });

  constructor() {
    warning.mockReset();
  }

  readonly given = {
    workspace: async () => {
      await this.directory.create('atlas-linked-dependencies-watcher-');
      await this.directory.writeJson('app/package.json', {
        dependencies: { [this.packageName]: 'workspace:*' },
      });

      return this;
    },
    linkedLibrary: async () => {
      await this.directory.mkdir(`libs/${this.packageName}/dist`);
      await mkdir(this.directory.path('app/node_modules'), { recursive: true });
      await symlink(
        this.directory.path(`libs/${this.packageName}`),
        this.directory.path(`app/node_modules/${this.packageName}`),
        'dir',
      );

      return this;
    },
    mainEntryModifiedAt: async (modifiedAt: Date) => {
      await this.directory.writeFile('app/src/main.ts', '');
      await utimes(this.directory.path('app/src/main.ts'), modifiedAt, modifiedAt);

      return this;
    },
  };

  readonly when = {
    libraryFileWritten: async (relativePath: string) => {
      const before = await this.mainEntryModifiedTime();
      const path = this.directory.path(`libs/${this.packageName}/${relativePath}`);

      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, faker.lorem.sentence());
      await this.waitForModifiedTimeChange(before);
    },
  };

  readonly get = {
    projectRoot: () => this.directory.path('app'),
    warningMock: () => warning,
    libraryFile: async (relativePath: string) =>
      join(await realpath(this.directory.path(`libs/${this.packageName}`)), relativePath),
    linkedChangeTarget: () =>
      readlink(this.directory.path(`app/.atlas/linked-changes/${this.packageName}`)),
    linkedChangesDirectoryExists: () =>
      stat(this.directory.path('app/.atlas/linked-changes')).then(() => true, () => false),
    mainEntryModifiedTime: () => this.mainEntryModifiedTime(),
  };

  private async mainEntryModifiedTime() {
    return (await stat(this.directory.path('app/src/main.ts'))).mtimeMs;
  }

  private async waitForModifiedTimeChange(before: number) {
    const deadline = Date.now() + RELOAD_WAIT_MS;

    while (Date.now() < deadline && (await this.mainEntryModifiedTime()) === before) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  }
}
```

- [ ] **Step 2: Write the failing spec**

The spec imports the driver statically and the unit dynamically, so the `ui` mock is registered first.

```ts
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
      await (await driver.given.linkedLibrary()).given.mainEntryModifiedAt(modifiedAt);

      watcher = await startLinkedDependenciesWatcher(driver.get.projectRoot());
    });

    it('should link the change to the changed file when a library file is written', async () => {
      await driver.when.libraryFileWritten('dist/index.js');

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
  });
});
```

- [ ] **Step 3: Run the spec and confirm it fails**

Run: `node --experimental-vm-modules node_modules/jest/bin/jest.js --config jest.config.json --testPathPattern='packages/cli/src/development/linked-dependencies/linked-dependencies-watcher.specs'`
Expected: FAIL, `Cannot find module './linked-dependencies-watcher.js'`.

- [ ] **Step 4: Implement the watcher**

```ts
import { watch, type FSWatcher } from 'node:fs';
import { access, mkdir, rm, symlink, utimes } from 'node:fs/promises';
import { join, sep } from 'node:path';
import { ui } from '../../shared/index.js';
import { findLinkedDependencies, type LinkedDependency } from './linked-dependencies.js';

export interface LinkedDependenciesWatcher {
  close(): Promise<void>;
}

const CHANGE_DEBOUNCE_MS = 100;
const MAIN_ENTRY_PATH = join('src', 'main.ts');
const LINKED_CHANGES_PATH = join('.atlas', 'linked-changes');

export async function startLinkedDependenciesWatcher(
  projectRoot: string,
): Promise<LinkedDependenciesWatcher | undefined> {
  const dependencies = await findLinkedDependencies(projectRoot);

  if (dependencies.length === 0) return undefined;

  const mainEntry = join(projectRoot, MAIN_ENTRY_PATH);

  if (!(await isAccessible(mainEntry))) {
    ui.warning(
      `Linked library changes in ${projectRoot} need an atlas dev restart: ${MAIN_ENTRY_PATH} is missing.`,
    );

    return undefined;
  }

  const changesDirectory = join(projectRoot, LINKED_CHANGES_PATH);
  const changedFiles = new Map<string, string>();
  let reloadTimer: NodeJS.Timeout | undefined;
  let reloadFailed = false;

  const reload = async () => {
    const changes = [...changedFiles];
    changedFiles.clear();

    try {
      await mkdir(changesDirectory, { recursive: true });

      for (const [packageName, file] of changes) {
        if (!(await isAccessible(file))) continue;

        const link = join(changesDirectory, packageName.replaceAll('/', '__'));

        await rm(link, { force: true });
        await symlink(file, link);
      }

      const now = new Date();

      await utimes(mainEntry, now, now);
    } catch {
      if (reloadFailed) return;

      reloadFailed = true;
      ui.warning('Atlas could not reload linked library changes. Restart atlas dev to load them.');
    }
  };

  const recordChange = (dependency: LinkedDependency, filename: string) => {
    if (filename.split(sep).includes('node_modules')) return;

    changedFiles.set(dependency.packageName, join(dependency.realDirectory, filename));
    clearTimeout(reloadTimer);
    reloadTimer = setTimeout(() => void reload(), CHANGE_DEBOUNCE_MS);
  };

  const watchers = dependencies.flatMap((dependency) =>
    watchDependency({ dependency, onChange: recordChange }),
  );

  return {
    close: async () => {
      clearTimeout(reloadTimer);

      for (const watcher of watchers) watcher.close();

      await rm(changesDirectory, { recursive: true, force: true });
    },
  };
}

function watchDependency(options: {
  dependency: LinkedDependency;
  onChange: (dependency: LinkedDependency, filename: string) => void;
}): FSWatcher[] {
  const { dependency, onChange } = options;

  try {
    const watcher = watch(dependency.realDirectory, { recursive: true }, (_event, filename) => {
      if (filename) onChange(dependency, filename);
    });

    watcher.once('error', () => {
      warnUnwatched(dependency);
      watcher.close();
    });

    return [watcher];
  } catch {
    warnUnwatched(dependency);

    return [];
  }
}

function warnUnwatched(dependency: LinkedDependency): void {
  ui.warning(
    `Atlas cannot watch linked library ${dependency.packageName}. Restart atlas dev to load its changes.`,
  );
}

function isAccessible(path: string): Promise<boolean> {
  return access(path).then(
    () => true,
    () => false,
  );
}
```

- [ ] **Step 5: Add the barrel**

```ts
export {
  findLinkedDependencies,
  type LinkedDependency,
} from './linked-dependencies.js';
export {
  resolveLinkedDependenciesMode,
  type LinkedDependenciesMode,
} from './linked-dependencies-mode.js';
export {
  startLinkedDependenciesWatcher,
  type LinkedDependenciesWatcher,
} from './linked-dependencies-watcher.js';
```

- [ ] **Step 6: Run the spec and confirm it passes**

Run the Step 3 command. Expected: 7 passed. Run it three more times to check that the timing does not flake.

- [ ] **Step 7: Commit**

```bash
git add packages/cli/src/development/linked-dependencies/
git commit -m "feat(cli): watch linked libraries and report their changes to Native Federation"
```

---

### Task 4: Wire the modes into the dev session

**Files:**
- Modify: `packages/cli/src/development/session-runner/session-runner.ts:52-106`
- Modify: `packages/cli/src/development/session-runner/session-runner.driver.ts`
- Test: `packages/cli/src/development/session-runner/session-runner.specs.ts`

**Interfaces:**
- Consumes: `resolveLinkedDependenciesMode(projectRoot)`, `startLinkedDependenciesWatcher(projectRoot)`, `LinkedDependenciesWatcher`, `LinkedDependenciesMode` from `../linked-dependencies/index.js`.

- [ ] **Step 1: Extend the driver**

Register the mock next to the existing ones, before `await import('./session-runner.js')`:

```ts
import type * as LinkedDependenciesModule from '../linked-dependencies/index.js';
import type { AtlasFramework } from '@atlas/schema';

const resolveLinkedDependenciesMode =
  jest.fn<typeof LinkedDependenciesModule.resolveLinkedDependenciesMode>();
const startLinkedDependenciesWatcher =
  jest.fn<typeof LinkedDependenciesModule.startLinkedDependenciesWatcher>();

jest.unstable_mockModule('../linked-dependencies/index.js', () => ({
  resolveLinkedDependenciesMode,
  startLinkedDependenciesWatcher,
}));
```

In the class add the watcher fake and the framework field, reset the mocks in the constructor, and add the givens and gets:

```ts
  private readonly linkedDependenciesWatcher = {
    close: jest.fn<LinkedDependenciesModule.LinkedDependenciesWatcher['close']>(),
  };
  private framework: AtlasFramework = faker.helpers.arrayElement<AtlasFramework>(['angular', 'react', 'vue']);
```

```ts
    resolveLinkedDependenciesMode.mockReset().mockResolvedValue('none');
    startLinkedDependenciesWatcher.mockReset().mockResolvedValue(this.linkedDependenciesWatcher);
```

```ts
    framework: (framework: AtlasFramework) => {
      this.framework = framework;

      return this;
    },
    linkedDependenciesMode: (mode: LinkedDependenciesModule.LinkedDependenciesMode) => {
      resolveLinkedDependenciesMode.mockResolvedValue(mode);

      return this;
    },
```

In `when.run`, pass `config: anAppConfig({ framework: this.framework })`. Add to `get`:

```ts
    projectRoot: () => this.directory.root,
    resolveLinkedDependenciesModeMock: () => resolveLinkedDependenciesMode,
    startLinkedDependenciesWatcherMock: () => startLinkedDependenciesWatcher,
    linkedDependenciesWatcherCloseMock: () => this.linkedDependenciesWatcher.close,
```

- [ ] **Step 2: Write the failing spec cases**

Append to `session-runner.specs.ts`:

```ts
  it('should spawn the dev task with the watch linked deps flag when angular uses upstream mode', async () => {
    driver.given.framework('angular').given.linkedDependenciesMode('upstream');

    await driver.when.run();

    expect(driver.get.spawnMock()).toHaveBeenCalledWith(
      expect.anything(),
      'dev',
      ['--port', '4201', '--watch-linked-deps'],
    );
  });

  it('should start the linked dependencies watcher for the project when angular uses atlas mode', async () => {
    driver.given.framework('angular').given.linkedDependenciesMode('atlas');

    await driver.when.run();

    expect(driver.get.startLinkedDependenciesWatcherMock()).toHaveBeenCalledWith(driver.get.projectRoot());
  });

  it('should close the linked dependencies watcher when the session ends in atlas mode', async () => {
    driver.given.framework('angular').given.linkedDependenciesMode('atlas');

    await driver.when.run();

    expect(driver.get.linkedDependenciesWatcherCloseMock()).toHaveBeenCalledTimes(1);
  });

  const MODES_WITHOUT_WATCHER: LinkedDependenciesMode[] = ['upstream', 'none'];

  it.each(MODES_WITHOUT_WATCHER)(
    'should not start the linked dependencies watcher when angular uses %s mode',
    async (mode) => {
      driver.given.framework('angular').given.linkedDependenciesMode(mode);

      await driver.when.run();

      expect(driver.get.startLinkedDependenciesWatcherMock()).not.toHaveBeenCalled();
    },
  );

  const FRAMEWORKS_WITHOUT_LINKED_RELOAD: AtlasFramework[] = ['react', 'vue'];

  it.each(FRAMEWORKS_WITHOUT_LINKED_RELOAD)(
    'should not resolve a linked dependencies mode when the framework is %s',
    async (framework) => {
      driver.given.framework(framework);

      await driver.when.run();

      expect(driver.get.resolveLinkedDependenciesModeMock()).not.toHaveBeenCalled();
    },
  );
```

Add to the spec imports: `import type { AtlasFramework } from '@atlas/schema';` and `import type { LinkedDependenciesMode } from '../linked-dependencies/index.js';`.

- [ ] **Step 3: Run the spec and confirm the new cases fail**

Run: `node --experimental-vm-modules node_modules/jest/bin/jest.js --config jest.config.json --testPathPattern='packages/cli/src/development/session-runner/session-runner.specs'`
Expected: the new cases FAIL; existing cases still pass.

- [ ] **Step 4: Implement**

In `session-runner.ts`, add the import:

```ts
import {
  resolveLinkedDependenciesMode,
  startLinkedDependenciesWatcher,
  type LinkedDependenciesWatcher,
} from '../linked-dependencies/index.js';
```

Replace the spawn block and the `try` / `finally` with:

```ts
  const linkedDependenciesMode =
    config.framework === 'angular'
      ? await resolveLinkedDependenciesMode(project.root)
      : 'none';
  const frameworkServer = workspace.spawn(project, devTask, [
    ...buildFrameworkServerArguments(config.framework, options.frameworkPort),
    ...(linkedDependenciesMode === 'upstream' ? ['--watch-linked-deps'] : []),
  ]);
  const context: DevSessionRuntime = {
    controlPort,
    controlOrigin,
    registryUrl,
    frameworkServer,
    control,
  };
  let bootstrap: Server | undefined;
  let linkedDependenciesWatcher: LinkedDependenciesWatcher | undefined;

  try {
    if (linkedDependenciesMode === 'atlas') {
      linkedDependenciesWatcher = await startLinkedDependenciesWatcher(project.root);
    }

    await waitForRemoteEntry(options.remoteEntryUrl, frameworkServer);
```

Keep the rest of the `try` and the `catch` as they are. The `finally` becomes:

```ts
  } finally {
    if (bootstrap) await closeServer(bootstrap);

    await linkedDependenciesWatcher?.close();
  }
```

- [ ] **Step 5: Run the spec and confirm it passes**

Run the Step 3 command. Expected: all cases pass.

- [ ] **Step 6: Run the CLI package suite**

Run: `pnpm --filter @atlas/cli test`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add packages/cli/src/development/session-runner/
git commit -m "feat(cli): reload linked Angular libraries during atlas dev"
```

---

### Task 5: Angular 21 generator range

**Files:**
- Modify: `packages/generators/src/angular/federation/angular-federation.ts`
- Modify: `packages/generators/src/angular/package/angular-package-generator.ts:55`
- Test: `packages/generators/src/angular/package/angular-package-generator.specs.ts`

**Interfaces:**
- Produces: `selectNativeFederationRange(profile: AngularVersionProfile): string`.

- [ ] **Step 1: Write the failing spec case**

Add next to the existing native federation cases:

```ts
  it('should pin the v4 native federation package to 21.2.13 when major is 21', () => {
    driver.given
      .profile(anAngularVersionProfile({ major: 21 }))
      .when.packaged();

    expect(
      driver.get.manifest().dependencies['@angular-architects/native-federation-v4'],
    ).toBe('^21.2.13');
  });
```

- [ ] **Step 2: Run the spec and confirm it fails**

Run: `node --experimental-vm-modules node_modules/jest/bin/jest.js --config jest.config.json --testPathPattern='packages/generators/src/angular/package/angular-package-generator.specs'`
Expected: FAIL, received `^21.0.0`.

- [ ] **Step 3: Implement**

In `angular-federation.ts` add:

```ts
export function selectNativeFederationRange(
  profile: AngularVersionProfile,
): string {
  return profile.major === 21 ? '^21.2.13' : `^${profile.major}.0.0`;
}
```

In `angular-package-generator.ts` import it next to `selectNativeFederationPackage` and replace line 55:

```ts
      [selectNativeFederationPackage(profile)]: selectNativeFederationRange(profile),
```

- [ ] **Step 4: Run the spec and the package suite**

Run the Step 2 command, then `pnpm --filter @atlas/generators test`.
Expected: PASS. The existing `^20.0.0` and `^22.0.0` cases still pass.

- [ ] **Step 5: Commit**

```bash
git add packages/generators/src/angular/
git commit -m "feat(generators): require native-federation-v4 21.2.13 for Angular 21"
```

---

### Task 6: Documentation

**Files:**
- Modify: `docs/guides/workspaces-and-ci.md` (section "Developing local packages")
- Modify: `docs/guides/local-development.md` (section "Edit a local library")
- Modify: `docs/guides/angular/troubleshooting.md` (entry for a local workspace library that does not update)

- [ ] **Step 1: Update "Developing local packages"**

Replace the "Expected result" note and add a subsection after it:

```md
> **Expected result:** When you change a visible part of the library, the App shows the change after the library rebuilds. You do not restart `npx atlas dev`.

### Linked libraries in Angular projects

For Angular projects on `@angular-architects/native-federation-v4`, `npx atlas dev` reloads the page when a linked library's build output changes. A library is linked when the project's `node_modules` entry for it is a symbolic link to a folder outside `node_modules`, which is the case for `workspace:` dependencies and `npm link`.

- On `@angular-architects/native-federation-v4` 21.2.13 or later, Atlas turns on the builder's `watchLinkedDeps` option.
- On earlier versions, Atlas watches the library itself. While `atlas dev` runs, it writes links under `.atlas/linked-changes/` and updates the modification time of `src/main.ts` to start a rebuild. It does not change file contents, and `.atlas/` is ignored by git.

Projects on the older `@angular-architects/native-federation` package, and a plain `ng serve`, still need a restart to load library changes.
```

- [ ] **Step 2: Update "Edit a local library"**

Append to the section:

```md
In Angular projects on `@angular-architects/native-federation-v4`, library changes reload the page without a restart. See [Linked libraries in Angular projects](workspaces-and-ci.md#linked-libraries-in-angular-projects).
```

- [ ] **Step 3: Update the Angular troubleshooting entry**

Add before "A successful rebuild message does not guarantee...":

```md
Under `npx atlas dev`, linked library changes reload automatically for projects on `@angular-architects/native-federation-v4`. They still need a restart when:

- the project uses the older `@angular-architects/native-federation` package, or you run `ng serve` directly,
- `src/main.ts` is missing (Atlas prints a warning when the session starts),
- Atlas cannot watch the library or write `.atlas/linked-changes/` (Atlas prints a warning).
```

- [ ] **Step 4: Commit**

```bash
git add docs/guides/workspaces-and-ci.md docs/guides/local-development.md docs/guides/angular/troubleshooting.md
git commit -m "docs: describe linked library reload in Angular projects"
```

---

### Task 7: Verify end to end

**Files:** none in the repository. Work in a temporary directory and delete it afterwards.

- [ ] **Step 1: Build the CLI and the generators**

Run: `pnpm --filter @atlas/generators build && pnpm --filter @atlas/cli build`
Expected: both succeed.

- [ ] **Step 2: Create a scratch pnpm workspace with a linked library**

In a temporary directory `$S`:

- `package.json`: `{ "name": "spike-root", "private": true, "pnpm": { "overrides": { "@atlas/sdk": "link:<repo>/packages/sdk", "@atlas/schema": "link:<repo>/packages/schema", "@atlas/cli": "link:<repo>/packages/cli", "@atlas/runtime": "link:<repo>/packages/runtime" } } }`
- `pnpm-workspace.yaml`: packages `apps/*` and `libs/*`.
- `libs/spike-lib/package.json`: `{ "name": "@spike/lib", "version": "0.0.1", "type": "module", "exports": { ".": { "types": "./dist/index.d.ts", "default": "./dist/index.js" } } }`, with `dist/index.js` exporting `spikeLabel = "label-v1"` and `dist/index.d.ts` declaring it.

- [ ] **Step 3: Generate an Angular 20 App and an Angular 21 App**

```bash
node <repo>/packages/cli/dist/cli/entrypoint/entrypoint.js g app apps/app-20 --framework angular --framework-version 20.3.0 --no-routing --style css --host-id spike-host --skip-install --no-input
```

```bash
node <repo>/packages/cli/dist/cli/entrypoint/entrypoint.js g app apps/app-21 --framework angular --framework-version 21.2.0 --no-routing --style css --host-id spike-host --skip-install --no-input
```

Add `"@spike/lib": "workspace:*"` to both apps' dependencies, import `spikeLabel` in each `src/entry.ts` and assign it to `globalThis`, then run `pnpm install`. Confirm `apps/app-21/package.json` has `@angular-architects/native-federation-v4` `^21.2.13`.

- [ ] **Step 4: Check each App under atlas dev**

For each App, from `$S`: `node <repo>/packages/cli/dist/cli/entrypoint/entrypoint.js dev <app> --no-open`. When it is ready:

1. Read `remoteEntry.json` from the App's dev server port and note the `@spike/lib` `outFileName`.
2. Change `libs/spike-lib/dist/index.js` to `label-v2`. Wait 10 seconds.
3. Read `remoteEntry.json` again and fetch the new `@spike/lib` file. Expected: it contains `label-v2`.
4. Change it to `label-v3` and repeat. Expected: `label-v3`.
5. For `app-20`, confirm `.atlas/linked-changes/` exists while running and is gone after stopping `atlas dev`.

- [ ] **Step 5: Clean up**

Stop both sessions, delete `$S`, and confirm `git status` in the repository shows only the changes from Tasks 1 to 6.

- [ ] **Step 6: Run the full suites and refresh the graph**

Run: `pnpm --filter @atlas/cli test && pnpm --filter @atlas/generators test`, then `graphify update .`.
Expected: PASS. Commit the graphify output only if the repository already tracks it: `git add graphify-out && git commit -m "chore: refresh graphify output"`.
