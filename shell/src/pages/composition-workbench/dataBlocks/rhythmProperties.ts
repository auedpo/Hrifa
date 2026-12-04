import type { DataPacket } from '../model';
import {
  compareRational,
  multiplyRational,
  musicalDuration,
  rational,
  rationalToNumber,
  type MusicalDuration,
  type Rational,
} from '../musicalTime';
import { readRhythmWindow, withRhythmWindow, type RhythmWindowFields } from './rhythmWindow';
import { rhythmPulseLength } from './types/rhythm';

/** The packet with its block length set to `length` quarters: the frame's extent in pulses and `musicalExtent`. */
export function withRhythmLength(
  packet: DataPacket,
  length: Rational,
  pulseUnit: MusicalDuration
): DataPacket {
  const pulse = rhythmPulseLength(packet, pulseUnit).quarterNotes;
  const extent =
    packet.frame?.unit === 'quarterNote'
      ? length
      : multiplyRational(length, rational(pulse.denominator, pulse.numerator));
  return {
    ...packet,
    frame: {
      topology: 'linear',
      ...packet.frame,
      extent: rationalToNumber(extent),
      musicalExtent: musicalDuration(length.numerator, length.denominator),
    },
  };
}

/** What the Properties panel shows of a Rhythm block: its length and window fields (a block with none plays whole). */
export interface RhythmProperties extends RhythmWindowFields {
  length: Rational;
}

export function readRhythmProperties(packet: DataPacket, length: Rational): RhythmProperties {
  const zero = rational(0);
  const fields = readRhythmWindow(packet, length) ?? {
    start: zero,
    loopOn: true,
    loopStart: zero,
    loopEnd: length,
  };
  return { ...fields, length };
}

export type RhythmPropertiesEdit = { ok: true; packet: DataPacket } | { ok: false; error: string };

/**
 * The packet with these properties changed (a field not named keeps its value), or the reason it
 * cannot be. A shorter length keeps every hit but pulls the window inside it. Pure.
 */
export function editRhythmProperties(
  packet: DataPacket,
  length: Rational,
  pulseUnit: MusicalDuration,
  change: Partial<RhythmProperties>
): RhythmPropertiesEdit {
  const zero = rational(0);
  const current = readRhythmProperties(packet, length);
  const next = { ...current, ...change };
  if (compareRational(next.length, zero) <= 0) {
    return { ok: false, error: 'The length must be longer than zero.' };
  }
  if (compareRational(next.start, next.length) >= 0) {
    return { ok: false, error: 'The playback start must be before the end of the data-block.' };
  }
  if (compareRational(next.loopStart, next.length) >= 0) {
    return { ok: false, error: 'The loop start must be before the end of the data-block.' };
  }
  const loopEnd = compareRational(next.loopEnd, next.length) > 0 ? next.length : next.loopEnd;
  if (compareRational(loopEnd, next.loopStart) <= 0) {
    return { ok: false, error: 'The loop must be longer than zero.' };
  }
  const sized =
    compareRational(next.length, length) === 0
      ? packet
      : withRhythmLength(packet, next.length, pulseUnit);
  return {
    ok: true,
    packet: withRhythmWindow(sized, {
      start: next.start,
      loopOn: next.loopOn,
      loopStart: next.loopStart,
      loopEnd,
    }),
  };
}
