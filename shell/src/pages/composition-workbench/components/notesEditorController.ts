import type { EditorTool } from '../../../components/EditorPalette';
import {
  defaultPianoRollView,
  gridDensity,
  type PianoRollGridSource,
  type PianoRollNote,
  type PianoRollViewState,
  type VelocityRamp,
} from '../../../components/PianoRoll';
import type { NotationId, NotationRoot } from '../../../lib/pitch-output/notation';
import { pitchToMidicents, type Pitch } from '../../../lib/pitch-output/pitch';
import { jsonEqual } from '../dataBlock';
import type { DataPacket } from '../model';
import { rationalToNumber } from '../musicalTime';
import { navigationOrder } from '../noteKeyboard';
import { isNoteItem, mapMergedIds, notesOverlapping, notesRollDuration } from '../notesEdits';
import { pruneSelection, selectIds, type NoteSelection, type TimeRange } from '../noteSelection';
import { readNotesProperties } from '../notesProperties';
import { barBeatText } from '../positionWording';
import type { RadialNoteBox, RadialOffsetHit, RadialViewport } from '../radialRatioModel';
import type { RotationSessionCore } from '../rotationSession';
import { pitchLabel } from '../routeTreatments';
import { parseMeter } from '../transport';

/** The editor id the Notes data-block type names (dataBlockTypes.ts). */
export const NOTE_EDITOR_ID = 'note-roll';

export const VELOCITY_STEP = 0.1;

/**
 * The tools, in Bitwig's order. The digit is the shortcut, matched only while the roll has focus
 * (the roll handles the key, so a digit typed into a text field is never taken).
 */
export const baseTools: EditorTool[] = [
  { id: 'pointer', label: 'Pointer', shortcut: '1' },
  { id: 'time', label: 'Time', shortcut: '2' },
  { id: 'pencil', label: 'Pencil', shortcut: '3' },
  { id: 'paint', label: 'Paint', shortcut: '4' },
  { id: 'knife', label: 'Knife', shortcut: '5' },
  { id: 'eraser', label: 'Eraser', shortcut: '6' },
  { id: 'chords', label: 'Chords', shortcut: '7' },
];
export const pitchTools: EditorTool[] = [
  ...baseTools,
  { id: 'ratio', label: 'Ratio', shortcut: '8' },
];

/**
 * The editor's time zoom, in pixels per quarter note. The roll's own range stops at 16, which is a
 * few bars wide; a notes data-block can be 72000 bars, so this one zooms out to a quarter of a pixel per
 * quarter note (a 1500 px view then shows 1500 bars, the far levels of the grid's bar thinning).
 */
export const NOTE_EDITOR_TIME_ZOOM = { min: 0.25, max: 524_288 };

/**
 * The grid of a meter and grid unit for the time range the roll asks for (quarter notes): every
 * decision (which lines exist, which bar numbers print) is gridDensity.ts's, shared by the roll, the
 * velocity lane and the ruler. The count is bounded by the width on screen, never by the length.
 */
export function gridSourceFor(meter: string, gridUnit?: number): PianoRollGridSource {
  const { numerator, denominator } = parseMeter(meter);
  return (from, to, pixelsPerQuarter, extent) =>
    gridDensity({
      meter: { numerator, denominator },
      gridUnit,
      pixelsPerQuarter,
      from,
      to,
      extent,
      subLabels: true,
    });
}

/** A blank data-block opens centered on middle C; a data-block with notes is fitted to them by the roll. */
export function openingView(packet: DataPacket): PianoRollViewState {
  if (packet.items.length > 0) {
    return defaultPianoRollView;
  }
  return {
    ...defaultPianoRollView,
    framed: true,
    scrollTop: (127 - 72) * defaultPianoRollView.pixelsPerSemitone,
  };
}

/**
 * One committed time-selection move: the note lists either side of it and the band either side of it.
 * Editor-side only (never in the packet or the history): an undo or redo that lands on one of these
 * packets puts the band where it was then.
 */
export interface BandMove {
  beforeItems: DataPacket['items'];
  afterItems: DataPacket['items'];
  before: TimeRange;
  after: TimeRange;
}

export const MAX_BAND_MOVES = 50;

export interface SelectionState {
  selection: NoteSelection;
  /** The packet the selection's range was computed against. */
  basis: DataPacket;
  /** Recent time-selection moves, newest last. */
  moves: BandMove[];
}

/**
 * The selection once same-pitch overlaps were resolved: merged-away ids become their survivors (each once), notes an edit covered completely drop out, split pieces are never added. A
 * time selection keeps its span; a note selection's span is recomputed from the survivors.
 */
export function mergedSelection(
  selection: NoteSelection,
  merged: DataPacket,
  survivorOf: ReadonlyMap<string, string>
): NoteSelection {
  const present = new Set(merged.items.map((item) => item.id));
  const ids = [...mapMergedIds(selection.ids, survivorOf)].filter((id) => present.has(id));
  return selection.kind === 'time' ? { ...selection, ids } : selectIds(merged, ids);
}

export function sameRange(a: TimeRange, b: TimeRange): boolean {
  return Math.abs(a.start - b.start) < 1e-9 && Math.abs(a.end - b.end) < 1e-9;
}

/**
 * Where the band belongs when the packet changed under it: an undo of a recorded move (the packet is
 * the move's "before" while the band still sits at its "after") returns it to the move's start, a
 * redo (the packet is the "after" while the band sits at the "before") to its destination. Both the
 * notes and the band must match, so any other edit leaves a stale record unused.
 */
