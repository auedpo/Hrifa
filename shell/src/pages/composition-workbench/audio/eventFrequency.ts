import type { Monzo } from '../../../lib/harmonic-field/types';
import { monzoToHz } from '../../../lib/pitch-output/monzo';
import { pitchFrequency } from '../pitch';

/**
 * Frequency in Hz for an event: the exact monzo when it gives a finite, positive value,
 * otherwise the midicents pitch.
 */
export function eventFrequencyHz(event: { pitchMidicents: number; monzo?: Monzo }): number {
  if (event.monzo !== undefined) {
    const hz = monzoToHz(event.monzo);
    if (Number.isFinite(hz) && hz > 0) {
      return hz;
    }
  }
  return pitchFrequency(event.pitchMidicents);
}
