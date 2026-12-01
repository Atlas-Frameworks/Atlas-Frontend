import {
  ATLAS_DEV_BRIDGE_MARKER,
  ATLAS_DEV_SESSION_REQUEST,
  ATLAS_DEV_SESSION_RESPONSE,
  type AtlasDevelopmentSessionRequest,
  type AtlasDevelopmentSessionResponse,
} from '@atlas/schema';

import type { DevelopmentSessionBridgeDependencies } from './development-session.types.js';

const BRIDGE_TIMEOUT_MS = 2_000;
const BRIDGE_TIMEOUT_WARNING =
  'Atlas development session did not respond in time. The page loaded without local overrides. Reload to retry.';

export function requestDevelopmentSession({
  hostId,
  dependencies,
}: {
  hostId: string;
  dependencies?: DevelopmentSessionBridgeDependencies;
}): Promise<unknown | undefined> {
  const bridge = dependencies ?? createBrowserBridgeDependencies();

  if (!bridge) return Promise.resolve(undefined);

  if (!bridge.document.querySelector(buildDevelopmentBridgeMarkerSelector())) {
    return Promise.resolve(undefined);
  }

  return new Promise((resolve) => {
    const requestId = bridge.requestId();

    const settle = (document?: unknown): void => {
      bridge.window.removeEventListener('message', receiveBridgeMessage);
      bridge.clearScheduledTimeout(timeout);
      resolve(document);
    };

    const receiveBridgeMessage = (event: Event): void => {
      const response = matchDevelopmentSessionResponse({
        message: (event as MessageEvent).data,
        requestId,
        hostId,
      });

      if (!response) return;

      if (response.error !== undefined) bridge.logWarning(response.error);

      settle(response.error === undefined ? response.document : undefined);
    };

    const timeout = bridge.scheduleTimeout(() => {
      bridge.logWarning(BRIDGE_TIMEOUT_WARNING);
      settle();
    }, BRIDGE_TIMEOUT_MS);
    const request: AtlasDevelopmentSessionRequest = {
      type: ATLAS_DEV_SESSION_REQUEST,
      requestId,
      hostId,
    };

    bridge.window.addEventListener('message', receiveBridgeMessage);
    bridge.window.postMessage(request, bridge.origin);
  });
}

function buildDevelopmentBridgeMarkerSelector(): string {
  return `meta[name="${ATLAS_DEV_BRIDGE_MARKER}"]`;
}

function matchDevelopmentSessionResponse({
  message,
  requestId,
  hostId,
}: {
  message: unknown;
  requestId: string;
  hostId: string;
}): AtlasDevelopmentSessionResponse | undefined {
  if (typeof message !== 'object' || message === null) return undefined;

  const response = message as Partial<AtlasDevelopmentSessionResponse>;
  const matches =
    response.type === ATLAS_DEV_SESSION_RESPONSE &&
    response.requestId === requestId &&
    response.hostId === hostId;

  return matches ? (response as AtlasDevelopmentSessionResponse) : undefined;
}

function createBrowserBridgeDependencies():
  DevelopmentSessionBridgeDependencies | undefined {
  const document = globalThis.document;
  const window = globalThis.window;

  if (!document || !window || !globalThis.location) return undefined;

  return {
    document,
    window,
    origin: globalThis.location.origin,
    requestId: createRequestId,
    scheduleTimeout: (operation, milliseconds) =>
      window.setTimeout(operation, milliseconds),
    clearScheduledTimeout: (timeout) => window.clearTimeout(timeout),
    logWarning: (message) => console.warn(message),
  };
}

function createRequestId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();

  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
}
