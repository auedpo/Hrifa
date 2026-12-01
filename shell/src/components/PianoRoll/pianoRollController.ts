import {
  DEFAULT_ENTRY_VELOCITY,
  MIN_NOTE_QUARTERS,
  type PianoRollNewNote,
  type PianoRollNote,
  type PianoRollRange,
} from './model';
import { midiPitchLabel, type RollRows } from './rollRows';
import { selectionId } from './selection';

/** A drag shorter than this is a click. */
export const DRAG_PIXELS = 4;

/** Two presses this close together in time and place are a double-click. */
export const DOUBLE_PRESS_MS = 500;
export const DOUBLE_PRESS_PIXELS = 6;

export const RESIZE_HANDLE_PIXELS = 6;
export const VELOCITY_RANGE_PIXELS = 120;
/** The quietest a drawn or remembered velocity can be, so a note is never silent. */
export const MIN_DRAWN_VELOCITY = 0.01;
export const ZOOM_DRAG_SENSITIVITY = 0.01;

export interface GesturePoint {
  x: number;
  y: number;
}

/** A gesture in progress, kept by reference so the pointer math never reads a stale render. */
export type Gesture =
  | {
      kind: 'move' | 'resize' | 'resizeStart' | 'velocity';
      ids: string[];
      anchorId?: string;
      x: number;
      y: number;
      moved: boolean;
      /** A plain click on an already-selected note selects only it, but only if it was not a drag. */
      collapseTo?: string;
      /** A velocity drag reads out the dragged note's value: its velocity when the press began. */
      base?: number;
      /** A Ctrl/Cmd press that became a drag copies the notes instead of moving them. */
      copy?: boolean;
      /** A Ctrl/Cmd press on an already-selected note toggles it off on release, if it was not a drag. */
      toggleOnRelease?: string;
      /** Shift held (opt-in fluidNavigation): bypasses grid snapping live. */
      bypassSnap?: boolean;
    }
  | {
      kind: 'draw';
      start: number;
      pitchMidicents: number;
      x: number;
      y: number;
      /** The length a plain click gives the note. */
      length: number;
      /** The velocity a drag measures from, and a plain click gives the note. */
      velocity: number;
      /** Shift held (opt-in fluidNavigation): bypasses grid snapping live. */
      bypassSnap?: boolean;
    }
  | {
      kind: 'paint';
      /** Grid step index to the row index painted there. */
      cells: Map<number, number>;
      last: number;
      /** The remembered entry velocity, captured at press: every note of the stroke wears it. */
      velocity: number;
    }
  | { kind: 'erase'; ids: Set<string>; x: number; y: number }
  | { kind: 'time'; x: number; moved: boolean; additive: boolean }
  | {
      kind: 'timeMove';
      range: PianoRollRange;
      x: number;
      moved: boolean;
      /** Ctrl/Cmd held (read live): copy the content instead of moving it. */
      copy: boolean;
      /** Alt held (read live): keep the notes at the destination (merge) instead of overwriting. */
      merge: boolean;
      /** Shift held (opt-in fluidNavigation): bypasses grid snapping live. */
      bypassSnap?: boolean;
    };

export type NavDrag =
  | { kind: 'pan'; lastX: number; lastY: number }
  | {
      kind: 'zoomX';
      startX: number;
      startY: number;
      startZoom: number;
      anchorPx: number;
      musicalAnchor: number;
    }
  | {
      kind: 'zoomY';
      startX: number;
      startY: number;
      startZoom: number;
      anchorPx: number;
      anchorRow: number;
    }
  | {
      kind: 'seek';
      startX: number;
      startY: number;
    }
  | {
      kind: 'loop';
      mode: 'start' | 'end' | 'body';
      startX: number;
      startLoopStart: number;
      startLoopEnd: number;
    };

/** What the roll draws while a gesture runs. */
export interface GesturePreview {
  kind: Gesture['kind'];
  ids: ReadonlySet<string>;
  dStart: number;
  dPitch: number;
  dRows: number;
  dDuration: number;
  dVelocity: number;
  drawn?: PianoRollNewNote;
  /** The entry drag changed the length (so it is remembered). */
  lengthSet?: boolean;
  /** The entry drag changed the velocity (so it is remembered). */
  velocitySet?: boolean;
  /** A percentage that follows the pointer while a note's velocity is set. */
  readout?: { text: string; x: number; y: number };
  painted?: PianoRollNewNote[];
  /** Notes the eraser has swept over. */
  erasing?: ReadonlySet<string>;
  timeRange?: PianoRollRange;
  /** A time-selection move: the span being moved (dStart is its shift). */
  moveRange?: PianoRollRange;
  /** The drag copies instead of moving (Ctrl/Cmd). */
  copy?: boolean;
}

