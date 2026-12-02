import { DEFAULT_ENTRY_VELOCITY } from '../../components/PianoRoll';
import type { Monzo } from '../../lib/harmonic-field/types';
import { centsPitch, isPlainMonzo, monzoPitch, type Pitch } from '../../lib/pitch-output/pitch';
import type { PacketBlock } from './dataBlock';
import { blankFrame, emptyPacket, packetBlock } from './dataBlocks/types/blank';
import { NOTES_TYPE_ID } from './dataBlocks/types/notes';
import { nextDataBlockName } from './dataBlockTypes';
import type { NoteEventValue } from './melodicization';
import type { DataItem } from './model';
import { musicalDuration, musicalPosition, rational, type Rational } from './musicalTime';
import { noteLabel } from './notesEdits';
import { DEFAULT_TIME_SIGNATURE, withNotesProperties } from './notesProperties';

/** Shared read-only localStorage key written by Harmonic Field Lab's chord shelf. */
export const LAB_CHORD_SHELF_KEY = 'hrifa.harmonic-field-lab.chordshelf.v1';

const DEFAULT_REF_HZ = 261.6255653005986;

export type LabChordFrame = 'parallel' | 'relative';

export interface LabShelfPitch {
  m: Monzo | null;
  c: number;
}

export interface LabShelfChord {
  id: string;
  name: string;
  pitches: LabShelfPitch[];
  frame: LabChordFrame;
  refHz: number;
  date: string;
  template: string | null;
}

function parseShelfPitch(raw: unknown): LabShelfPitch | null {
  if (typeof raw !== 'object' || raw === null) {
    return null;
  }
  const candidate = raw as { m?: unknown; c?: unknown };
  if (typeof candidate.c !== 'number' || !Number.isFinite(candidate.c)) {
    return null;
  }
  if (candidate.m === null || candidate.m === undefined) {
    return { m: null, c: candidate.c };
  }
  if (!isPlainMonzo(candidate.m)) {
    return null;
  }
  const monzo: Monzo = {};
  for (const [prime, exp] of Object.entries(candidate.m)) {
    if (exp !== 0) {
      monzo[prime] = exp;
    }
  }
  return { m: monzo, c: candidate.c };
}

function parseShelfChord(raw: unknown): LabShelfChord | null {
  if (typeof raw !== 'object' || raw === null) {
    return null;
  }
  const candidate = raw as Record<string, unknown>;
  if (typeof candidate.id !== 'string' || !candidate.id.trim()) {
    return null;
  }
  if (!Array.isArray(candidate.pitches) || candidate.pitches.length === 0) {
    return null;
  }
  const pitches: LabShelfPitch[] = [];
  for (const entry of candidate.pitches) {
    const parsed = parseShelfPitch(entry);
    if (!parsed) {
      return null;
    }
    pitches.push(parsed);
  }
  const rawName = typeof candidate.name === 'string' ? candidate.name.trim() : '';
  const frame: LabChordFrame = candidate.frame === 'relative' ? 'relative' : 'parallel';
  const refHz =
    typeof candidate.refHz === 'number' && Number.isFinite(candidate.refHz) && candidate.refHz > 0
      ? candidate.refHz
      : DEFAULT_REF_HZ;
  return {
    id: candidate.id,
    name: rawName || 'Lab chord',
    pitches,
    frame,
    refHz,
    date: typeof candidate.date === 'string' ? candidate.date : '',
    template: typeof candidate.template === 'string' ? candidate.template : null,
  };
}

/**
 * Parses serialized `hrifa.harmonic-field-lab.chordshelf.v1` JSON defensively without ever throwing.
 * Damaged entries or entries without valid pitches are skipped cleanly.
 */
