import { jest } from '@jest/globals';
import type { writeHostDataCache as writeHostDataCacheType } from '../host-data-cache/host-data-cache';
import type { InspectedHostTab } from '../host-tabs/host-tabs';
import { findAtlasHostTabMock } from '../../testkit/mocks/host-tabs';

const writeHostDataCache = jest.fn<typeof writeHostDataCacheType>();

jest.unstable_mockModule('../host-data-cache/host-data-cache', () => ({
  writeHostDataCache,
}));

export class HostDataDriver {
  constructor() {
    jest.clearAllMocks();
    writeHostDataCache.mockResolvedValue(undefined);
  }

  readonly given = {
    hostTab: (hostTab: InspectedHostTab) => {
      findAtlasHostTabMock.mockResolvedValue(hostTab);

      return this;
    },
    hostTabFailure: (error: Error) => {
      findAtlasHostTabMock.mockRejectedValue(error);

      return this;
    },
    cacheWriteFailure: (error: Error) => {
      writeHostDataCache.mockRejectedValue(error);

      return this;
    },
  };

  readonly get = {
    writeHostDataCache: () => writeHostDataCache,
  };
}
