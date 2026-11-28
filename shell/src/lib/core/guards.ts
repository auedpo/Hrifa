export function isDefined<T>(value: T | null | undefined): value is T {
  return value !== null && value !== undefined;
}

export function isAbsent<T>(value: T | null | undefined): value is null | undefined {
  return value === null || value === undefined;
}

export function assertDefined<T>(
  value: T | null | undefined,
  message = 'Expected value to be defined'
): T {
  if (isAbsent(value)) {
    throw new Error(message);
  }
  return value;
}
