import { describe, expect, it } from 'vitest';
import { assertDefined, isAbsent, isDefined } from './guards';

describe('guards', () => {
  it('treats falsy 0, empty string, and false as defined', () => {
    expect(isDefined(0)).toBe(true);
    expect(isDefined('')).toBe(true);
    expect(isDefined(false)).toBe(true);
    expect(isDefined(null)).toBe(false);
    expect(isDefined(undefined)).toBe(false);
  });

  it('isAbsent matches null and undefined only', () => {
    expect(isAbsent(null)).toBe(true);
    expect(isAbsent(undefined)).toBe(true);
    expect(isAbsent(0)).toBe(false);
    expect(isAbsent('')).toBe(false);
    expect(isAbsent(false)).toBe(false);
  });

  it('assertDefined returns value or throws', () => {
    expect(assertDefined(0)).toBe(0);
    expect(() => assertDefined(null, 'missing pitch')).toThrow('missing pitch');
    expect(() => assertDefined(undefined)).toThrow('Expected value to be defined');
  });
});
