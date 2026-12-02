import { parseMeter } from '../transport';

/**
 * Slack so a float chunk edge never drops or doubles a beat that sits on it. Both ends are compared in BEATS
 * with the same slack (M6 review: a start in beats and an end in quarters dropped or doubled a beat in 6/8 and x/2).
 */
const BEAT_EPSILON = 1e-9;

export interface MeterBeat {
  /** The beat's position in quarter notes (negative before the timeline's start: the count-in bar). */
  quarters: number;
  /** True on the first beat of a bar. */
  accented: boolean;
}

/** One beat of the meter in quarter notes (the denominator note). */
export function meterBeatQuarters(meter: string): number {
  return 4 / parseMeter(meter).denominator;
}

/** One bar of the meter in quarter notes. */
export function meterBarQuarters(meter: string): number {
  return parseMeter(meter).numerator * meterBeatQuarters(meter);
}

/**
 * The meter's grid beats in the half-open range `[fromQ, toQ)`, in quarter notes. The grid is anchored at
 * quarter 0 (it never restarts from where playback began); a beat is accented when its bar index is 0, with
 * a floor-mod so positions before 0 (the count-in bar) follow the same grid.
 */
export function meterGridBeats(meter: string, fromQ: number, toQ: number): MeterBeat[] {
  const { numerator } = parseMeter(meter);
  const beatQ = meterBeatQuarters(meter);
  const beats: MeterBeat[] = [];
  if (!(toQ > fromQ)) {
    return beats;
  }
  const endBeats = toQ / beatQ - BEAT_EPSILON;
  let index = Math.ceil(fromQ / beatQ - BEAT_EPSILON);
  for (;;) {
    if (index >= endBeats) {
      break;
    }
    const quarters = index * beatQ + 0;
    const beatInBar = ((index % numerator) + numerator) % numerator;
    beats.push({ quarters, accented: beatInBar === 0 });
    index += 1;
  }
  return beats;
}
