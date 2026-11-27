import { pitchToHz, type Pitch } from '../../../lib/pitch-output/pitch';
import { pitchFrequency } from '../pitch';

/**
 * Frequency in Hz for an event, derived from its canonical `Pitch` at the audio boundary.
 * Falls back to C4 (`pitchFrequency(6000)`) only if a malformed pitch produces a non-finite or non-positive Hz.
 */
export function eventFrequencyHz(event: { pitch: Pitch }, refHz?: number): number {
  const hz = pitchToHz(event.pitch, refHz);
  if (Number.isFinite(hz) && hz > 0) {
    return hz;
  }
  return pitchFrequency(6000);
}
