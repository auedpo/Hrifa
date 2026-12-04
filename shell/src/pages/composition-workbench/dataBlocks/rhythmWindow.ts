import type { MusicalPerformanceEvent } from '../audio/types';
import type { DataPacket } from '../model';
import {
  addRational,
  compareRational,
  rational,
  subtractRational,
  type Rational,
} from '../musicalTime';

/**
 * A Rhythm block's stored window, the same fields and rule as a Notes block (`scene/notesWindow.ts`):
 * Looping off plays [start, length); Looping on plays [loopStart, loopEnd). Positions are quarter notes
 * from the block's start. Stored in `packet.metadata.rhythmWindow` (own key: `rhythmLanes` and
 * `attackTimes` are other things). The block's LENGTH is the frame's, as it always was. A block with no
 * stored window plays whole, as before.
 */
export const RHYTHM_WINDOW_KEY = 'rhythmWindow';

export interface RhythmWindowFields {
  start: Rational;
  loopOn: boolean;
  loopStart: Rational;
  loopEnd: Rational;
}

export interface RhythmPlayWindow {
  start: Rational;
  end: Rational;
  length: Rational;
}

const isRational = (value: unknown): value is Rational => {
  const candidate = value as Partial<Rational> | null;
  return (
    typeof candidate === 'object' &&
    candidate !== null &&
    Number.isSafeInteger(candidate.numerator) &&
    Number.isSafeInteger(candidate.denominator) &&
    (candidate.denominator as number) > 0
  );
};

/** The stored window with each field checked against `length` (a bad one falls back), or null when none is stored. */
export function readRhythmWindow(packet: DataPacket, length: Rational): RhythmWindowFields | null {
  const raw = packet.metadata?.[RHYTHM_WINDOW_KEY];
  if (typeof raw !== 'object' || raw === null) {
    return null;
  }
  const stored = raw as Record<string, unknown>;
  const zero = rational(0);
  const within = (value: unknown): value is Rational =>
    isRational(value) && compareRational(value, zero) >= 0 && compareRational(value, length) < 0;
  const loopStart = within(stored.loopStart) ? stored.loopStart : zero;
  return {
    start: within(stored.start) ? stored.start : zero,
    loopOn: typeof stored.loopOn === 'boolean' ? stored.loopOn : true,
    loopStart,
    loopEnd:
      isRational(stored.loopEnd) &&
      compareRational(stored.loopEnd, loopStart) > 0 &&
      compareRational(stored.loopEnd, length) <= 0
        ? stored.loopEnd
        : length,
  };
}

/** The part that plays, or null when no window is stored (or it is empty). */
export function rhythmPlayWindow(packet: DataPacket, length: Rational): RhythmPlayWindow | null {
  const fields = readRhythmWindow(packet, length);
  if (!fields) {
    return null;
  }
  const start = fields.loopOn ? fields.loopStart : fields.start;
  const end = fields.loopOn ? fields.loopEnd : length;
  const span = subtractRational(end, start);
  return span.numerator > 0 ? { start, end, length: span } : null;
}

/** The packet with these window fields stored (other metadata kept). */
export function withRhythmWindow(packet: DataPacket, fields: RhythmWindowFields): DataPacket {
  return {
    ...packet,
    metadata: {
      ...packet.metadata,
      [RHYTHM_WINDOW_KEY]: {
        start: fields.start,
        loopOn: fields.loopOn,
        loopStart: fields.loopStart,
        loopEnd: fields.loopEnd,
      },
    },
  };
}

/**
 * What plays inside the window, the Notes way: a hit starting outside is kept in the block but not
 * played, a hit crossing the end is cut there, and the rest is shifted so the cycle starts at 0.
 * Lane info rides on each event's provenance, so it survives.
 */
export function windowEvents(
  events: readonly MusicalPerformanceEvent[],
  win: RhythmPlayWindow
): MusicalPerformanceEvent[] {
  const out: MusicalPerformanceEvent[] = [];
  for (const event of events) {
    const at = event.at.quarterNotes;
    if (compareRational(at, win.start) < 0 || compareRational(at, win.end) >= 0) {
      continue;
    }
    const end = addRational(at, event.duration.quarterNotes);
    const duration =
      compareRational(end, win.end) > 0
        ? subtractRational(win.end, at)
        : event.duration.quarterNotes;
    out.push({
      ...event,
      at: { quarterNotes: subtractRational(at, win.start) },
      duration: { quarterNotes: duration },
    });
  }
  return out;
}
