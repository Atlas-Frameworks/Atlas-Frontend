import type { ChildProcess } from 'node:child_process';
import type { Server } from 'node:http';
import type { AtlasConfig, AtlasFramework } from '@atlas/schema';
import { startControlServer } from '../control-server/control-server.js';
import { previewLauncherUrl } from '../control-server/preview-launcher.js';
import { closeServer, buildLocalOrigin } from '../http/http.js';
import { DEFAULT_CONTROL_PORT } from '../constants.js';
import {
  buildFrameworkServerArguments,
  logHostViewUrl,
  openBrowserWhenReady,
  waitForRemoteEntry,
  waitForShutdown,
} from '../process/process.js';
import type { AtlasDevOverrideDocument, DevControlServer } from '../types.js';
import {
  type CliArguments,
  formatDuration,
  readJsonFile,
  ui,
} from '../../shared/index.js';
import type { AtlasProject, AtlasWorkspace } from '../../workspace/index.js';
import { resolveRegistryUrl } from '../../build/index.js';
import {
  resolveLinkedDependenciesMode,
  startLinkedDependenciesWatcher,
  type LinkedDependenciesWatcher,
} from '../linked-dependencies/index.js';

const FRAMEWORK_LABELS: Readonly<Record<AtlasFramework, string>> = {
  angular: 'Angular',
  react: 'React',
  vue: 'Vue',
};

export interface DevSessionRuntime {
  controlPort: number;
  controlOrigin: string;
  registryUrl: string | undefined;
  frameworkServer: ChildProcess;
  control: DevControlServer;
}

export interface RunDevSessionOptions {
  workspace: AtlasWorkspace;
  args: CliArguments;
  project: AtlasProject;
  config: AtlasConfig;
  document: AtlasDevOverrideDocument;
  remoteEntryUrl: string;
  frameworkPort: number;
  hostUrl: string;
  beforeReady?: (context: DevSessionRuntime) => Promise<Server | undefined>;
  browserUrl: (context: DevSessionRuntime) => string;
}

export async function runDevSession(
  options: RunDevSessionOptions,
): Promise<void> {
  const { workspace, args, project, config, document } = options;
  const controlPort = args.port('control-port', DEFAULT_CONTROL_PORT);
  const controlOrigin = buildLocalOrigin(controlPort);
  const registryUrl = resolveRegistryUrl(args);
  const devTask = await resolveFrameworkDevTask(workspace, project);
  const control = await startControlServer({
    port: controlPort,
    document,
    overrideUrl: `${controlOrigin}/atlas.local-overrides.json`,
    ...(registryUrl ? { registryUrl } : {}),
    environment: args.flag('environment') ?? 'production',
  });
  const startedAt = Date.now();

  ui.info(
    `Starting ${FRAMEWORK_LABELS[config.framework]} dev server on port ${options.frameworkPort}`,
  );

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
      linkedDependenciesWatcher = await startLinkedDependenciesWatcher(
        project.root,
      );
    }

    await waitForRemoteEntry(options.remoteEntryUrl, frameworkServer);
    ui.success(`Dev server ready in ${formatDuration(Date.now() - startedAt)}`);
    bootstrap = await options.beforeReady?.(context);
    await control.markReady();

    const browserUrl = options.browserUrl(context);
    logHostViewUrl(options.hostUrl, browserUrl);
    openBrowserWhenReady(
      args,
      previewLauncherUrl({ controlOrigin, previewUrl: browserUrl }),
    );
    await waitForShutdown(frameworkServer, control);
  } catch (error) {
    if (!frameworkServer.killed) frameworkServer.kill('SIGTERM');
    await control.close();

    throw error;
  } finally {
    await linkedDependenciesWatcher?.close();

    if (bootstrap) await closeServer(bootstrap);
  }
}

async function resolveFrameworkDevTask(
  workspace: AtlasWorkspace,
  project: AtlasProject,
): Promise<'dev' | 'framework:dev' | 'serve'> {
  if (workspace.kind === 'nx') return 'serve';
  const packageJson = await readJsonFile<{ scripts?: Record<string, string> }>(
    `${project.root}/package.json`,
  );

  return packageJson?.scripts?.['framework:dev'] ? 'framework:dev' : 'dev';
}