export interface GesturePreviewContext {
  notes: readonly PianoRollNote[];
  pixelsPerQuarter: number;
  pixelsPerSemitone: number;
  axis: RollRows;
  customRows: boolean;
  snapUnit: number;
  snapQuarters?: (quarters: number, mode?: 'nearest' | 'floor') => number;
  /** Offset steps (quarters): a dragged edge also snaps to its start plus whole multiples of these. Default `[snapUnit]`. */
  snapSteps?: readonly number[];
}

export interface NoteProjectionOptions {
  axis: RollRows;
  customRows: boolean;
  pitchColor?: (pitchMidicents: number) => string | undefined;
}

export function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

/**
 * How far a left-edge resize moves THIS note's start: the gesture's snapped delta held on the note's
 * own to the start of time and to the minimum length (so its end never moves). Null for any other
 * gesture.
 */
export function startEdgeShift(
  note: PianoRollNote,
  preview: { kind: string; dStart: number }
): number | null {
  return preview.kind === 'resizeStart'
    ? clamp(preview.dStart, -note.start, note.duration - MIN_NOTE_QUARTERS)
    : null;
}

/** A ghost drag leaves the real notes alone and draws ghosts instead. */
export function isGhostingPreview(preview: GesturePreview | null, ghostDrag: boolean): boolean {
  return (
    preview !== null &&
    (preview.kind === 'timeMove' ||
      (ghostDrag &&
        (preview.kind === 'move' || preview.kind === 'resize' || preview.kind === 'resizeStart')) ||
      (preview.kind === 'move' && preview.copy === true))
  );
}

/** Convert painted grid cells into newly drawn note payloads ordered left to right. */
export function buildPaintedNotes(
  current: Extract<Gesture, { kind: 'paint' }>,
  axis: RollRows,
  snapUnit: number,
  customRows: boolean
): PianoRollNewNote[] {
  return [...current.cells.entries()]
    .sort(([left], [right]) => left - right)
    .map(([index, rowIndex]) => {
      const row = axis.rowAt(rowIndex);
      return {
        start: index * snapUnit,
        duration: snapUnit,
        pitchMidicents: row.pitchMidicents,
        ...(customRows ? { rowId: row.id, ...(row.pitch ? { pitch: row.pitch } : {}) } : {}),
        velocity: current.velocity,
      };
    });
}

/** The time span a time-selection drag covers, snapped outward to the grid. */
export function computeTimeRangeOf(
  fromX: number,
  toX: number,
  pixelsPerQuarter: number,
  snapUnit: number
): PianoRollRange {
  const start = Math.max(
    0,
    Math.floor(Math.min(fromX, toX) / pixelsPerQuarter / snapUnit + 1e-9) * snapUnit
  );
  const end = Math.ceil(Math.max(fromX, toX) / pixelsPerQuarter / snapUnit - 1e-9) * snapUnit;
  return { start, end: end > start ? end : start + snapUnit };
}

function snapTime(
  quarters: number,
  snapUnit: number,
  snapQuarters?: (quarters: number, mode?: 'nearest' | 'floor') => number,
  bypass?: boolean
): number {
  if (bypass) {
    return quarters;
  }
  if (snapQuarters) {
    return snapQuarters(quarters, 'nearest');
  }
  return Math.round(quarters / snapUnit) * snapUnit;
}

/**
 * W-124: the nearest of the grid targets and the offset targets (the edge's drag-start position
 * plus any whole multiple of each step) to `quarters`. A tie keeps the grid target.
 */
function hybridSnap(
  quarters: number,
  edge: number,
  snapUnit: number,
  snapQuarters: ((quarters: number, mode?: 'nearest' | 'floor') => number) | undefined,
  steps: readonly number[]
): number {
  let best = snapQuarters
    ? snapQuarters(quarters, 'nearest')
    : Math.round(quarters / snapUnit) * snapUnit;
  for (const step of steps) {
    if (!(step > 0)) {
      continue;
    }
    const candidate = edge + Math.round((quarters - edge) / step) * step;
    if (candidate >= 0 && Math.abs(candidate - quarters) < Math.abs(best - quarters) - 1e-9) {
      best = candidate;
    }
  }
  return best;
}