export function bandAfterHistory(
  moves: BandMove[],
  packet: DataPacket,
  band: TimeRange
): TimeRange {
  for (let index = moves.length - 1; index >= 0; index -= 1) {
    const move = moves[index];
    if (sameRange(band, move.after) && jsonEqual(move.beforeItems, packet.items)) {
      return move.before;
    }
    if (sameRange(band, move.before) && jsonEqual(move.afterItems, packet.items)) {
      return move.after;
    }
  }
  return band;
}

/** The furthest a time selection may reach: what the roll shows (the data-block, any note past it, a bar). */
export function selectionLimit(packet: DataPacket): number {
  const { numerator, denominator } = parseMeter(readNotesProperties(packet).timeSignature);
  return notesRollDuration(packet) + (numerator * 4) / denominator;
}

/**
 * The selection against the packet on screen: pruned, and re-ranged if the packet is not its basis.
 * A time selection keeps its kind and its span through any change (undo, redo, deletes, outside
 * edits), held to the data-block; when the notes changed, the notes it holds are the ones now overlapping
 * the span, and an undo or redo of a band move puts the band back with it.
 */
export function currentSelection(state: SelectionState, packet: DataPacket): NoteSelection {
  const pruned = pruneSelection(state.selection, packet, selectionLimit(packet));
  // A change that leaves the notes alone (the data-block's length, loop, ...) keeps the range too.
  // Identity first: a packet that only changed its length or loop shares its item list.
  const sameNotes =
    state.basis === packet ||
    state.basis.items === packet.items ||
    jsonEqual(state.basis.items, packet.items);
  if (sameNotes) {
    return pruned;
  }
  if (pruned.kind === 'time' && pruned.range) {
    const range = bandAfterHistory(state.moves, packet, pruned.range);
    return { ids: notesOverlapping(packet, range), range, kind: 'time' };
  }
  return selectIds(packet, pruned.ids);
}

/**
 * The rotation session kept after a "rotate in time" press (rotationSession.ts). Editor-side
 * transient state only. It is live while the packet still holds the items the press committed and
 * the selection is the one it left.
 */
export interface ActiveRotation {
  core: RotationSessionCore;
  items: DataPacket['items'];
  selectionKey: string;
}

/**
 * The velocity ramp kept after a Paint-can edit, as a secondary selection. Editor-side transient
 * state only (never in the packet or the history). It is live while the packet still holds the notes
 * the ramp wrote (`items`), the Paint tool is active and the selection is the one it was made under.
 * A left press in the lane in Paint ends it at once (a new ramp starts from scratch).
 */
export interface ActiveRamp {
  ramp: VelocityRamp;
  items: DataPacket['items'];
  selectionKey: string;
}

export interface RadialSessionState {
  noteId: string;
  anchorPitch: Pitch;
  anchorLabel: string;
  start: number;
  duration: number;
  velocity?: number;
  pinned: boolean;
  flicking: boolean;
  anchorClientX: number;
  anchorClientY: number;
  anchorBox: RadialNoteBox | null;
  viewport: RadialViewport;
  center: { cx: number; cy: number };
  userMoved: boolean;
  baseDir: 'above' | 'below';
  ringStart: number;
  hover: RadialOffsetHit | null;
  flickOffset: { dx: number; dy: number } | null;
  typedRaw: string;
}

export const DEFAULT_RADIAL_VIEWPORT: RadialViewport = { width: 820, height: 480 };

/**
 * What a screen reader hears when Alt+arrow lands on a note: its pitch name, where it starts (bar
 * and beat in the data-block's meter), and its place in the navigation order.
 */
export function describeNote(
  packet: DataPacket,
  id: string,
  meter: string,
  notation: NotationId = 'default',
  notationRoot: NotationRoot = 'C'
): string {
  const item = packet.items.find((entry) => entry.id === id);
  if (!item || !isNoteItem(item)) {
    return '';
  }
  const onset = rationalToNumber(item.value.onset.quarterNotes);
  const order = navigationOrder(packet);
  const name = item.value.pitches
    .map((pitch) => pitchLabel(pitchToMidicents(pitch), notation, notationRoot))
    .join(' ');
  return `${name} at ${barBeatText(onset, meter)}, selected, ${order.indexOf(id) + 1} of ${order.length}`;
}

/**
 * The note a click on a grid cell means: among notes within 50 midicents of the cell's row whose
 * span overlaps the cell, the one starting nearest the cell (the one with the smaller start on a
 * tie, whatever the packet order).
 */
export function noteAtCell(
  notes: readonly PianoRollNote[],
  cell: { pitchMidicents: number; start: number; step: number }
): PianoRollNote | undefined {
  let best: PianoRollNote | undefined;
  for (const note of notes) {
    if (
      Math.abs(note.pitchMidicents - cell.pitchMidicents) <= 50 &&
      note.start < cell.start + cell.step - 1e-9 &&
      note.start + note.duration > cell.start + 1e-9 &&
      (!best ||
        Math.abs(note.start - cell.start) < Math.abs(best.start - cell.start) - 1e-9 ||
        (Math.abs(Math.abs(note.start - cell.start) - Math.abs(best.start - cell.start)) <= 1e-9 &&
          note.start < best.start))
    ) {
      best = note;
    }
  }
  return best;
}
