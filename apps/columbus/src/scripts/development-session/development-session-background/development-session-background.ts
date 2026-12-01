import {
  DEFAULT_CONTROL_PORT,
  isControlPort,
} from '../../../utils/control-port/control-port';
import { messageFromError } from '../../../utils/errors/errors';
import {
  isRecord,
  type LoadDevelopmentSessionRequest,
} from '../../../utils/messages/messages';

interface DevelopmentSessionDependencies {
  fetchJson(url: string): Promise<unknown>;
  readRememberedControlPort(origin: string): Promise<unknown>;
  rememberControlPort(options: {
    origin: string;
    controlPort: number;
  }): Promise<void>;
}

export type DevelopmentSessionRequest = Omit<
  LoadDevelopmentSessionRequest,
  'type'
>;

export async function loadDevelopmentSession(
  request: DevelopmentSessionRequest,
  dependencies: DevelopmentSessionDependencies,
): Promise<unknown> {
  const previewUrl = new URL(request.previewUrl);
  assertPreviewUrl(previewUrl);
  const { origin } = previewUrl;

  if (request.controlPort !== undefined) {
    assertControlPort(request.controlPort);
    await dependencies.rememberControlPort({
      origin,
      controlPort: request.controlPort,
    });
  }

  const preferredPort =
    request.controlPort ??
    (await dependencies.readRememberedControlPort(origin));
  const controlPorts = new Set([
    ...(isControlPort(preferredPort) ? [preferredPort] : []),
    DEFAULT_CONTROL_PORT,
  ]);
  let failure: Error | undefined;

  for (const controlPort of controlPorts) {
    try {
      const document = await dependencies.fetchJson(
        sessionUrlOf({ controlPort, hostId: request.hostId, previewUrl }),
      );

      if (document === undefined) continue;

      assertDevelopmentSession(document, request.hostId);

      return document;
    } catch (error) {
      failure = new Error(messageFromError(error));
    }
  }

  if (failure) throw failure;

  return undefined;
}

function sessionUrlOf({
  controlPort,
  hostId,
  previewUrl,
}: {
  controlPort: number;
  hostId: string;
  previewUrl: URL;
}): string {
  const sessionUrl = new URL(
    '/atlas.dev-session.json',
    `http://localhost:${controlPort}`,
  );
  sessionUrl.searchParams.set('hostId', hostId);
  sessionUrl.searchParams.set('previewUrl', previewUrl.href);

  return sessionUrl.href;
}

function assertPreviewUrl(url: URL): void {
  if (
    (url.protocol !== 'http:' && url.protocol !== 'https:') ||
    url.username ||
    url.password
  ) {
    throw new Error('Atlas preview URL is invalid.');
  }
}

function assertControlPort(port: number): void {
  if (!isControlPort(port)) {
    throw new Error('Atlas development control port is invalid.');
  }
}

function assertDevelopmentSession(value: unknown, hostId: string): void {
  if (
    !isRecord(value) ||
    value.schemaVersion !== '1' ||
    value.hostId !== hostId ||
    !Array.isArray(value.overrides)
  ) {
    throw new Error('Atlas development session is invalid.');
  }
}