/** Derive the live visual preview state for any active PianoRoll gesture. */
export function computeGesturePreview(
  current: Gesture,
  point: GesturePoint,
  ctx: GesturePreviewContext
): GesturePreview {
  const { notes, pixelsPerQuarter, pixelsPerSemitone, axis, customRows, snapUnit, snapQuarters } =
    ctx;
  const blank = {
    kind: current.kind,
    ids: new Set<string>(),
    dStart: 0,
    dPitch: 0,
    dRows: 0,
    dDuration: 0,
    dVelocity: 0,
  };
  if (current.kind === 'draw') {
    // The press point is the origin of an x/y pad: sideways sets the length, up and down the
    // velocity, each by its own dead zone and independent of the other, so a drag that wanders
    // on one axis never locks out the other.
    const dx = point.x - current.x;
    const dy = point.y - current.y;
    const sized = Math.abs(dx) >= DRAG_PIXELS;
    const voiced = Math.abs(dy) >= DRAG_PIXELS;
    // The dead zone is taken off the travel, so the value leaves the remembered one smoothly.
    const velocity = voiced
      ? Math.round(
          clamp(
            current.velocity - (dy - Math.sign(dy) * DRAG_PIXELS) / VELOCITY_RANGE_PIXELS,
            MIN_DRAWN_VELOCITY,
            1
          ) * 100
        ) / 100
      : clamp(current.velocity, MIN_DRAWN_VELOCITY, 1);
    // Length grows from the press point (the pad origin), not from the remembered length: the
    // travel snaps to the grid and a drag left of the origin gives one grid unit. A click inside
    // the dead zone keeps the remembered length.
    const rawDuration = dx / pixelsPerQuarter;
    const duration = sized
      ? snapQuarters && !current.bypassSnap
        ? Math.max(
            MIN_NOTE_QUARTERS,
            snapQuarters(Math.max(0, current.start + rawDuration), 'nearest') - current.start
          )
        : Math.max(
            current.bypassSnap ? MIN_NOTE_QUARTERS : snapUnit,
            snapTime(rawDuration, snapUnit, snapQuarters, current.bypassSnap)
          )
      : current.length;
    const startRow = customRows
      ? axis.rowAt(
          clamp(
            Math.round(axis.rowIndexFor({ pitchMidicents: current.pitchMidicents })),
            0,
            Math.max(0, axis.rowCount - 1)
          )
        )
      : undefined;
    return {
      ...blank,
      lengthSet: sized,
      velocitySet: voiced,
      readout: { text: `${Math.round(velocity * 100)}%`, x: point.x, y: point.y },
      drawn: {
        start: current.start,
        duration,
        pitchMidicents: current.pitchMidicents,
        ...(startRow
          ? { rowId: startRow.id, ...(startRow.pitch ? { pitch: startRow.pitch } : {}) }
          : {}),
        velocity,
      },
    };
  }
  if (current.kind === 'paint') {
    return { ...blank, painted: buildPaintedNotes(current, axis, snapUnit, customRows) };
  }
  if (current.kind === 'erase') {
    return { ...blank, erasing: new Set(current.ids) };
  }
  if (current.kind === 'time') {
    return {
      ...blank,
      timeRange: computeTimeRangeOf(current.x, point.x, pixelsPerQuarter, snapUnit),
    };
  }
  if (current.kind === 'timeMove') {
    // Time only, on the grid (unless Shift bypasses snap), and the span never starts before 0.
    const dStart = Math.max(
      snapTime(
        (point.x - current.x) / pixelsPerQuarter,
        snapUnit,
        snapQuarters,
        current.bypassSnap
      ),
      -current.range.start
    );
    return {
      ...blank,
      dStart,
      moveRange: current.range,
      timeRange: { start: current.range.start + dStart, end: current.range.end + dStart },
      copy: current.copy,
      // The mode in words, only when it is not the default (overwrite).
      readout:
        current.moved && (current.copy || current.merge)
          ? {
              text: [current.copy ? 'Copy' : null, current.merge ? 'Merge' : null]
                .filter(Boolean)
                .join(' + '),
              x: point.x,
              y: point.y,
            }
          : undefined,
    };
  }
  const rawDxQuarters = (point.x - current.x) / pixelsPerQuarter;
  const bypass = 'bypassSnap' in current ? Boolean(current.bypassSnap) : false;
  let dx = snapTime(rawDxQuarters, snapUnit, snapQuarters, bypass);
  const dy = point.y - current.y;
  const ids = new Set(current.ids);
  if (
    !bypass &&
    (current.kind === 'move' || current.kind === 'resize' || current.kind === 'resizeStart')
  ) {
    const anchor =
      (current.anchorId
        ? notes.find((note) => selectionId(note) === current.anchorId)
        : undefined) ?? notes.find((note) => ids.has(selectionId(note)));
    if (anchor) {
      const steps = ctx.snapSteps?.length ? ctx.snapSteps : [snapUnit];
      const edgeDelta = (edge: number) =>
        hybridSnap(Math.max(0, edge + rawDxQuarters), edge, snapUnit, snapQuarters, steps) - edge;
      const anchorEnd = anchor.start + anchor.duration;
      if (current.kind === 'resizeStart') {
        dx = edgeDelta(anchor.start);
      } else if (current.kind === 'resize') {
        dx = edgeDelta(anchorEnd);
      } else {
        // A whole-note move: its start or its end may catch a target; the nearer catch wins.
        const fromStart = edgeDelta(anchor.start);
        const fromEnd = edgeDelta(anchorEnd);
        dx =
          Math.abs(fromEnd - rawDxQuarters) < Math.abs(fromStart - rawDxQuarters)
            ? fromEnd
            : fromStart;
      }
    }
  }
  let dStart = current.kind === 'move' || current.kind === 'resizeStart' ? dx : 0;
  let dRows = current.kind === 'move' ? -Math.round(dy / pixelsPerSemitone) || 0 : 0;
  let dPitch = current.kind === 'move' ? dRows * 100 : 0;
  if (current.kind === 'move') {
    // One delta for the whole group, clamped once (at the start of time and the axis's ends),
    // so a group keeps its shape and the preview is exactly what the owner will commit.
    const moving = notes.filter((note) => ids.has(selectionId(note)));
    if (moving.length) {
      dStart = Math.max(dStart, -Math.min(...moving.map((note) => note.start)));
      if (customRows && axis.clampRowDelta && axis.moveNote) {
        dRows = axis.clampRowDelta(moving, dRows);
        const first = moving[0];
        const movedFirst = axis.moveNote(first, dRows);
        dPitch = movedFirst.pitchMidicents - first.pitchMidicents;
      } else {
        const pitches = moving.map((note) => note.pitchMidicents);
        dPitch = clamp(dPitch, -Math.min(...pitches), 12700 - Math.max(...pitches));
        dRows = Math.round(dPitch / 100);
      }
    }
  }
  const dVelocity = current.kind === 'velocity' ? clamp(-dy / VELOCITY_RANGE_PIXELS, -1, 1) : 0;
  return {
    kind: current.kind,
    ids,
    dStart,
    dPitch,
    dRows,
    dDuration: current.kind === 'resize' ? dx : 0,
    dVelocity,
    copy: current.kind === 'move' && current.copy ? true : undefined,
    readout:
      current.kind === 'velocity' && current.moved
        ? {
            text: `${Math.round(clamp((current.base ?? 1) + dVelocity, 0, 1) * 100)}%`,
            x: point.x,
            y: point.y,
          }
        : current.kind === 'move' && current.copy && current.moved
          ? { text: 'Copy', x: point.x, y: point.y }
          : undefined,
  };
}

