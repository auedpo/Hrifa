import { beatQuarterNotes, parseMeter, subdivisionParts } from './transport';

/** Ticks in one beat of the bars readout (bar.beat.tick). */
export const TICKS_PER_BEAT = 960;

export interface PositionSettings {
  tempo: number;
  meter: string;
  subdivision?: number | null;
  format?: BarsFormat;
}

/** The result of typing a position: quarters, or null when the text is refused. */
export type ParsedPosition = number | null;

function pad(value: number, width: number): string {
  return String(value).padStart(width, '0');
}

/** How the bars readout counts: `bar.beat.sub.percent` or `bar.beat.tick`. */
export type BarsFormat = 'subdivision' | 'ticks';

/** `subdivision`: parts per beat (null = sixteenths); `format` defaults to ticks. */
export type BarsSettings = Pick<PositionSettings, 'meter'> & {
  subdivision?: number | null;
  format?: BarsFormat;
};

/**
 * Bars text for a position in quarters; bar 1 is quarter 0. Ticks: `bar.beat.tick` (960 per beat).
 * Subdivision: `bar.beat.sub.percent` (sub and beat 1-based, percent 00-99; rounding carries, so
 * 99.6 percent never prints 100).
 */
export function formatBars(quarters: number, settings: BarsSettings): string {
  const { numerator } = parseMeter(settings.meter);
  const beatQ = beatQuarterNotes(settings);
  if (settings.format === 'subdivision') {
    const parts = subdivisionParts(settings.meter, settings.subdivision);
    const total = Math.max(0, Math.round((quarters / beatQ) * parts * 100));
    const percent = total % 100;
    const subs = Math.floor(total / 100);
    const beats = Math.floor(subs / parts);
    const sub = (subs % parts) + 1;
    const bar = Math.floor(beats / numerator) + 1;
    const beat = (beats % numerator) + 1;
    return `${bar}.${beat}.${sub}.${pad(percent, 2)}`;
  }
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

/**
 * Bars text to quarters, in the shown format: `3`, `3.2`, `3.2.240` (ticks) or `3.2.1.50`
 * (subdivision). Missing parts are the start; a beat, sub or tick past its range carries into the
 * next one (4/4: `1.5` = 2.1). Bar, beat or sub 0, negatives, letters and empty text are refused.
 */
export function parseBars(text: string, settings: BarsSettings): ParsedPosition {
  const parts = text.trim().split('.');
  const subdivision = settings.format === 'subdivision';
  if (parts.length > (subdivision ? 4 : 3) || !parts.every((part) => DIGITS.test(part))) {
    return null;
  }
  const { numerator } = parseMeter(settings.meter);
  const [bar, beat, third, fourth] = parts.map(Number);
  if (bar < 1 || (parts.length > 1 && beat < 1)) {
    return null;
  }
  const beatQ = beatQuarterNotes(settings);
  const beats = (bar - 1) * numerator + ((parts.length > 1 ? beat : 1) - 1);
  if (!subdivision) {
    return (beats + (parts.length > 2 ? third : 0) / TICKS_PER_BEAT) * beatQ;
  }
  if (parts.length > 2 && third < 1) {
    return null;
  }
  const count = subdivisionParts(settings.meter, settings.subdivision);
  const subs = beats * count + ((parts.length > 2 ? third : 1) - 1);
  return ((subs + (parts.length > 3 ? fourth : 0) / 100) / count) * beatQ;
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
