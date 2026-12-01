import { faker } from '@faker-js/faker';
import type { BadgeState } from '../../../utils/messages/messages';
import { createBadgeRefresher } from './badge-refresh';
import { BadgeRefreshDriver } from './badge-refresh.driver';

function aBadgeState(): BadgeState {
  return {
    overrideCount: faker.number.int({ min: 0 }),
    hasLoadError: faker.datatype.boolean(),
  };
}

describe('createBadgeRefresher', () => {
  let driver: BadgeRefreshDriver;

  beforeEach(() => {
    driver = new BadgeRefreshDriver();
  });

  it('should publish the badge state when refreshed', async () => {
    const badgeState = aBadgeState();
    const refresh = createBadgeRefresher({
      readBadgeState: driver.get.readBadgeState(),
      publishBadgeState: driver.get.publishBadgeState(),
    });

    driver.given.badgeState(badgeState);

    await refresh();

    expect(driver.get.publishBadgeState()).toHaveBeenCalledWith(badgeState);
  });

  it('should publish again when the badge state is unchanged between refreshes', async () => {
    const badgeState = aBadgeState();
    const refresh = createBadgeRefresher({
      readBadgeState: driver.get.readBadgeState(),
      publishBadgeState: driver.get.publishBadgeState(),
    });

    driver.given.badgeState(badgeState).given.badgeState(badgeState);

    await refresh();
    await refresh();

    expect(driver.get.publishBadgeState()).toHaveBeenCalledTimes(2);
  });

  it('should publish once when the second read fails', async () => {
    const refresh = createBadgeRefresher({
      readBadgeState: driver.get.readBadgeState(),
      publishBadgeState: driver.get.publishBadgeState(),
    });

    driver.given
      .badgeState(aBadgeState())
      .given.badgeStateFailure(new Error(faker.lorem.sentence()));

    await refresh();
    await refresh();

    expect(driver.get.publishBadgeState()).toHaveBeenCalledTimes(1);
  });

  it('should publish both badge states in order when a refresh is queued while the first read pends', async () => {
    const firstState = aBadgeState();
    const secondState = aBadgeState();
    let resolveFirstRead: (badgeState: BadgeState) => void = () => undefined;
    const refresh = createBadgeRefresher({
      readBadgeState: driver.get.readBadgeState(),
      publishBadgeState: driver.get.publishBadgeState(),
    });

    driver.given
      .badgeStateRead(
        new Promise((resolve) => {
          resolveFirstRead = resolve;
        }),
      )
      .given.badgeState(secondState);

    const first = refresh();
    const second = refresh();
    resolveFirstRead(firstState);
    await Promise.all([first, second]);

    expect(driver.get.publishBadgeState().mock.calls).toStrictEqual([
      [firstState],
      [secondState],
    ]);
  });
});