export function parseLabChordShelf(raw: string | null): LabShelfChord[] {
  if (!raw) {
    return [];
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (typeof parsed !== 'object' || parsed === null) {
    return [];
  }
  const envelope = parsed as { version?: unknown; chords?: unknown };
  if (envelope.version !== 1 || !Array.isArray(envelope.chords)) {
    return [];
  }
  const chords: LabShelfChord[] = [];
  for (const entry of envelope.chords) {
    const chord = parseShelfChord(entry);
    if (chord) {
      chords.push(chord);
    }
  }
  return chords;
}

/**
 * Reads Harmonic Field Lab's chord shelf read-only from browser storage. Never writes to storage
 * and returns an empty list if storage is unavailable or unreadable.
 */
export function readLabChordShelf(storage?: Pick<Storage, 'getItem'> | null): LabShelfChord[] {
  const source = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
  if (!source) {
    return [];
  }
  try {
    return parseLabChordShelf(source.getItem(LAB_CHORD_SHELF_KEY));
  } catch {
    return [];
  }
}

function subtractMonzos(target: Monzo, root: Monzo): Monzo {
  const diff: Monzo = {};
  const primes = new Set([...Object.keys(target), ...Object.keys(root)]);
  for (const prime of primes) {
    const exp = (target[prime] ?? 0) - (root[prime] ?? 0);
    if (exp !== 0) {
      diff[prime] = exp;
    }
  }
  return diff;
}

/**
 * Converts a Harmonic Field Lab shelf chord to canonical `Pitch[]` relative to `0 = C4 (1/1)`.
 * In `'relative'` mode, field-absolute pitches are kept; in `'parallel'` mode, `pitches[0]` is
 * subtracted so the chord's root sits at `1/1` (`monzo: {}`), keeping exact monzos whenever both
 * pitch and root carry monzos and falling back to cents differences otherwise.
 */
export function labChordToPitches(
  chord: Pick<LabShelfChord, 'pitches'>,
  frame: LabChordFrame
): Pitch[] {
  const root = chord.pitches[0];
  return chord.pitches.map((pitch) => {
    if (frame === 'relative') {
      return pitch.m !== null && isPlainMonzo(pitch.m) ? monzoPitch(pitch.m) : centsPitch(pitch.c);
    }
    if (pitch.m !== null && isPlainMonzo(pitch.m) && root?.m && isPlainMonzo(root.m)) {
      return monzoPitch(subtractMonzos(pitch.m, root.m));
    }
    return centsPitch(pitch.c - (root?.c ?? 0));
  });
}

export interface LabNotesBlockOptions {
  id?: string;
  createdAt?: string;
  frame?: LabChordFrame;
  timeSignature?: string;
  subdivision?: number | null;
  existingNames?: readonly string[];
  durationQuarters?: Rational;
}

/**
 * Builds a `Notes` (`events | note`) `PacketBlock` containing a single chord event carrying the
 * shelf chord's exact canonical `Pitch[]`.
 */
export function buildNotesBlockFromLabChord(
  chord: LabShelfChord,
  options: LabNotesBlockOptions = {}
): PacketBlock {
  const frame = options.frame ?? chord.frame;
  const timeSignature = options.timeSignature ?? DEFAULT_TIME_SIGNATURE;
  const length =
    options.durationQuarters &&
    Number.isSafeInteger(options.durationQuarters.numerator) &&
    options.durationQuarters.numerator > 0 &&
    Number.isSafeInteger(options.durationQuarters.denominator) &&
    options.durationQuarters.denominator > 0
      ? options.durationQuarters
      : rational(4);
  const pitches = labChordToPitches(chord, frame);
  const baseName = chord.name.trim() || 'Lab chord';
  const name = options.existingNames
    ? nextDataBlockName(
        options.existingNames.map((entry) => ({ name: entry })),
        baseName
      )
    : baseName;
  const id =
    options.id ?? `data-block-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  const createdAt = options.createdAt ?? new Date().toISOString();
  const onset = musicalPosition(0);
  const duration = musicalDuration(length.numerator, length.denominator);
  const item: DataItem<NoteEventValue> = {
    id: 'lab-1',
    value: {
      onset,
      interOnset: duration,
      duration,
      pitches,
      velocity: DEFAULT_ENTRY_VELOCITY,
    },
    label: noteLabel(pitches, onset),
    provenance: [],
  };
  const packet = withNotesProperties(
    {
      ...emptyPacket('events', 'note'),
      items: [item],
      frame: blankFrame(length),
    },
    {
      length,
      start: rational(0),
      loopOn: true,
      loopStart: rational(0),
      loopEnd: length,
      timeSignature,
      subdivision: options.subdivision ?? null,
    }
  );
  return packetBlock(
    NOTES_TYPE_ID,
    {
      id,
      createdAt,
      name,
      length,
      timeSignature,
      subdivision: options.subdivision ?? null,
    },
    packet
  );
}
