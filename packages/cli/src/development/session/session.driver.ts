import { jest } from '@jest/globals';

export class SessionDriver {
  private readonly now = jest.spyOn(Date, 'now');

  readonly given = {
    now: (time: number) => {
      this.now.mockReturnValue(time);

      return this;
    },
  };

  readonly when = {
    restored: () => this.now.mockRestore(),
  };
}
