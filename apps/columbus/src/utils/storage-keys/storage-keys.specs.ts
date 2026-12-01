import { faker } from '@faker-js/faker';
import {
  disabledOverridesKey,
  hostDataCacheKey,
  controlPortKey,
} from './storage-keys';

describe('hostDataCacheKey', () => {
  it('should scope the key by tab when built', () => {
    const tabId = faker.number.int();

    expect(hostDataCacheKey(tabId)).toBe(`atlas.host-data-cache.${tabId}`);
  });
});

describe('controlPortKey', () => {
  it('should scope the key by origin when built', () => {
    const origin = faker.internet.url({ appendSlash: false });

    expect(controlPortKey(origin)).toBe(
      `atlas.development-control-port.${origin}`,
    );
  });
});

describe('disabledOverridesKey', () => {
  it('should scope the key by host and tab when scope is tab', () => {
    const hostId = faker.string.uuid();
    const tabId = faker.number.int();

    expect(disabledOverridesKey(hostId, tabId, 'tab')).toBe(
      `atlas.disabled-overrides.${hostId}.tab.${tabId}`,
    );
  });

  it('should scope the key by host alone when scope is all', () => {
    const hostId = faker.string.uuid();

    expect(disabledOverridesKey(hostId, faker.number.int(), 'all')).toBe(
      `atlas.disabled-overrides.${hostId}.all`,
    );
  });
});
