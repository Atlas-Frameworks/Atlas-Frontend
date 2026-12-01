import { jest } from '@jest/globals';

export class DevelopmentSessionBackgroundDriver {
  private readonly fetchJson = jest.fn<(url: string) => Promise<unknown>>();
  private readonly readRememberedControlPort =
    jest.fn<(origin: string) => Promise<unknown>>();
  private readonly rememberControlPort =
    jest.fn<
      (options: { origin: string; controlPort: number }) => Promise<void>
    >();

  constructor() {
    this.readRememberedControlPort.mockResolvedValue(undefined);
    this.rememberControlPort.mockResolvedValue(undefined);
  }

  readonly given = {
    session: (session: unknown) => {
      this.fetchJson.mockResolvedValue(session);

      return this;
    },
    sessionOnce: (session: unknown) => {
      this.fetchJson.mockResolvedValueOnce(session);

      return this;
    },
    sessionFailureOnce: (error: Error) => {
      this.fetchJson.mockRejectedValueOnce(error);

      return this;
    },
    rememberedControlPort: (controlPort: number) => {
      this.readRememberedControlPort.mockResolvedValue(controlPort);

      return this;
    },
  };

  readonly get = {
    fetchJson: () => this.fetchJson,
    readRememberedControlPort: () => this.readRememberedControlPort,
    rememberControlPort: () => this.rememberControlPort,
    dependencies: () => ({
      fetchJson: this.fetchJson,
      readRememberedControlPort: this.readRememberedControlPort,
      rememberControlPort: this.rememberControlPort,
    }),
  };
}
