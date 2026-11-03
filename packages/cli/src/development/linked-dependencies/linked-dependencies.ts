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

  if (!realDirectory || realDirectory.split(sep).includes('node_modules')) {
    return undefined;
  }

  return { packageName: options.packageName, realDirectory };
}