/** Project the notes as drawn during an active gesture (or return unchanged when idle/ghosting). */
export function deriveShownNotes(
  notes: PianoRollNote[],
  preview: GesturePreview | null,
  ghosting: boolean,
  opts: NoteProjectionOptions
): PianoRollNote[] {
  if (!preview || ghosting) {
    return notes;
  }
  const { axis, customRows, pitchColor } = opts;
  const changed = notes.map((note) => {
    if (!preview.ids.has(selectionId(note))) {
      return note;
    }
    const edge = startEdgeShift(note, preview);
    if (customRows && axis.moveNote) {
      const moved = preview.dRows !== 0 ? axis.moveNote(note, preview.dRows) : null;
      const pitchMidicents = moved ? moved.pitchMidicents : note.pitchMidicents;
      return {
        ...note,
        ...(moved?.pitch ? { pitch: moved.pitch } : {}),
        ...(moved?.rowId ? { rowId: moved.rowId } : {}),
        ...(moved?.label ? { label: moved.label } : {}),
        color: pitchColor?.(pitchMidicents) ?? note.color,
        start: Math.max(0, note.start + (edge ?? preview.dStart)),
        pitchMidicents,
        duration: Math.max(MIN_NOTE_QUARTERS, note.duration + preview.dDuration - (edge ?? 0)),
        velocity: clamp((note.velocity ?? 1) + preview.dVelocity, 0, 1),
      };
    }
    const pitchMidicents = clamp(note.pitchMidicents + preview.dPitch, 0, 12700);
    return {
      ...note,
      color: pitchColor?.(pitchMidicents) ?? note.color,
      start: Math.max(0, note.start + (edge ?? preview.dStart)),
      pitchMidicents,
      duration: Math.max(MIN_NOTE_QUARTERS, note.duration + preview.dDuration - (edge ?? 0)),
      velocity: clamp((note.velocity ?? 1) + preview.dVelocity, 0, 1),
    };
  });
  const entered: PianoRollNote[] = [
    ...(preview.drawn
      ? [
          {
            id: '\u0000drawing',
            label: '',
            ...preview.drawn,
            color: pitchColor?.(preview.drawn.pitchMidicents),
          },
        ]
      : []),
    ...(preview.painted ?? []).map((note, index) => ({
      id: `\u0000paint:${index}`,
      label: '',
      velocity: DEFAULT_ENTRY_VELOCITY,
      ...note,
      color: pitchColor?.(note.pitchMidicents),
    })),
  ];
  return entered.length ? [...changed, ...entered] : changed;
}

