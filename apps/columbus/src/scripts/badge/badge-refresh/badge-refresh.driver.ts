import { jest } from '@jest/globals';
import type { BadgeState } from '../../../utils/messages/messages';

export class BadgeRefreshDriver {
  private readonly readBadgeState = jest.fn<() => Promise<BadgeState>>();
  private readonly publishBadgeState =
    jest.fn<(badgeState: BadgeState) => Promise<void>>();

  constructor() {
    this.publishBadgeState.mockResolvedValue(undefined);
  }

  readonly given = {
    badgeState: (badgeState: BadgeState) => {
      this.readBadgeState.mockResolvedValueOnce(badgeState);

      return this;
    },
    badgeStateFailure: (error: Error) => {
      this.readBadgeState.mockRejectedValueOnce(error);

      return this;
    },
    badgeStateRead: (read: Promise<BadgeState>) => {
      this.readBadgeState.mockReturnValueOnce(read);

      return this;
    },
  };

  readonly get = {
    readBadgeState: () => this.readBadgeState,
    publishBadgeState: () => this.publishBadgeState,
  };
}
