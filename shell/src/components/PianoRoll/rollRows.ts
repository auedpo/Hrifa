import { pitchEquals, type Pitch } from '../../lib/pitch-output/pitch';
import { PIANO_ROLL_KEYBOARD_WIDTH } from './model';

export type RollRowTone = 'white' | 'black' | 'root' | 'subset' | 'field' | 'voice';
export type RollRowMarker =
  | 'root'
  | 'prime-3'
  | 'prime-5'
  | 'prime-7'
  | 'prime-high'
  | 'edo'
  | 'none';

export interface RollRowDescriptor {
  id: string;
  index: number;
  label: string;
  sublabel?: string;
  tone: RollRowTone;
  emphasized?: boolean;
  marker?: RollRowMarker;
  pitchMidicents: number;
  pitch?: Pitch;
  midi?: number;
}

export interface RollRowMoveResult {
  pitchMidicents: number;
  pitch?: Pitch;
  label?: string;
  rowId?: string;
}

/**
 * Opt-in vertical axis / row mapping for `PianoRoll` (`W-3`, `W-11`).
 * Row indices run top-to-bottom (`0 .. rowCount - 1`). Moving UP increases pitch / decreases row index.
 */
export interface RollRows {
  readonly kind: 'piano-12edo' | 'tuning' | 'rhythm';
  readonly rowCount: number;
  readonly gutterWidth?: number;
  rowAt(index: number): RollRowDescriptor;
  rowIndexFor(target: { pitchMidicents: number; pitch?: Pitch; rowId?: string }): number;
  moveNote?(
    note: { pitchMidicents: number; pitch?: Pitch; rowId?: string; label: string },
    deltaRows: number
  ): RollRowMoveResult;
  clampRowDelta?(
    notes: ReadonlyArray<{ pitchMidicents: number; pitch?: Pitch; rowId?: string }>,
    deltaRows: number
  ): number;
  ghostLabel?(target: {
    pitchMidicents: number;
    pitch?: Pitch;
    rowId?: string;
    fallback: string;
  }): string;
}

export type PitchAxis = RollRows;

function clamp(value: number, minimum: number, maximum: number) {
  return Math.min(maximum, Math.max(minimum, value));
}

export function midiPitchLabel(midi: number) {
  const pitchClasses = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
  return `${pitchClasses[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`;
}

const DEFAULT_12EDO_DESCRIPTORS: readonly RollRowDescriptor[] = Array.from(
  { length: 128 },
  (_, index) => {
    const midi = 127 - index;
    const pitchClass = midi % 12;
    const black = [1, 3, 6, 8, 10].includes(pitchClass);
    return {
      id: `midi:${midi}`,
      index,
      label: pitchClass === 0 ? midiPitchLabel(midi) : '',
      tone: black ? 'black' : 'white',
      emphasized: pitchClass === 0,
      marker: 'none',
      pitchMidicents: midi * 100,
      midi,
    };
  }
);

export const DEFAULT_12EDO_ROWS: RollRows = {
  kind: 'piano-12edo',
  rowCount: 128,
  gutterWidth: PIANO_ROLL_KEYBOARD_WIDTH,
  rowAt(index) {
    return DEFAULT_12EDO_DESCRIPTORS[clamp(Math.round(index), 0, 127)];
  },
  rowIndexFor(target) {
    return 127 - target.pitchMidicents / 100;
  },
  moveNote(note, deltaRows) {
    const pitchMidicents = clamp(note.pitchMidicents + deltaRows * 100, 0, 12700);
    return {
      pitchMidicents,
      label: midiPitchLabel(Math.round(pitchMidicents / 100)),
    };
  },
  clampRowDelta(moving, deltaRows) {
    if (moving.length === 0) {
      return deltaRows;
    }
    const pitches = moving.map((note) => note.pitchMidicents);
    const minStepsDown = Math.ceil(-Math.min(...pitches) / 100);
    const maxStepsUp = Math.floor((12700 - Math.max(...pitches)) / 100);
    return clamp(deltaRows, minStepsDown, maxStepsUp);
  },
  ghostLabel(target) {
    return midiPitchLabel(Math.round(target.pitchMidicents / 100));
  },
};

