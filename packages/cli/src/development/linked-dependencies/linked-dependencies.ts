import { lstat, realpath } from 'node:fs/promises';
import { createRequire } from 'node:module';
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
  const installed = await findInstalledDirectory(options);

  if (!installed?.stats.isSymbolicLink()) return undefined;

  const realDirectory = await realpath(installed.directory).catch(
    () => undefined,
  );

  if (!realDirectory || realDirectory.split(sep).includes('node_modules')) {
    return undefined;
  }

  return { packageName: options.packageName, realDirectory };
}

async function findInstalledDirectory(options: {
  projectRoot: string;
  packageName: string;
}) {
  const requireFromProject = createRequire(
    join(options.projectRoot, 'package.json'),
  );
  const searchDirectories =
    requireFromProject.resolve.paths(options.packageName) ?? [];

  for (const searchDirectory of searchDirectories) {
    const directory = join(searchDirectory, options.packageName);
    const stats = await lstat(directory).catch(() => undefined);

    if (stats) return { directory, stats };
  }

  return undefined;
}
