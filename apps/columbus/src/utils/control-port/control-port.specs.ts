import { faker } from '@faker-js/faker';
import { isControlPort, parseControlPort } from './control-port';

const VALID_PORTS = [1, 4400, 65535];
const INVALID_PORTS = [0, 65536, 1.5, -1, Number.NaN, '4400', undefined];
const INVALID_PORT_TEXTS = ['abc', '0', '70000', '1.5', ''];

describe('isControlPort', () => {
  it.each(VALID_PORTS)('should accept the port when it is %s', (port) => {
    expect(isControlPort(port)).toBe(true);
  });

  it.each(INVALID_PORTS)('should reject the port when it is %s', (port) => {
    expect(isControlPort(port)).toBe(false);
  });
});

describe('parseControlPort', () => {
  it('should return the port when the text is a valid port', () => {
    const port = faker.internet.port();

    expect(parseControlPort(String(port))).toBe(port);
  });

  it('should return nothing when the text is missing', () => {
    expect(parseControlPort(null)).toBeUndefined();
  });

  it.each(INVALID_PORT_TEXTS)(
    'should return nothing when the text is "%s"',
    (text) => {
      expect(parseControlPort(text)).toBeUndefined();
    },
  );
});
