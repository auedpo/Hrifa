import { beatQuarterNotes, parseMeter } from './transport';

/** Ticks in one beat of the bars readout (bar.beat.tick). */
export const TICKS_PER_BEAT = 960;

export interface PositionSettings {
  tempo: number;
  meter: string;
}

/** The result of typing a position: quarters, or null when the text is refused. */
export type ParsedPosition = number | null;

function pad(value: number, width: number): string {
  return String(value).padStart(width, '0');
}

/** `bar.beat.tick` for a position in quarters: bar 1 is quarter 0, 960 ticks per beat of the meter. */
export function formatBars(quarters: number, settings: Pick<PositionSettings, 'meter'>): string {
  const { numerator } = parseMeter(settings.meter);
  const beatQ = beatQuarterNotes(settings);
  const totalTicks = Math.max(0, Math.round((quarters / beatQ) * TICKS_PER_BEAT));
  const barTicks = numerator * TICKS_PER_BEAT;
  const bar = Math.floor(totalTicks / barTicks) + 1;
  const inBar = totalTicks % barTicks;
  const beat = Math.floor(inBar / TICKS_PER_BEAT) + 1;
  const tick = inBar % TICKS_PER_BEAT;
  return `${bar}.${beat}.${tick}`;
}

/** `MM:SS:mmm` (minutes grow to 3 digits from 100 minutes). */
export function formatTime(quarters: number, settings: Pick<PositionSettings, 'tempo'>): string {
  const totalMs = Math.max(0, Math.round((quarters * 60 * 1000) / settings.tempo));
  const minutes = Math.floor(totalMs / 60000);
  const seconds = Math.floor((totalMs % 60000) / 1000);
  return `${pad(minutes, 2)}:${pad(seconds, 2)}:${pad(totalMs % 1000, 3)}`;
}

const DIGITS = /^\d+$/;
const DECIMAL = /^\d+(\.\d+)?$/;

/** Bars text to quarters: `3`, `3.2`, `3.2.240`; beat within the meter, tick below 960; else null. */
export function parseBars(text: string, settings: Pick<PositionSettings, 'meter'>): ParsedPosition {
  const parts = text.trim().split('.');
  if (parts.length > 3 || !parts.every((part) => DIGITS.test(part))) {
    return null;
  }
  const { numerator } = parseMeter(settings.meter);
  const bar = Number(parts[0]);
  const beat = parts.length > 1 ? Number(parts[1]) : 1;
  const tick = parts.length > 2 ? Number(parts[2]) : 0;
  if (bar < 1 || beat < 1 || beat > numerator || tick >= TICKS_PER_BEAT) {
    return null;
  }
  const beatQ = beatQuarterNotes(settings);
  return ((bar - 1) * numerator + (beat - 1) + tick / TICKS_PER_BEAT) * beatQ;
}

/** Time text to quarters: `90` (seconds), `1:30`, `1:30:250` (the last part is milliseconds), `1:30.25`. */
export function parseTime(text: string, settings: Pick<PositionSettings, 'tempo'>): ParsedPosition {
  const parts = text.trim().split(':');
  let seconds: number;
  if (parts.length === 1) {
    if (!DECIMAL.test(parts[0])) {
      return null;
    }
    seconds = Number(parts[0]);
  } else if (parts.length === 2 || parts.length === 3) {
    const [min, sec, ms] = parts;
    if (!DIGITS.test(min) || !DECIMAL.test(sec) || Number(sec) >= 60) {
      return null;
    }
    if (ms !== undefined && (!DIGITS.test(ms) || ms.length > 3)) {
      return null;
    }
    seconds = Number(min) * 60 + Number(sec) + (ms === undefined ? 0 : Number(ms) / 1000);
  } else {
    return null;
  }
  return (seconds * settings.tempo) / 60;
}
