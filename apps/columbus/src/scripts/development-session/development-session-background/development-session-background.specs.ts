import { faker } from '@faker-js/faker';
import { loadDevelopmentSession } from './development-session-background';
import { DevelopmentSessionBackgroundDriver } from './development-session-background.driver';

describe('loadDevelopmentSession', () => {
  let driver: DevelopmentSessionBackgroundDriver;

  beforeEach(() => {
    driver = new DevelopmentSessionBackgroundDriver();
  });

  it('should request the session from the default control port when none is given', async () => {
    const hostId = faker.string.uuid();
    const previewUrl = faker.internet.url({ appendSlash: true });

    driver.given.session({ schemaVersion: '1', hostId, overrides: [] });

    await loadDevelopmentSession(
      { hostId, previewUrl },
      driver.get.dependencies(),
    );

    expect(driver.get.fetchJson()).toHaveBeenCalledWith(
      `http://localhost:4400/atlas.dev-session.json?hostId=${hostId}&previewUrl=${encodeURIComponent(previewUrl)}`,
    );
  });

  it('should request the session from the given control port when one is given', async () => {
    const hostId = faker.string.uuid();
    const previewUrl = faker.internet.url({ appendSlash: true });
    const controlPort = faker.internet.port();

    driver.given.session({ schemaVersion: '1', hostId, overrides: [] });

    await loadDevelopmentSession(
      { hostId, previewUrl, controlPort },
      driver.get.dependencies(),
    );

    expect(driver.get.fetchJson()).toHaveBeenCalledWith(
      `http://localhost:${controlPort}/atlas.dev-session.json?hostId=${hostId}&previewUrl=${encodeURIComponent(previewUrl)}`,
    );
  });

  describe('when a control port is remembered for the preview origin', () => {
    const hostId = faker.string.uuid();
    const previewUrl = faker.internet.url({ appendSlash: true });
    const rememberedPort = faker.number.int({ min: 5000, max: 6000 });
    const session = { schemaVersion: '1', hostId, overrides: [] };

    beforeEach(() => {
      driver.given.rememberedControlPort(rememberedPort);
    });

    it('should request the session from the remembered control port when none is given', async () => {
      driver.given.session(session);

      await loadDevelopmentSession(
        { hostId, previewUrl },
        driver.get.dependencies(),
      );

      expect(driver.get.fetchJson()).toHaveBeenCalledWith(
        `http://localhost:${rememberedPort}/atlas.dev-session.json?hostId=${hostId}&previewUrl=${encodeURIComponent(previewUrl)}`,
      );
    });

    it('should read the remembered control port of the preview origin when none is given', async () => {
      driver.given.session(session);

      await loadDevelopmentSession(
        { hostId, previewUrl },
        driver.get.dependencies(),
      );

      expect(driver.get.readRememberedControlPort()).toHaveBeenCalledWith(
        new URL(previewUrl).origin,
      );
    });

    it('should request the session from the default control port when the remembered one has no session', async () => {
      driver.given.sessionOnce(undefined).given.sessionOnce(session);

      await loadDevelopmentSession(
        { hostId, previewUrl },
        driver.get.dependencies(),
      );

      expect(driver.get.fetchJson()).toHaveBeenLastCalledWith(
        `http://localhost:4400/atlas.dev-session.json?hostId=${hostId}&previewUrl=${encodeURIComponent(previewUrl)}`,
      );
    });

    it('should return the session of the default control port when the remembered one fails', async () => {
      driver.given
        .sessionFailureOnce(new Error(faker.lorem.sentence()))
        .given.sessionOnce(session);

      await expect(
        loadDevelopmentSession(
          { hostId, previewUrl },
          driver.get.dependencies(),
        ),
      ).resolves.toBe(session);
    });
  });

  it('should remember the given control port for the preview origin when one is given', async () => {
    const hostId = faker.string.uuid();
    const previewUrl = faker.internet.url({ appendSlash: true });
    const controlPort = faker.internet.port();

    driver.given.session({ schemaVersion: '1', hostId, overrides: [] });

    await loadDevelopmentSession(
      { hostId, previewUrl, controlPort },
      driver.get.dependencies(),
    );

    expect(driver.get.rememberControlPort()).toHaveBeenCalledWith({
      origin: new URL(previewUrl).origin,
      controlPort,
    });
  });

  it('should resolve undefined when no control port has a session', async () => {
    driver.given.session(undefined);

    await expect(
      loadDevelopmentSession(
        { hostId: faker.string.uuid(), previewUrl: faker.internet.url() },
        driver.get.dependencies(),
      ),
    ).resolves.toBeUndefined();
  });

  it('should reject with the failure when every control port fails', async () => {
    const reason = faker.lorem.sentence();

    driver.given.sessionFailureOnce(new Error(reason));

    await expect(
      loadDevelopmentSession(
        { hostId: faker.string.uuid(), previewUrl: faker.internet.url() },
        driver.get.dependencies(),
      ),
    ).rejects.toThrow(reason);
  });

  it('should return the session when it matches the host', async () => {
    const hostId = faker.string.uuid();
    const session = { schemaVersion: '1', hostId, overrides: [] };

    driver.given.session(session);

    await expect(
      loadDevelopmentSession(
        { hostId, previewUrl: faker.internet.url() },
        driver.get.dependencies(),
      ),
    ).resolves.toBe(session);
  });

  it('should reject when the session belongs to another host', async () => {
    driver.given.session({
      schemaVersion: '1',
      hostId: faker.string.uuid(),
      overrides: [],
    });

    await expect(
      loadDevelopmentSession(
        { hostId: faker.string.uuid(), previewUrl: faker.internet.url() },
        driver.get.dependencies(),
      ),
    ).rejects.toThrow('Atlas development session is invalid.');
  });

  it('should reject when the session has no overrides list', async () => {
    const hostId = faker.string.uuid();

    driver.given.session({ schemaVersion: '1', hostId });

    await expect(
      loadDevelopmentSession(
        { hostId, previewUrl: faker.internet.url() },
        driver.get.dependencies(),
      ),
    ).rejects.toThrow('Atlas development session is invalid.');
  });

  it.each(['ftp://localhost/app', 'http://user:pw@localhost/app'])(
    'should reject when the preview url is %s',
    async (previewUrl) => {
      await expect(
        loadDevelopmentSession(
          { hostId: faker.string.uuid(), previewUrl },
          driver.get.dependencies(),
        ),
      ).rejects.toThrow('Atlas preview URL is invalid.');
    },
  );

  it.each([0, 70000, 1.5])(
    'should reject when the control port is %s',
    async (controlPort) => {
      await expect(
        loadDevelopmentSession(
          {
            hostId: faker.string.uuid(),
            previewUrl: faker.internet.url(),
            controlPort,
          },
          driver.get.dependencies(),
        ),
      ).rejects.toThrow('Atlas development control port is invalid.');
    },
  );
});