/** Derive ghost notes for dragged notes or moved time selections. */
export function deriveGhostNotes(
  notes: readonly PianoRollNote[],
  preview: GesturePreview | null,
  ghosting: boolean,
  opts: NoteProjectionOptions
): PianoRollNote[] {
  if (!preview || !ghosting) {
    return [];
  }
  const { axis, customRows, pitchColor } = opts;
  if (preview.moveRange) {
    // A time-selection move: the part of each note inside the span, shifted. Notes crossing the
    // span's edges are cut there, so only the part that will move is drawn.
    const { start: from, end: to } = preview.moveRange;
    return notes.flatMap((note) => {
      const start = Math.max(note.start, from);
      const end = Math.min(note.start + note.duration, to);
      if (end - start <= 1e-9) {
        return [];
      }
      return [
        {
          ...note,
          id: `ghost:${note.id}`,
          sourceId: selectionId(note),
          start: start + preview.dStart,
          duration: end - start,
          color: pitchColor?.(note.pitchMidicents) ?? note.color,
        },
      ];
    });
  }
  return notes
    .filter((note) => preview.ids.has(selectionId(note)))
    .map((note) => {
      const moved =
        customRows && preview.dRows !== 0 && axis.moveNote
          ? axis.moveNote(note, preview.dRows)
          : null;
      const pitchMidicents = moved
        ? moved.pitchMidicents
        : customRows
          ? note.pitchMidicents
          : clamp(note.pitchMidicents + preview.dPitch, 0, 12700);
      const nextPitch = moved?.pitch ?? note.pitch;
      const nextRowId = moved?.rowId ?? note.rowId;
      return {
        ...note,
        ...(nextPitch ? { pitch: nextPitch } : {}),
        ...(nextRowId ? { rowId: nextRowId } : {}),
        id: `ghost:${note.id}`,
        sourceId: selectionId(note),
        start: Math.max(0, note.start + (startEdgeShift(note, preview) ?? preview.dStart)),
        pitchMidicents,
        // Recolored as the pitch under the pointer changes.
        color: pitchColor?.(pitchMidicents) ?? note.color,
        duration: Math.max(
          MIN_NOTE_QUARTERS,
          note.duration + preview.dDuration - (startEdgeShift(note, preview) ?? 0)
        ),
        label:
          preview.kind === 'move'
            ? customRows && axis.ghostLabel
              ? axis.ghostLabel({
                  pitchMidicents,
                  pitch: nextPitch,
                  rowId: nextRowId,
                  fallback: moved?.label ?? note.label,
                })
              : midiPitchLabel(Math.round(pitchMidicents / 100))
            : note.label,
      };
    });
}
