import { monzoToHz } from '../../../lib/pitch-output/monzo';
import { centsPitch, edoPitch, monzoPitch } from '../../../lib/pitch-output/pitch';
import { pitchFrequency } from '../pitch';
import { eventFrequencyHz } from './eventFrequency';

describe('eventFrequencyHz', () => {
  it('gives two different frequencies for 1/1 and 10001/10000', () => {
    const a = eventFrequencyHz({ pitch: monzoPitch({}) });
    const b = eventFrequencyHz({
      pitch: monzoPitch({ 73: 1, 137: 1, 2: -4, 5: -4 }),
    });
    expect(Number.isFinite(a)).toBe(true);
    expect(Number.isFinite(b)).toBe(true);
    expect(b).not.toBe(a);
    expect(1200 * Math.log2(b / a)).toBeCloseTo(0.1731, 4);
  });

  it('uses cents and edo pitches directly without midicent rounding', () => {
    expect(eventFrequencyHz({ pitch: centsPitch(950) })).toBeCloseTo(pitchFrequency(6950), 10);
    expect(eventFrequencyHz({ pitch: edoPitch(12, 9) })).toBeCloseTo(440, 10);
  });

  it('computes monzo frequency directly in Float64', () => {
    const hz = eventFrequencyHz({ pitch: monzoPitch({ 2: -1, 3: 1 }) });
    expect(hz).toBe(monzoToHz({ 2: -1, 3: 1 }));
    expect(hz).toBeCloseTo(392.44, 1);
  });

  it('falls back to C4 when a malformed monzo gives no usable frequency', () => {
    expect(Number.isFinite(monzoToHz({ 0: 1 })) && monzoToHz({ 0: 1 }) > 0).toBe(false);
    expect(eventFrequencyHz({ pitch: { kind: 'monzo', monzo: { 0: 1 } } })).toBe(
      pitchFrequency(6000)
    );
    expect(monzoToHz({ 2: -5000 })).toBe(0);
    expect(eventFrequencyHz({ pitch: monzoPitch({ 2: -5000 }) })).toBe(pitchFrequency(6000));
  });
});
