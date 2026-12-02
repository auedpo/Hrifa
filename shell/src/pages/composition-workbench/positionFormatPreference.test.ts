import { describe, expect, it } from 'vitest';
import { positionFormatStore, writePositionFormat } from './positionFormatPreference';

describe('position format preference', () => {
  it('defaults to subdivision and remembers ticks', () => {
    expect(positionFormatStore.get()).toBe('subdivision');
    writePositionFormat('ticks');
    expect(positionFormatStore.get()).toBe('ticks');
    writePositionFormat('subdivision');
  });
});
