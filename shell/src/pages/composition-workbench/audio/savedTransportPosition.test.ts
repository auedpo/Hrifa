import { describe, expect, it } from 'vitest';
import { memoryStorage } from '../../../lib/core/storage';
import {
  SAVED_TRANSPORT_POSITION_KEY,
  createSavedTransportPositionStore,
  defaultSavedTransportPosition,
  sanitizeSavedTransportPosition,
} from './savedTransportPosition';

describe('sanitizeSavedTransportPosition', () => {
  it("a missing row reads as today's defaults", () => {
    expect(sanitizeSavedTransportPosition(null)).toEqual(defaultSavedTransportPosition());
    expect(sanitizeSavedTransportPosition({})).toEqual(defaultSavedTransportPosition());
  });

  it('keeps good values', () => {
    const good = {
      loop: { enabled: true, startQuarters: 2, endQuarters: 6.5 },
      playheadQuarters: 3.25,
    };
    expect(sanitizeSavedTransportPosition(good)).toEqual(good);
  });

  it('bad numbers fall back field by field', () => {
    const read = sanitizeSavedTransportPosition({
      loop: { enabled: 'yes', startQuarters: -1, endQuarters: 'x' },
      playheadQuarters: Number.NaN,
    });
    expect(read).toEqual(defaultSavedTransportPosition());
  });

  it('an end at or before the start reads as the default span', () => {
    const read = sanitizeSavedTransportPosition({
      loop: { enabled: true, startQuarters: 8, endQuarters: 8 },
      playheadQuarters: 1,
    });
    expect(read.loop).toEqual({ enabled: true, startQuarters: 0, endQuarters: 4 });
    expect(read.playheadQuarters).toBe(1);
  });

  it('a loop shorter than the smallest one the ruler allows (1/16 quarter) reads as the default span (M9 review)', () => {
    const tooShort = sanitizeSavedTransportPosition({
      loop: { enabled: true, startQuarters: 8, endQuarters: 8.01 },
    });
    expect(tooShort.loop).toEqual({ enabled: true, startQuarters: 0, endQuarters: 4 });
    const smallest = sanitizeSavedTransportPosition({
      loop: { enabled: true, startQuarters: 8, endQuarters: 8.0625 },
    });
    expect(smallest.loop).toEqual({ enabled: true, startQuarters: 8, endQuarters: 8.0625 });
  });

  it('a store over a corrupt value reads the defaults', () => {
    const storage = memoryStorage({ [SAVED_TRANSPORT_POSITION_KEY]: '{oops' });
    expect(createSavedTransportPositionStore(storage).get()).toEqual(
      defaultSavedTransportPosition()
    );
  });
});
