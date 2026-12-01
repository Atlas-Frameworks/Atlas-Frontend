import { faker } from '@faker-js/faker';
import { ControlServerDriver } from './control-server.driver.js';

describe('development control server', () => {
  let driver: ControlServerDriver;

  beforeEach(() => {
    driver = new ControlServerDriver();
  });

  afterEach(async () => {
    await driver.when.close();
  });

  it('should restore a running app when host control server restarts', async () => {
    await driver.given.runningHostAndApp();

    await driver.when.restartHostAndReconcileApp();

    expect(await driver.get.catalogAppIds()).toStrictEqual(driver.get.appIds());
  });

  it('should retain app session when control server owner stops', async () => {
    await driver.given.runningHostAndApp();

    await driver.when.ownerStoppedAndAppReconciled();

    expect(await driver.get.catalogAppIds()).toStrictEqual(driver.get.appIds());
  });

  it('should restore local host and app when local host restarts', async () => {
    await driver.given.runningHostAndApp();

    await driver.when.localHostRestartedAfterAppRecovered();

    expect(await driver.get.localHostAndAppState()).toStrictEqual(
      driver.get.recoveredLocalHostAndAppState(),
    );
  });

  it('should restore local app when local host restarts before app recovery', async () => {
    await driver.given.runningHostAndApp();

    await driver.when.localHostRestartedBeforeAppRecovers();

    expect(await driver.get.localHostAndAppState()).toStrictEqual(
      driver.get.recoveredLocalHostAndAppState(),
    );
  });

  it('should list both apps when a second app joins the owner control server', async () => {
    await driver.given.runningApps();

    expect(await driver.get.catalogAppIds()).toStrictEqual(
      driver.get.allAppIds(),
    );
  });

  it('should drop the app from the catalog when the app control server stops', async () => {
    await driver.given.runningApps();

    await driver.when.appStopped();

    expect(await driver.get.catalogAppIds()).toStrictEqual(
      driver.get.ownerAppIds(),
    );
  });

  it('should restore both apps when control server owner restarts', async () => {
    await driver.given.runningApps();

    await driver.when.ownerAppRestartedAfterAppRecovered();

    expect(await driver.get.catalogAppIds()).toStrictEqual(
      driver.get.allAppIds(),
    );
  });

  it('should restore both apps when owner restarts before app recovery', async () => {
    await driver.given.runningApps();

    await driver.when.ownerAppRestartedBeforeAppRecovers();

    expect(await driver.get.catalogAppIds()).toStrictEqual(
      driver.get.allAppIds(),
    );
  });

  it('should retain published apps when local host is served from a registry', async () => {
    await driver.given.runningHostAndAppWithPublishedRegistry();

    expect(await driver.get.catalogAppIds()).toStrictEqual(
      driver.get.publishedCatalogAppIds(),
    );
  });

  it('should not expose alternate registry schema when development server runs', async () => {
    await driver.given.runningHostAndApp();

    expect(await driver.get.registryStatus()).toBe(404);
  });

  it('should return development session when preview URL is registered', async () => {
    await driver.given.runningHostAndApp();

    expect(await driver.get.registeredPreviewSessionStatus()).toBe(200);
  });

  it('should reject development session when preview URL is not registered', async () => {
    await driver.given.runningHostAndApp();

    expect(await driver.get.unregisteredPreviewSessionStatus()).toBe(403);
  });

  it('should return development session when preview URL is another route of the registered origin', async () => {
    await driver.given.runningHostAndApp();

    expect(await driver.get.registeredPreviewRouteSessionStatus()).toBe(200);
  });

  it('should report no session when the preview URL asks for an unknown host', async () => {
    await driver.given.runningHostAndApp();

    expect(await driver.get.unknownHostPreviewSessionStatus()).toBe(503);
  });

  it('should return development session without the published catalog when the preview URL is registered', async () => {
    await driver.given.runningHostWithPendingPublishedCatalog();

    expect(await driver.get.registeredPreviewSessionStatus()).toBe(200);
  });

  it('should not offer a joined app when its framework server is not ready', async () => {
    await driver.given.runningOwnerAndJoinedAppNotReady();

    expect(await driver.get.catalogAppIds()).toStrictEqual(
      driver.get.ownerAppIds(),
    );
  });

  it('should serve the preview launcher when the preview URL is a web page', async () => {
    await driver.given.runningHostAndApp();

    expect(await driver.get.previewLauncherStatus(faker.internet.url())).toBe(
      200,
    );
  });

  it('should reject the preview launcher when the preview URL is not a web page', async () => {
    await driver.given.runningHostAndApp();

    expect(
      await driver.get.previewLauncherStatus(
        `javascript:${faker.lorem.word()}`,
      ),
    ).toBe(400);
  });
});
