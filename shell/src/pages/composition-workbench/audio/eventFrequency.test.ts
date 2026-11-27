import { monzoToHz } from '../../../lib/pitch-output/monzo';
import { pitchFrequency } from '../pitch';
import { eventFrequencyHz } from './eventFrequency';

describe('eventFrequencyHz', () => {
  it('gives two different frequencies for 1/1 and 10001/10000', () => {
    const a = eventFrequencyHz({ pitchMidicents: 6000, monzo: {} });
    const b = eventFrequencyHz({
      pitchMidicents: 6000,
      monzo: { 73: 1, 137: 1, 2: -4, 5: -4 },
    });
    expect(Number.isFinite(a)).toBe(true);
    expect(Number.isFinite(b)).toBe(true);
    expect(b).not.toBe(a);
    expect(1200 * Math.log2(b / a)).toBeCloseTo(0.1731, 4);
  });

  it('uses the midicents pitch exactly when there is no monzo', () => {
    expect(eventFrequencyHz({ pitchMidicents: 6950 })).toBe(pitchFrequency(6950));
  });

  it('lets the monzo win over midicents', () => {
    const hz = eventFrequencyHz({ pitchMidicents: 6000, monzo: { 2: -1, 3: 1 } });
    expect(hz).toBe(monzoToHz({ 2: -1, 3: 1 }));
    expect(hz).toBeCloseTo(392.44, 1);
  });

  it('falls back to midicents when the monzo gives no usable frequency', () => {
    expect(Number.isFinite(monzoToHz({ 0: 1 })) && monzoToHz({ 0: 1 }) > 0).toBe(false);
    expect(eventFrequencyHz({ pitchMidicents: 6000, monzo: { 0: 1 } })).toBe(pitchFrequency(6000));
    expect(monzoToHz({ 2: -5000 })).toBe(0);
    expect(eventFrequencyHz({ pitchMidicents: 7200, monzo: { 2: -5000 } })).toBe(
      pitchFrequency(7200)
    );
  });
});