export function createDiscreteRollRows(options: {
  kind: 'tuning' | 'rhythm';
  rows: ReadonlyArray<Omit<RollRowDescriptor, 'index'>>;
  gutterWidth?: number;
}): RollRows {
  const raw = options.rows;
  const descriptors: RollRowDescriptor[] =
    raw.length > 0
      ? raw.map((row, index) => ({ ...row, index }))
      : [
          {
            id: 'empty:0',
            index: 0,
            label: '',
            tone: options.kind === 'rhythm' ? 'voice' : 'field',
            marker: 'none',
            pitchMidicents: 6000,
          },
        ];
  const count = descriptors.length;
  const byId = new Map<string, RollRowDescriptor>();
  for (const row of descriptors) {
    byId.set(row.id, row);
  }

  function rowIndexFor(target: { pitchMidicents: number; pitch?: Pitch; rowId?: string }): number {
    if (target.rowId !== undefined) {
      const hit = byId.get(target.rowId);
      if (hit) {
        return hit.index;
      }
    }
    if (target.pitch !== undefined) {
      const targetPitch = target.pitch;
      const hit = descriptors.find(
        (row) => row.pitch !== undefined && pitchEquals(row.pitch, targetPitch)
      );
      if (hit) {
        return hit.index;
      }
    }
    const mc = target.pitchMidicents;
    if (options.kind === 'rhythm') {
      let bestIdx = 0;
      let bestDist = Infinity;
      for (const row of descriptors) {
        const dist = Math.abs(row.pitchMidicents - mc);
        if (dist < bestDist) {
          bestDist = dist;
          bestIdx = row.index;
        }
      }
      return bestIdx;
    }

    // Tuning rows are ordered top-to-bottom (descending pitchMidicents).
    if (count === 1) {
      return (descriptors[0].pitchMidicents - mc) / 100;
    }
    for (let i = 0; i < count; i += 1) {
      if (Math.abs(descriptors[i].pitchMidicents - mc) <= 1e-6) {
        return i;
      }
    }
    if (mc > descriptors[0].pitchMidicents) {
      const gap = Math.max(1e-6, descriptors[0].pitchMidicents - descriptors[1].pitchMidicents);
      return (descriptors[0].pitchMidicents - mc) / gap;
    }
    for (let i = 0; i < count - 1; i += 1) {
      const upper = descriptors[i].pitchMidicents;
      const lower = descriptors[i + 1].pitchMidicents;
      if (mc <= upper && mc >= lower) {
        const gap = Math.max(1e-6, upper - lower);
        return i + (upper - mc) / gap;
      }
    }
    const last = count - 1;
    const tailGap = Math.max(
      1e-6,
      descriptors[last - 1].pitchMidicents - descriptors[last].pitchMidicents
    );
    return last + (descriptors[last].pitchMidicents - mc) / tailGap;
  }

  return {
    kind: options.kind,
    rowCount: count,
    gutterWidth: options.gutterWidth,
    rowAt(index) {
      return descriptors[clamp(Math.round(index), 0, count - 1)];
    },
    rowIndexFor,
    clampRowDelta(moving, deltaRows) {
      if (moving.length === 0) {
        return deltaRows;
      }
      const indices = moving.map((note) => clamp(Math.round(rowIndexFor(note)), 0, count - 1));
      const minIdx = Math.min(...indices);
      const maxIdx = Math.max(...indices);
      // Moving UP decreases index (deltaRows > 0); moving DOWN increases index (deltaRows < 0).
      return clamp(deltaRows, -(count - 1 - maxIdx), minIdx) || 0;
    },
    moveNote(note, deltaRows) {
      const currentIdx = clamp(Math.round(rowIndexFor(note)), 0, count - 1);
      const nextIdx = clamp(currentIdx - deltaRows, 0, count - 1);
      const dest = descriptors[nextIdx];
      return {
        pitchMidicents: dest.pitchMidicents,
        ...(dest.pitch !== undefined ? { pitch: dest.pitch } : {}),
        label: dest.label,
        rowId: dest.id,
      };
    },
    ghostLabel(target) {
      const idx = rowIndexFor(target);
      const nearest = clamp(Math.round(idx), 0, count - 1);
      if (Math.abs(idx - nearest) <= 0.25) {
        return descriptors[nearest].label || target.fallback;
      }
      return target.fallback;
    },
  };
}
