import { spawn, type ChildProcess } from 'node:child_process';
import type { AtlasFramework } from '@atlas/schema';
import { LOCAL_HOST } from '../http/http.js';
import {
  DEFAULT_CONTROL_PORT,
  REMOTE_POLL_INTERVAL_MS,
  REMOTE_START_TIMEOUT_MS,
} from '../constants.js';
import type { DevControlServer } from '../types.js';
import {
  CliArguments,
  CliError,
  ui,
  awaitProcessOutput,
} from '../../shared/index.js';

export function buildFrameworkServerArguments(
  framework: AtlasFramework,
  port: number,
): string[] {
  const portArguments = ['--port', String(port)];

  return framework === 'react'
    ? [...portArguments, '--host', LOCAL_HOST]
    : portArguments;
}

export async function waitForRemoteEntry(
  remoteEntryUrl: string,
  child: ChildProcess,
): Promise<void> {
  const deadline = Date.now() + REMOTE_START_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (child.exitCode !== null || child.signalCode !== null) {
      throw formatFrameworkServerError(
        `Framework dev server exited before ${remoteEntryUrl} became available.`,
        await awaitProcessOutput(child),
      );
    }
    const response = await fetch(remoteEntryUrl, { cache: 'no-store' }).catch(
      () => undefined,
    );

    if (response && (await isRemoteEntryReady(response))) return;
    await new Promise((resolve) =>
      setTimeout(resolve, REMOTE_POLL_INTERVAL_MS),
    );
  }

  throw new CliError(
    `Framework dev server did not serve ${remoteEntryUrl} within ${REMOTE_START_TIMEOUT_MS / 1000} seconds.`,
    [
      'Check the framework server output above for build errors.',
      'Pass --port when the framework server listens on another port.',
    ],
    { code: 'ATLAS_DEV_SERVER_TIMEOUT' },
  );
}

export async function isRemoteEntryReady(response: Response): Promise<boolean> {
  if (!response.ok) return false;
  const contentType = response.headers.get('content-type') ?? '';

  if (!contentType.includes('application/json')) return false;

  try {
    const metadata = (await response.json()) as {
      name?: unknown;
      exposes?: unknown;
    };

    return typeof metadata.name === 'string' && Array.isArray(metadata.exposes);
  } catch {
    return false;
  }
}

export function waitForShutdown(
  child: ChildProcess,
  control: DevControlServer,
): Promise<void> {
  return new Promise((resolve, reject) => {
    let stopping = false;
    let childExited = false;
    let serverClosed = false;
    let settled = false;

    const removeSignalListeners = (): void => {
      process.off('SIGINT', stop);
      process.off('SIGTERM', stop);
      process.off('SIGHUP', stop);
    };
    const resolveAfterShutdown = (): void => {
      if (settled || !childExited || !serverClosed) return;
      settled = true;
      removeSignalListeners();
      resolve();
    };
    const closeControlServer = async (): Promise<void> => {
      try {
        await control.close();
        serverClosed = true;
        resolveAfterShutdown();
      } catch (error) {
        if (settled) return;
        settled = true;
        removeSignalListeners();
        reject(error);
      }
    };
    const stop = (): void => {
      if (stopping) return;
      stopping = true;

      if (!child.killed) child.kill('SIGTERM');
      void closeControlServer();
    };
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
    process.once('SIGHUP', stop);
    child.once('error', (error) => {
      if (settled) return;
      settled = true;
      removeSignalListeners();
      void control.close();
      reject(error);
    });
    child.once('exit', (code, signal) => {
      childExited = true;
      void closeControlServer();

      if (stopping || code === 0 || signal === 'SIGTERM') {
        resolveAfterShutdown();

        return;
      }

      if (settled) return;
      settled = true;
      removeSignalListeners();
      void awaitProcessOutput(child).then((output) =>
        reject(
          formatFrameworkServerError(
            `Framework dev server exited with code ${code ?? 'unknown'}.`,
            output,
          ),
        ),
      );
    });
  });
}

export function formatFrameworkServerError(
  message: string,
  output: string,
): Error {
  const trimmedOutput = output.trim();

  return new Error(
    trimmedOutput
      ? `${message}\n\nFramework server output:\n${trimmedOutput}`
      : message,
  );
}

export function logHostViewUrl(
  url: string | undefined,
  browserUrl = url,
): void {
  if (url) {
    ui.linkedResult('App preview', url, browserUrl ?? url);

    return;
  }

  ui.warning('App preview unresolved. Define atlas.previews in package.json.');
}

export function developmentPreviewUrl(options: {
  hostUrl: string;
  controlPort: number;
}): string {
  const url = new URL(options.hostUrl);

  if (options.controlPort !== DEFAULT_CONTROL_PORT)
    url.searchParams.set('atlas-dev-port', String(options.controlPort));

  return url.href;
}

export function openBrowserWhenReady(
  args: CliArguments,
  url: string | undefined,
): void {
  if (!url || args.hasFlag('no-open')) return;
  const command = buildBrowserOpenCommand(url);

  try {
    const child = spawn(command.command, command.args, {
      detached: true,
      stdio: 'ignore',
    });
    child.once('error', () =>
      ui.warning('Could not open browser automatically. Use App preview link.'),
    );
    child.unref();
  } catch {
    ui.warning('Could not open browser automatically. Use App preview link.');
  }
}

export function buildBrowserOpenCommand(
  url: string,
  platform: NodeJS.Platform = process.platform,
): { command: string; args: string[] } {
  if (platform === 'darwin') return { command: 'open', args: [url] };

  if (platform === 'win32')
    return { command: 'cmd', args: ['/c', 'start', '', url] };

  return { command: 'xdg-open', args: [url] };
}
