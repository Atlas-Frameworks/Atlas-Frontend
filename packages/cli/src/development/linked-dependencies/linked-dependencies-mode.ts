import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { readJsonFile } from '../../shared/index.js';

export type LinkedDependenciesMode = 'upstream' | 'atlas' | 'none';

const ATLAS_MODE_BUILDER_PACKAGE = '@angular-architects/native-federation-v4';

interface AngularWorkspaceJson {
  readonly projects?: Readonly<
    Record<
      string,
      {
        readonly architect?: { readonly serve?: { readonly builder?: string } };
      }
    >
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
  try {
    const builder = await readServeBuilder(projectRoot);

    if (!builder) return 'none';

    const separator = builder.lastIndexOf(':');

    if (separator < 0) return 'none';

    const packageName = builder.slice(0, separator);
    const builderName = builder.slice(separator + 1);
    const schema = await readBuilderSchema({
      projectRoot,
      packageName,
      builderName,
    });

    if (schema?.properties?.['watchLinkedDeps']) return 'upstream';

    return packageName === ATLAS_MODE_BUILDER_PACKAGE ? 'atlas' : 'none';
  } catch {
    return 'none';
  }
}

async function readServeBuilder(
  projectRoot: string,
): Promise<string | undefined> {
  const angularWorkspace = await readJsonFile<AngularWorkspaceJson>(
    join(projectRoot, 'angular.json'),
  );
  const angularBuilder = Object.values(angularWorkspace?.projects ?? {}).find(
    (project) => project.architect?.serve?.builder,
  )?.architect?.serve?.builder;

  if (angularBuilder) return angularBuilder;

  const nxProject = await readJsonFile<NxProjectJson>(
    join(projectRoot, 'project.json'),
  );

  return nxProject?.targets?.serve?.executor;
}

async function readBuilderSchema(options: {
  projectRoot: string;
  packageName: string;
  builderName: string;
}): Promise<BuilderSchemaJson | undefined> {
  const requireFromProject = createRequire(
    join(options.projectRoot, 'package.json'),
  );
  const packagePath = (
    requireFromProject.resolve.paths(options.packageName) ?? []
  )
    .map((directory) => join(directory, options.packageName, 'package.json'))
    .find((candidate) => existsSync(candidate));

  if (!packagePath) return undefined;

  const builderPackage = await readJsonFile<BuilderPackageJson>(packagePath);

  if (!builderPackage?.builders) return undefined;

  const buildersPath = join(dirname(packagePath), builderPackage.builders);
  const builders = await readJsonFile<BuildersJson>(buildersPath);
  const schemaPath = builders?.builders?.[options.builderName]?.schema;

  if (!schemaPath) return undefined;

  return readJsonFile<BuilderSchemaJson>(
    join(dirname(buildersPath), schemaPath),
  );
}
