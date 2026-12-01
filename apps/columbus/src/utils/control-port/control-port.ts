export const DEFAULT_CONTROL_PORT = 4_400;
export const CONTROL_PORT_PARAMETER = 'atlas-dev-port';

export function isControlPort(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= 65_535
  );
}

export function parseControlPort(value: string | null): number | undefined {
  if (value === null || value.trim() === '') return undefined;
  const port = Number(value);

  return isControlPort(port) ? port : undefined;
}
