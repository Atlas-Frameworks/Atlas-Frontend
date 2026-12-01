import { jest } from '@jest/globals';
import type * as OverrideStorageModule from '../override-storage/override-storage';
import { reloadHostTabMock } from '../../testkit/mocks/host-tabs';

const writeOverrideDocument =
  jest.fn<typeof OverrideStorageModule.writeOverrideDocument>();
const writeDisabledArtifactVersionOverrides =
  jest.fn<typeof OverrideStorageModule.writeDisabledArtifactVersionOverrides>();

jest.unstable_mockModule('../override-storage/override-storage', () => ({
  writeDisabledArtifactVersionOverrides,
  writeOverrideDocument,
}));

export class PersistOverridesDriver {
  constructor() {
    jest.clearAllMocks();
    writeOverrideDocument.mockResolvedValue(undefined);
    writeDisabledArtifactVersionOverrides.mockResolvedValue(undefined);
    reloadHostTabMock.mockResolvedValue(undefined);
  }

  readonly get = {
    writeOverrideDocument: () => writeOverrideDocument,
    writeDisabledArtifactVersionOverrides: () =>
      writeDisabledArtifactVersionOverrides,
    reloadHostTab: () => reloadHostTabMock,
  };
}
