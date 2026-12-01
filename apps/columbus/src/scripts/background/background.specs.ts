/** @jest-environment node */

import { faker } from '@faker-js/faker';
import {
  actionThemeMessage,
  loadDevelopmentSessionRequest,
  badgeStateMessage,
} from '../../utils/messages/messages';
import { BackgroundDriver } from './background.driver';

describe('background', () => {
  let driver: BackgroundDriver;

  beforeEach(() => {
    driver = new BackgroundDriver();
  });

  describe('when a tab changes', () => {
    it('should clear the host data cache of the tab when the tab starts loading', async () => {
      const tabId = faker.number.int();

      await driver.when.tabUpdated(tabId, { status: 'loading' });

      expect(driver.get.clearHostDataCache()).toHaveBeenCalledWith(tabId);
    });

    it('should keep the host data cache when the tab finishes loading', async () => {
      await driver.when.tabUpdated(faker.number.int(), { status: 'complete' });

      expect(driver.get.clearHostDataCache()).not.toHaveBeenCalled();
    });

    it('should clear the host data cache of the tab when the tab is removed', async () => {
      const tabId = faker.number.int();

      await driver.when.tabRemoved(tabId);

      expect(driver.get.clearHostDataCache()).toHaveBeenCalledWith(tabId);
    });
  });

  describe('when an action theme message arrives', () => {
    it('should set the bright icon when the color scheme is dark', async () => {
      await driver.when.messageReceived(actionThemeMessage('dark'));

      expect(driver.get.actionIconPaths()).toStrictEqual([
        {
          16: 'icons/columbus-bright-16.png',
          32: 'icons/columbus-bright-32.png',
        },
      ]);
    });

    it('should set the dark icon when the color scheme is light', async () => {
      await driver.when.messageReceived(actionThemeMessage('light'));

      expect(driver.get.actionIconPaths()).toStrictEqual([
        { 16: 'icons/columbus-dark-16.png', 32: 'icons/columbus-dark-32.png' },
      ]);
    });
  });

  it('should not touch the badge when a badge state message arrives without a sender tab', async () => {
    await driver.when.messageReceived(
      badgeStateMessage({
        overrideCount: faker.number.int({ min: 1 }),
        hasLoadError: faker.datatype.boolean(),
      }),
    );

    expect(driver.get.badgeTexts()).toStrictEqual([]);
  });

  describe('when a badge state message arrives from a tab', () => {
    const tabId = faker.number.int();

    beforeEach(() => {
      driver.given.sender({ tab: { id: tabId } });
    });

    it('should show the count on the badge of the tab when overrides exist', async () => {
      const overrideCount = faker.number.int({ min: 1, max: 99 });

      await driver.when.messageReceived(
        badgeStateMessage({
          overrideCount,
          hasLoadError: faker.datatype.boolean(),
        }),
      );

      expect(driver.get.badgeTexts()).toStrictEqual([
        { tabId, text: String(overrideCount) },
      ]);
    });

    it('should clear the badge of the tab when no overrides exist and no app failed to load', async () => {
      await driver.when.messageReceived(
        badgeStateMessage({ overrideCount: 0, hasLoadError: false }),
      );

      expect(driver.get.badgeTexts()).toStrictEqual([{ tabId, text: '' }]);
    });

    it('should show the load error mark on the badge of the tab when no overrides exist and an app failed to load', async () => {
      await driver.when.messageReceived(
        badgeStateMessage({ overrideCount: 0, hasLoadError: true }),
      );

      expect(driver.get.badgeTexts()).toStrictEqual([{ tabId, text: '!' }]);
    });

    it('should paint the badge background of the tab neutral when no app failed to load', async () => {
      await driver.when.messageReceived(
        badgeStateMessage({
          overrideCount: faker.number.int({ min: 1 }),
          hasLoadError: false,
        }),
      );

      expect(driver.get.badgeBackgroundColors()).toStrictEqual([
        { tabId, color: '#dfe3ea' },
      ]);
    });

    it('should paint the badge background of the tab light red when an app failed to load', async () => {
      await driver.when.messageReceived(
        badgeStateMessage({
          overrideCount: faker.number.int({ min: 1 }),
          hasLoadError: true,
        }),
      );

      expect(driver.get.badgeBackgroundColors()).toStrictEqual([
        { tabId, color: '#ffc9c9' },
      ]);
    });

    it('should paint the badge text when the count updates', async () => {
      await driver.when.messageReceived(
        badgeStateMessage({
          overrideCount: faker.number.int({ min: 1 }),
          hasLoadError: faker.datatype.boolean(),
        }),
      );

      expect(driver.get.badgeTextColors()).toStrictEqual(['#17202a']);
    });
  });

  describe('when a development session request arrives', () => {
    const previewUrl = faker.internet.url();
    const request = loadDevelopmentSessionRequest({
      hostId: faker.string.uuid(),
      previewUrl,
    });

    it('should respond with an error when the sender has no tab', async () => {
      await driver.when.messageReceived(request);

      expect(driver.get.response()).toStrictEqual({
        error: 'Atlas development session requires a browser tab.',
      });
    });

    it('should respond with an error when the preview url belongs to another tab', async () => {
      driver.given.sender({
        tab: { id: faker.number.int(), url: faker.internet.url() },
      });

      await driver.when.messageReceived(request);

      expect(driver.get.response()).toStrictEqual({
        error: 'Atlas development preview URL does not match its tab.',
      });
    });

    describe('when the preview url matches the sender tab', () => {
      beforeEach(() => {
        driver.given.sender({
          tab: { id: faker.number.int(), url: previewUrl },
        });
      });

      it('should load the development session for the request when received', async () => {
        driver.given.developmentSession({});

        await driver.when.messageReceived(request);

        expect(driver.get.loadDevelopmentSession()).toHaveBeenCalledWith(
          request,
          {
            fetchJson: expect.any(Function),
            readRememberedControlPort: expect.any(Function),
            rememberControlPort: expect.any(Function),
          },
        );
      });

      it('should respond with the session document when the session loads', async () => {
        const session = {
          schemaVersion: '1',
          hostId: request.hostId,
          overrides: [],
        };

        driver.given.developmentSession(session);

        await driver.when.messageReceived(request);

        expect(driver.get.response()).toStrictEqual({ document: session });
      });

      it('should respond with the failure message when the session cannot load', async () => {
        const reason = faker.lorem.sentence();

        driver.given.developmentSessionFailure(new Error(reason));

        await driver.when.messageReceived(request);

        expect(driver.get.response()).toStrictEqual({ error: reason });
      });
    });

    it('should respond with the session document when the sender tab url carries the control port parameter', async () => {
      const session = {
        schemaVersion: '1',
        hostId: request.hostId,
        overrides: [],
      };

      driver.given
        .sender({
          tab: {
            id: faker.number.int(),
            url: `${previewUrl}?atlas-dev-port=${faker.internet.port()}`,
          },
        })
        .given.developmentSession(session);

      await driver.when.messageReceived(request);

      expect(driver.get.response()).toStrictEqual({ document: session });
    });
  });

  describe('when a preview focus request arrives from a tab', () => {
    const tab = { id: faker.number.int(), url: faker.internet.url() };

    beforeEach(() => {
      driver.given.sender({ tab });
    });

    it('should focus the preview for the sender tab when received', async () => {
      driver.given.previewFocus(true);

      await driver.when.messageReceived({ type: 'atlas.focus-preview' });

      expect(driver.get.focusPreviewTab()).toHaveBeenCalledWith({
        launcherTab: tab,
      });
    });

    it.each([true, false])(
      'should respond with focused %s when the focus resolves with it',
      async (focused) => {
        driver.given.previewFocus(focused);

        await driver.when.messageReceived({ type: 'atlas.focus-preview' });

        expect(driver.get.response()).toStrictEqual({ focused });
      },
    );

    it('should respond with focused false when the focus fails', async () => {
      driver.given.previewFocusFailure(new Error(faker.lorem.sentence()));

      await driver.when.messageReceived({ type: 'atlas.focus-preview' });

      expect(driver.get.response()).toStrictEqual({ focused: false });
    });
  });

  describe('when the session loader fetches through the injected fetchJson', () => {
    const previewUrl = faker.internet.url();
    const request = loadDevelopmentSessionRequest({
      hostId: faker.string.uuid(),
      previewUrl,
    });

    beforeEach(async () => {
      driver.given
        .sender({ tab: { id: faker.number.int(), url: previewUrl } })
        .given.developmentSession({});

      await driver.when.messageReceived(request);
    });

    it('should fetch the given url without http cache when called', async () => {
      const url = faker.internet.url();
      const [, dependencies] =
        driver.get.loadDevelopmentSession().mock.calls[0];

      driver.given.fetchResponse(Response.json({}));

      await dependencies.fetchJson(url);

      expect(driver.get.fetch()).toHaveBeenCalledWith(url, {
        cache: 'no-store',
        signal: expect.any(AbortSignal),
      });
    });

    it('should resolve with the body when the fetch succeeds', async () => {
      const body = {
        schemaVersion: '1',
        hostId: request.hostId,
        overrides: [],
      };
      const [, dependencies] =
        driver.get.loadDevelopmentSession().mock.calls[0];

      driver.given.fetchResponse(Response.json(body));

      await expect(
        dependencies.fetchJson(faker.internet.url()),
      ).resolves.toEqual(body);
    });

    it('should resolve undefined when the fetch cannot reach the control server', async () => {
      const [, dependencies] =
        driver.get.loadDevelopmentSession().mock.calls[0];

      driver.given.fetchFailure(new TypeError(faker.lorem.sentence()));

      await expect(
        dependencies.fetchJson(faker.internet.url()),
      ).resolves.toBeUndefined();
    });

    it('should resolve undefined when the control server has no ready session', async () => {
      const [, dependencies] =
        driver.get.loadDevelopmentSession().mock.calls[0];

      driver.given.fetchResponse(new Response(null, { status: 503 }));

      await expect(
        dependencies.fetchJson(faker.internet.url()),
      ).resolves.toBeUndefined();
    });

    it('should store the control port under the preview origin when remembered', async () => {
      const origin = faker.internet.url({ appendSlash: false });
      const controlPort = faker.internet.port();
      const [, dependencies] =
        driver.get.loadDevelopmentSession().mock.calls[0];

      await dependencies.rememberControlPort({ origin, controlPort });

      expect(
        driver.get.sessionStorageItem(
          `atlas.development-control-port.${origin}`,
        ),
      ).toBe(controlPort);
    });

    it('should read the control port stored under the preview origin when read', async () => {
      const origin = faker.internet.url({ appendSlash: false });
      const controlPort = faker.internet.port();
      const [, dependencies] =
        driver.get.loadDevelopmentSession().mock.calls[0];

      driver.given.sessionStorageItem(
        `atlas.development-control-port.${origin}`,
        controlPort,
      );

      await expect(
        dependencies.readRememberedControlPort(origin),
      ).resolves.toBe(controlPort);
    });

    it('should reject with the server error when the fetch fails with a message', async () => {
      const error = faker.lorem.sentence();
      const [, dependencies] =
        driver.get.loadDevelopmentSession().mock.calls[0];

      driver.given.fetchResponse(Response.json({ error }, { status: 404 }));

      await expect(
        dependencies.fetchJson(faker.internet.url()),
      ).rejects.toThrow(error);
    });

    it('should reject with the status when the fetch fails without a message', async () => {
      const [, dependencies] =
        driver.get.loadDevelopmentSession().mock.calls[0];

      driver.given.fetchResponse(new Response(null, { status: 500 }));

      await expect(
        dependencies.fetchJson(faker.internet.url()),
      ).rejects.toThrow('Atlas development session returned HTTP 500.');
    });
  });
});
