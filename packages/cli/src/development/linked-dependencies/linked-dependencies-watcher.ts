import { watch, type FSWatcher } from 'node:fs';
import { access, mkdir, rm, stat, symlink, utimes } from 'node:fs/promises';
import { join, sep } from 'node:path';
import { ui } from '../../shared/index.js';
import {
  findLinkedDependencies,
  type LinkedDependency,
} from './linked-dependencies.js';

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
  const changedFiles = new Map<string, string[]>();
  let reloadTimer: NodeJS.Timeout | undefined;
  let reloadFailed = false;
  let closed = false;
  let reloading = Promise.resolve();

  const reload = async () => {
    if (closed) return;

    const changes = [...changedFiles];

    changedFiles.clear();

    try {
      let linked = false;

      await mkdir(changesDirectory, { recursive: true });

      for (const [packageName, files] of changes) {
        const file = await findLastFile(files);

        if (!file) continue;

        const link = join(changesDirectory, packageName.replaceAll('/', '__'));

        await rm(link, { force: true });

        await symlink(file, link);

        linked = true;
      }

      if (!linked) return;

      const now = new Date();

      await utimes(mainEntry, now, now);
    } catch {
      if (reloadFailed) return;

      reloadFailed = true;

      ui.warning(
        'Atlas could not reload linked library changes. Restart atlas dev to load them.',
      );
    }
  };

  const recordChange = (change: {
    dependency: LinkedDependency;
    filename: string;
  }) => {
    const { dependency, filename } = change;

    if (closed || filename.split(sep).includes('node_modules')) return;

    const paths = changedFiles.get(dependency.packageName) ?? [];

    paths.push(join(dependency.realDirectory, filename));

    changedFiles.set(dependency.packageName, paths);

    clearTimeout(reloadTimer);

    reloadTimer = setTimeout(() => {
      reloading = reloading.then(reload);
    }, CHANGE_DEBOUNCE_MS);
  };

  const watchers = dependencies.flatMap((dependency) =>
    watchDependency({ dependency, onChange: recordChange }),
  );

  return {
    close: async () => {
      closed = true;

      clearTimeout(reloadTimer);

      for (const watcher of watchers) watcher.close();

      await reloading;

      await rm(changesDirectory, { recursive: true, force: true }).catch(
        () => undefined,
      );
    },
  };
}

function watchDependency(options: {
  dependency: LinkedDependency;
  onChange: (change: {
    dependency: LinkedDependency;
    filename: string;
  }) => void;
}): FSWatcher[] {
  const { dependency, onChange } = options;

  try {
    const watcher = watch(
      dependency.realDirectory,
      { recursive: true },
      (_event, filename) => {
        if (filename) onChange({ dependency, filename });
      },
    );

    watcher.on('error', () => {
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

async function findLastFile(paths: string[]): Promise<string | undefined> {
  for (const path of [...paths].reverse()) {
    if (await isFile(path)) return path;
  }

  return undefined;
}

function isFile(path: string): Promise<boolean> {
  return stat(path).then(
    (stats) => stats.isFile(),
    () => false,
  );
}

function isAccessible(path: string): Promise<boolean> {
  return access(path).then(
    () => true,
    () => false,
  );
}
