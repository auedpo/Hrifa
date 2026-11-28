import {
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { Group, Text } from '@mantine/core';
import type { Pitch } from '../../lib/pitch-output/pitch';
import { ActionIcon, Button, Switch } from '../../ui';
import {
  actionEnabled,
  EditorContextMenu,
  EditorPalette,
  shortcutMatch,
  type EditorAction,
  type EditorTool,
} from '../EditorPalette';
import { useInfoBarActive } from '../InfoBar';
import { gridWindow, rollGridLines } from './grid';
import { adaptiveSubdivision } from './gridDensity';
import { HorizontalScrollbar } from './HorizontalScrollbar';
import {
  DEFAULT_ENTRY_VELOCITY,
  MIN_NOTE_QUARTERS,
  PIANO_ROLL_KEYBOARD_WIDTH,
  type PianoRollGridLine,
  type PianoRollGridSource,
  type PianoRollNewNote,
  type PianoRollNote,
  type PianoRollRange,
  type PianoRollViewState,
} from './model';
import { DEFAULT_12EDO_ROWS, midiPitchLabel, type RollRows } from './rollRows';
import { clampScrollLeft, isWrittenEcho, recordWritten, scrollRange } from './scrollSync';
import {
  clickSelection,
  marqueeSelection,
  noteRect,
  notesInRect,
  rectFromCorners,
  selectionId,
  type PixelRect,
} from './selection';
import {
  layerSpan,
  SAFE_TIMELINE_WIDTH,
  timelineLayout,
  type TimelineLayout,
} from './timelineLayout';
import { toolCursorStyle, useModifierKeys } from './toolCursors';
import { velocityFillColor, velocityLevel } from './velocityFill';
import classes from './PianoRoll.module.css';

const SMUFL_RE = /([\uE260-\uE4FF]+)/g;

function renderPitchLabel(text: string): ReactNode {
  if (!/[\uE260-\uE4FF]/.test(text)) {
    return text;
  }
  return (
    <span>
      {text.split(SMUFL_RE).map((part, index) =>
        index % 2 === 1 ? (
          <span key={index} className={classes.smuflGlyph}>
            {part}
          </span>
        ) : (
          part
        )
      )}
    </span>
  );
}

const KEYBOARD_WIDTH = PIANO_ROLL_KEYBOARD_WIDTH;
const RULER_HEIGHT = 2 * 16;
const DEFAULT_MIN_TIME_ZOOM = 16;
const DEFAULT_MAX_TIME_ZOOM = 524_288;
const MIN_PITCH_ZOOM = 12;
const MAX_PITCH_ZOOM = 36;

/** What a panel drawn under a detached-scroll roll (the velocity lane) needs to line up with it. */
export interface PianoRollScrollMetrics {
  /** The timeline's width in pixels. */
  contentWidth: number;
  /** The roll's visible timeline width (without its vertical scrollbar). */
  viewWidth: number;
  /** The roll's vertical scrollbar width (the lane and bar already leave this room on the right). */
  scrollbarWidth: number;
  /** The height of the whole unified panel, for a limit expressed as a share of it. */
  panelHeight: number;
  /** The left key/row gutter width in pixels, so a lane under the roll aligns with custom `RollRows`. */
  gutterWidth: number;
}

export interface PianoRollProps {
  notes: PianoRollNote[];
  duration: number;
  /** The owner's bar and beat lines: every line, or a source asked only for the range on screen. */
  gridLines: PianoRollGridLine[] | PianoRollGridSource;
  view: PianoRollViewState;
  onViewChange(view: PianoRollViewState): void;
  playhead?: number;
  isPlaying?: boolean;
  height?: number;
  ariaLabel?: string;
  /** Hide the zoom and follow controls, for a compact roll whose view is set by its owner. */
  showToolbar?: boolean;
  /**
   * Note selection is on when `onSelectionChange` is given: click a note, shift/ctrl-click to toggle,
   * drag on empty space to marquee-select, and Escape or a click on empty space to clear. The owner
   * holds the selection, so it can act on it (capture to the desk, for example).
   */
  selectedIds?: string[];
  onSelectionChange?(ids: string[]): void;
  /** Mutually exclusive modes, shown on the palette at the roll's right edge. */
  tools?: EditorTool[];
  activeTool?: string;
  onToolChange?(id: string): void;
  /** One-shot actions on the selection: palette buttons, right-click menu items and key shortcuts. */
  actions?: EditorAction[];
  /**
   * Editing. Each callback is optional and a roll with none behaves as a viewer with selection. The
   * roll holds no edit state beyond a gesture in progress: it previews a drag and reports it once, on
   * release, so one drag is one call (and one undo step for an owner that records edits). Ids are
   * selection ids (a chord is one id). Times are quarter notes snapped to the grid; pitches are whole
   * semitones in midicents.
   *
   * - `onAddNote`: with the tool `pencil` active, a click on empty space, and with the tool `pointer`
   *   a double-click on empty space (the second press held). From the press point, a drag sideways
   *   sets the note's length and a drag up or down its velocity (shown as a percentage), both at
   *   once; each is remembered for the next note.
   * - `onMoveNotes`: dragging a note moves the whole selection by the deltas. A Ctrl/Cmd press on a
   *   note that becomes a drag COPIES instead (a third argument `{ copy: true }`, ghosts and a copy
   *   cursor shown); a Ctrl/Cmd press that is not dragged still toggles the note's selection.
   * - `onResizeNotes`: dragging a note's right edge changes the selection's durations by the delta.
   * - `onResizeNotesStart`: dragging a note's LEFT edge changes the selection's starts by the same
   *   snapped delta with each end fixed (each note held at 0 and at the minimum length). The edge
   *   zones are min(6 px, a third of the note's width) on each side, so a short note keeps a middle
   *   that moves it. Opt-in: without the callback the left edge is part of the note's body.
   * - `onDeleteNotes`: with the tool `eraser` active, the notes swept over while the button was
   *   held, reported once on release (Escape cancels); with the tool `pointer`, a double-click on
   *   a note.
   * - `onVelocityChange`: Alt-dragging a note up or down changes the velocity of the selection (or,
   *   if the note is not selected, of that note alone) by one offset, a fraction of the 0 to 1 range,
   *   and shows the dragged note's percentage while it moves. Each note ends at its own original
   *   value plus the offset, clamped to 0 and 1 on its own.
   */
  onAddNote?(note: PianoRollNewNote): void;
  onMoveNotes?(
    ids: string[],
    delta: { start: number; pitchMidicents: number; deltaRows?: number },
    options?: { copy: boolean }
  ): void;
  onResizeNotes?(ids: string[], deltaDuration: number): void;
  onResizeNotesStart?(ids: string[], deltaStart: number): void;
  onDeleteNotes?(ids: string[]): void;
  onVelocityChange?(ids: string[], delta: number): void;
  /**
   * Reported when a marquee ends: the time span it covered, snapped to the grid. A selection can
   * reach over empty space, so the owner may keep this range beside the selected ids. The time `timeOnly` is true for the Time tool (notes inside
   * or not) and for a Pointer marquee that caught no notes: the selection is then a time selection.
   */
  onMarqueeRange?(range: PianoRollRange, timeOnly: boolean, additive?: boolean): void;
  /**
   * Moving a time selection (needs `selectedRange`): pressing inside the band with the Time tool (or
   * the Pointer tool, on empty space) and dragging moves the content of that span sideways in time.
   * The roll previews the content as ghosts and the band at its new place, snapped to the grid and
   * held at the start of time, and reports once on release (Escape cancels) the span and the
   * shift in quarter notes. The owner makes the edit (splitting notes at the span's edges). The
   * modifiers are read live (at each pointer move and at release): Ctrl/Cmd copies, Alt keeps the
   * notes at the destination (merge instead of the default overwrite); a third argument
   * `{ copy, merge }` is passed only when either is held, and a label names the mode while dragging.
   */
  onMoveTimeRange?(
    range: PianoRollRange,
    delta: number,
    options?: { copy: boolean; merge: boolean }
  ): void;
  /** A band drawn behind the notes over this span: the owner passes it only for a time selection. */
  selectedRange?: PianoRollRange | null;
  /**
   * A faint neutral band behind the notes over the time the selected notes occupy. The owner passes
   * it for a note selection and never together with `selectedRange` (one band at a time).
   */
  selectedItemsRange?: PianoRollRange | null;
  /**
   * Ghost drag (opt-in): while a note is dragged to move or resize it, the real note stays where it
   * is and a ghost follows the pointer, labelled with the pitch under it. The edit commits on
   * release and Escape cancels the drag. Without it the notes themselves follow the pointer.
   */
  ghostDrag?: boolean;
  /**
   * The end of the playback area, in quarter notes (opt-in). Drawn as bracket markers on the ruler
   * and a line through the roll, with the stretch after it dimmed. Notes may extend past it; the
   * roll only marks where playback stops.
   */
  endMarker?: number;
  /**
   * A loop span, in quarter notes (opt-in): a band along the top of the ruler and a faint tint
   * through the roll. Display only unless `onLoopChange` is provided.
   */
  loopBand?: { start: number; end: number };
  /**
   * Opt-in ruler seek callback: clicking on the ruler seeks to that quarter-note position
   * (snapped to grid unless Shift is held).
   */
  onSeek?(quarters: number): void;
  /**
   * Opt-in loop band drag callback: dragging the loop band's start edge, end edge, or body
   * updates the loop span in quarter notes.
   */
  onLoopChange?(loop: { start: number; end: number }): void;
  /**
   * Fill mode (opt-in): the roll takes the full width and height its parent gives it (the parent
   * must have a definite height) instead of a fixed `height`, so it resizes with its panel, and the
   * timeline is at least as wide as the view so the grid runs to the right edge.
   */
  fill?: boolean;
  /**
   * Wheel zoom (opt-in): Ctrl/Cmd and the wheel zooms time around the pointer, Ctrl/Cmd+Alt zooms
   * pitch, and Shift or Alt and the wheel scrolls sideways. The plain wheel always scrolls the keys up and
   * down. Zoom and scroll are the owner's view state, never an edit.
   */
  wheelZoom?: boolean;
  /**
   * The zoom range in time, in pixels per quarter note (default 16 to 192). A long-clip editor
   * passes a lower minimum so zooming out reaches hundreds of bars.
   */
  timeZoomRange?: { min: number; max: number };
  /**
   * The zoom range in pitch, in pixels per row (default 12 to 36). Microtonal or tuning-aware
   * editors pass a higher maximum (e.g. 96) so dense spacing and labels stay legible.
   */
  pitchZoomRange?: { min: number; max: number };
  /**
   * Fluid DAW/Blender navigation (opt-in): middle-mouse drag 2D X/Y pan, vertical drag on the time
   * ruler to zoom X around the pointer, horizontal drag on the key-gutter to zoom Y around the
   * pointer, and holding Shift during move/resize/resizeStart/timeMove/draw to bypass grid snap.
   * Pass `{ invertZoomDrag: true }` to flip the ruler/gutter zoom drag directions.
   */
  fluidNavigation?: boolean | { invertZoomDrag?: boolean };
  /**
   * The grid subdivision, in quarter notes (opt-in): drives snapping, the paint can, the knife and
   * the dotted grid lines. Without it the grid adapts to the zoom.
   */
  gridUnit?: number;
  /**
   * Bitwig-style adaptive/selected grid label shown in the bottom-right corner of the roll
   * (e.g. `1/16`, `1/32768`, `1 bar`, `Ratio 3:4`).
   */
  gridGuide?: string;
  /**
   * Optional non-uniform snap function in quarter notes (opt-in, e.g. dual-guide polyrhythm
   * `P:Q` snapping). When omitted, snapping rounds to `gridUnit` / adaptive subdivision.
   */
  snapQuarters?: (quarters: number, mode?: 'nearest' | 'floor') => number;
  /**
   * The length a note entered by a click or double-click gets, in quarter notes; the grid unit when
   * unset. Dragging sideways with the pencil sets a new one and reports it here, so the owner can
   * remember it for the next note.
   */
  entryLength?: number;
  onEntryLengthChange?(length: number): void;
  /**
   * The velocity (0 to 1) a note entered by a click gets; the default entry velocity when unset.
   * Dragging up or down while entering a note sets a new one and reports it here, like the length.
   */
  entryVelocity?: number;
  onEntryVelocityChange?(velocity: number): void;
  /** With the tool `paint`: one note per grid step swept over, at the pitch under the pointer, on release. */
  onPaintNotes?(notes: PianoRollNewNote[]): void;
  /** With the tool `knife`: a click on a note, with the grid line nearest the pointer (quarter notes). */
  onSplitNote?(id: string, at: number): void;
  /**
   * Velocity fill (opt-in): a note's saturation follows its velocity, so a soft note is
   * both fainter and greyer and a loud one is full strength. Without it the roll keeps its plain
   * velocity dimming.
   */
  velocityFill?: boolean;
  /**
   * Unified panel (opt-in, with `fill`): the keyboard column sits outside the scroller, which
   * scrolls vertically only. The roll's `view.scrollLeft` is the single source of truth for the
   * horizontal position: the roll, `lane` and the one scrollbar (drawn under them, at the panel's
   * bottom) all follow it, and the palette spans the whole panel's height. The panel is one focus
   * scope, so shortcuts work after a click anywhere in it. The wheel works over the keys, the lane
   * and the palette too.
   */
  detachedScroll?: boolean;
  /** Under the roll, above the scrollbar, in the same column (a velocity lane). Detached scroll only. */
  lane?(metrics: PianoRollScrollMetrics): ReactNode;
  /** In the scrollbar row, under the keys. Detached scroll only. */
  barGutter?: ReactNode;
  /**
   * The color a note at this pitch wears (undefined: the note's own color, else the single note
   * color). Entry, paint and ghost previews, and a note being dragged, take it for the pitch under
   * the pointer, so a preview is the color the note will have.
   */
  pitchColor?(pitchMidicents: number): string | undefined;
  /** Extra plain-key shortcuts handled while the panel has focus (same guards as tools and actions). */
  keyActions?: Array<{ shortcut: string; run(): void }>;
  /**
   * Scrolls the roll just far enough to bring a note (its sourceId, or id) fully into view, once
   * per new token (the owner bumps it after moving the selection by keyboard). Opt-in.
   */
  reveal?:
    | { id: string; token: number }
    | {
        /** A time and pitch span instead of a note: quarters, and midicents (low, optional high). */
        start: number;
        end: number;
        pitchMidicents: number;
        pitchEndMidicents?: number;
        token: number;
      }
    | null;
  /**
   * Pick-pitch mode (opt-in, with selection): the owner is waiting for the user to choose a pitch
   * Press on a pitch row calls `onPick` with that row's midi number (or continuous midi equivalent
   * on non-12-EDO rows) and the optional exact row `{ pitchMidicents, pitch }`. That press is a
   * pick only: it selects nothing, starts no draw, marquee or move, and never changes the selection.
   * Escape and Enter are left to the owner (the roll's Escape does not clear the selection while
   * this is set); the other roll shortcuts are off except the tool shortcuts. The owner clears the
   * prop to leave the mode.
   */
  pickPitch?: {
    hint: string;
    onPick(
      midi: number,
      picked?: {
        pitchMidicents: number;
        pitch?: Pitch;
        upperPitchMidicents?: number;
        upperPitch?: Pitch;
      }
    ): void;
  } | null;
  /**
   * Tool cursors (opt-in): the note body shows a move cursor, its edges a horizontal-resize cursor,
   * Alt over a note the vertical-resize (velocity) cursor, Ctrl/Cmd the copy cursor, a drag the
   * matching grabbing or resize cursor, and each tool its own (toolCursors.ts). They follow the
   * modifier keys as they are pressed and released. Without it the roll keeps its plain cursors.
   */
  toolCursors?: boolean;
  /**
   * Ghost notes (opt-in): notes drawn like real ones at reduced opacity that the owner wants shown (a chord being previewed, an
   * anchor). Display only: they take no pointer events and never touch selection, hit-testing,
   * scroll extents or edits. Placed by the roll's midicent mapping, so a fractional or off-grid
   * pitch sits between rows. Without it nothing is drawn.
   */
  ghostNotes?: PianoRollGhostNote[];
  /**
   * With the tool `chords` active (opt-in): a primary press on the roll (a note included) reports
   * the grid cell under it (`step` is one grid step), pitch snapped to the row as the pencil does and onset to the grid. It
   * creates no note, makes no sound and leaves the selection alone.
   */
  onAnchorClick?(anchor: {
    pitchMidicents: number;
    pitch?: Pitch;
    rowId?: string;
    start: number;
    step: number;
    /** True when Ctrl (or Cmd) was held for the click. Opt-in extension of W-15. */
    ctrlKey?: boolean;
  }): void;
  /**
   * With the tool `chords` active (opt-in): the grid cell under the pointer, snapped exactly like
   * `onAnchorClick`, reported when it changes; `null` when the pointer leaves the roll or the tool
   * changes. Display only: no note, no sound, no selection change.
   */
  onAnchorHover?(
    anchor: {
      pitchMidicents: number;
      pitch?: Pitch;
      rowId?: string;
      start: number;
      step: number;
    } | null
  ): void;
  /**
   * Opt-in vertical axis / row model (`W-3`, `W-91`): defaults to the 128-row 12-EDO piano
   * mapper when omitted so existing consumers stay unchanged (`W-11`).
   */
  rows?: RollRows;
}

/** One ghost note: pitch in midicents (or canonical Pitch / rowId), onset and duration in quarter notes. */
export interface PianoRollGhostNote {
  pitchMidicents: number;
  pitch?: Pitch;
  rowId?: string;
  start: number;
  duration: number;
  variant: 'hover' | 'pinned' | 'anchor';
  /** Drawn on the note itself (when it is wide enough), or beside it per `labelPlacement`. */
  label?: string;
  /**
   * Where the label sits: `on-note` (default) inside the ghost, only when it is wide enough;
   * `side` just right of the ghost, whatever its width. The label never takes pointer events.
   */
  labelPlacement?: 'on-note' | 'side';
}

/** A gesture in progress, kept by reference so the pointer math never reads a stale render. */
type Gesture =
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

type NavDrag =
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

const ZOOM_DRAG_SENSITIVITY = 0.01;

/** What the roll draws while a gesture runs. */
interface GesturePreview {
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

/** A drag shorter than this is a click. */
const DRAG_PIXELS = 4;

/** Two presses this close together in time and place are a double-click. */
const DOUBLE_PRESS_MS = 500;
const DOUBLE_PRESS_PIXELS = 6;

const RESIZE_HANDLE_PIXELS = 6;
const VELOCITY_RANGE_PIXELS = 120;
/** The quietest a drawn or remembered velocity can be, so a note is never silent. */
const MIN_DRAWN_VELOCITY = 0.01;

/**
 * How far a left-edge resize moves THIS note's start: the gesture's snapped delta held on the note's
 * own to the start of time and to the minimum length (so its end never moves). Null for any other
 * gesture.
 */
function startEdgeShift(note: PianoRollNote, preview: { kind: string; dStart: number }) {
  return preview.kind === 'resizeStart'
    ? clamp(preview.dStart, -note.start, note.duration - MIN_NOTE_QUARTERS)
    : null;
}

function clamp(value: number, minimum: number, maximum: number) {
  return Math.min(maximum, Math.max(minimum, value));
}

interface RollLayerHandlers {
  beginPan(event: ReactPointerEvent<HTMLElement>): void;
  beginGutterZoom(event: ReactPointerEvent<HTMLElement>): void;
  beginRulerZoom(event: ReactPointerEvent<HTMLElement>): void;
  beginRulerSeek(event: ReactPointerEvent<HTMLElement>): void;
  beginLoopDrag(event: ReactPointerEvent<HTMLElement>, widthPx: number): void;
  moveNavDrag(event: ReactPointerEvent<HTMLElement>): boolean;
  endNavDrag(event?: ReactPointerEvent<HTMLElement>): boolean;
  cancelNavDrag(): void;
  pickRow(rowIndex: number, timeStamp: number): void;
  setPickHover(rowIndex: number | null): void;
}

const KeyboardLayer = memo(function KeyboardLayer({
  axis,
  pixelsPerSemitone,
  pickPitchActive,
  pickHover,
  fluidNotDetached,
  handlersRef,
}: {
  axis: RollRows;
  pixelsPerSemitone: number;
  pickPitchActive: boolean;
  pickHover: number | null;
  fluidNotDetached: boolean;
  handlersRef: RefObject<RollLayerHandlers>;
}) {
  const isDefault = axis.kind === 'piano-12edo';
  const rows = useMemo(
    () => Array.from({ length: axis.rowCount }, (_, index) => axis.rowAt(index)),
    [axis]
  );
  return (
    <div
      className={classes.keyboard}
      data-picking={pickPitchActive ? '' : undefined}
      data-row-kind={isDefault ? undefined : axis.kind}
      data-fluid={fluidNotDetached ? '' : undefined}
      onPointerDown={
        fluidNotDetached
          ? (event) => {
              if (event.button === 1) {
                handlersRef.current.beginPan(event);
              } else if (event.button === 0 && !pickPitchActive) {
                handlersRef.current.beginGutterZoom(event);
              }
            }
          : undefined
      }
      onPointerMove={
        fluidNotDetached ? (event) => handlersRef.current.moveNavDrag(event) : undefined
      }
      onPointerUp={fluidNotDetached ? () => handlersRef.current.endNavDrag() : undefined}
      onPointerCancel={fluidNotDetached ? () => handlersRef.current.cancelNavDrag() : undefined}
      onLostPointerCapture={
        fluidNotDetached ? () => handlersRef.current.cancelNavDrag() : undefined
      }
      aria-hidden="true"
    >
      {rows.map((row) => (
        <div
          key={row.id}
          className={classes.key}
          data-midi={row.midi}
          data-row-id={isDefault ? undefined : row.id}
          data-black={isDefault && row.tone === 'black' ? true : undefined}
          data-tone={isDefault ? undefined : row.tone}
          data-c={isDefault && row.emphasized ? true : undefined}
          data-f={isDefault && row.midi !== undefined && row.midi % 12 === 5 ? true : undefined}
          data-emphasized={!isDefault && row.emphasized ? true : undefined}
          data-pick-hover={(pickPitchActive && pickHover === row.index) || undefined}
          onPointerDown={
            pickPitchActive
              ? (event) => {
                  if (event.button === 0) {
                    event.preventDefault();
                    event.stopPropagation();
                    handlersRef.current.pickRow(row.index, event.timeStamp);
                  }
                }
              : undefined
          }
          onPointerEnter={
            pickPitchActive ? () => handlersRef.current.setPickHover(row.index) : undefined
          }
          onPointerLeave={
            pickPitchActive ? () => handlersRef.current.setPickHover(null) : undefined
          }
          style={{
            height: pixelsPerSemitone,
            top: row.index * pixelsPerSemitone,
          }}
        >
          {isDefault ? (
            row.label
          ) : (
            <>
              {row.marker && row.marker !== 'none' && (
                <span className={classes.rowMarker} data-marker={row.marker} />
              )}
              <span className={classes.rowLabel}>{renderPitchLabel(row.label)}</span>
              {row.sublabel && (
                <span className={classes.rowSublabel}>{renderPitchLabel(row.sublabel)}</span>
              )}
            </>
          )}
        </div>
      ))}
    </div>
  );
});

const PitchGridLayer = memo(function PitchGridLayer({
  axis,
  customRows,
  pixelsPerSemitone,
}: {
  axis: RollRows;
  customRows: boolean;
  pixelsPerSemitone: number;
}) {
  const bandRows = useMemo(
    () =>
      Array.from({ length: axis.rowCount }, (_, index) => axis.rowAt(index)).filter((row) =>
        customRows ? row.tone === 'root' || row.tone === 'field' : row.tone === 'black'
      ),
    [axis, customRows]
  );
  const lineIndices = useMemo(
    () => Array.from({ length: axis.rowCount + 1 }, (_, index) => index),
    [axis]
  );
  return (
    <>
      {bandRows.map((row) => (
        <span
          key={`row-band:${row.id}`}
          className={classes.rowBand}
          data-tone={row.tone}
          style={{
            top: row.index * pixelsPerSemitone,
            height: pixelsPerSemitone,
          }}
        />
      ))}
      {lineIndices.map((index) => (
        <span
          key={`pitch-line:${index}`}
          className={classes.pitchLine}
          data-c={index > 0 && axis.rowAt(index - 1).emphasized ? true : undefined}
          style={{ top: index * pixelsPerSemitone }}
        />
      ))}
    </>
  );
});

const TimeGridLayer = memo(function TimeGridLayer({
  grid,
  pixelsPerQuarter,
  origin,
}: {
  grid: PianoRollGridLine[];
  pixelsPerQuarter: number;
  origin: number;
}) {
  return (
    <>
      {grid.map((line) => (
        <span
          key={`grid:${line.at}:${line.kind}`}
          className={classes.timeLine}
          data-kind={line.kind}
          data-subdivision={line.subdivision || undefined}
          style={{ left: line.at * pixelsPerQuarter - origin }}
        />
      ))}
    </>
  );
});

interface NoteLayerHandlers {
  noteZone(note: PianoRollNote, x: number): 'left' | 'body' | 'right';
  rollPointAt(event: { clientX: number; clientY: number }): { x: number; y: number };
  beginNoteGesture(note: PianoRollNote, event: ReactPointerEvent<HTMLElement>): void;
  justPicked(timeStamp: number): boolean;
}

const NotesLayer = memo(function NotesLayer({
  notes,
  pixelsPerQuarter,
  pixelsPerSemitone,
  axis,
  layout,
  shown,
  erasing,
  fillByVelocity,
  isPlaying,
  playhead,
  infoBar,
  withToolCursors,
  selectable,
  pickPitchActive,
  swallowNotePress,
  handlersRef,
}: {
  notes: PianoRollNote[];
  pixelsPerQuarter: number;
  pixelsPerSemitone: number;
  axis: RollRows;
  layout: TimelineLayout;
  shown: ReadonlySet<string>;
  erasing: ReadonlySet<string> | undefined;
  fillByVelocity: boolean;
  isPlaying: boolean;
  playhead: number | undefined;
  infoBar: boolean;
  withToolCursors: boolean;
  selectable: boolean;
  pickPitchActive: boolean;
  swallowNotePress: boolean;
  handlersRef: RefObject<NoteLayerHandlers>;
}) {
  const viewSize = useMemo(
    () => ({ pixelsPerQuarter, pixelsPerSemitone }),
    [pixelsPerQuarter, pixelsPerSemitone]
  );
  return (
    <>
      {notes.map((note) => {
        const rect = noteRect(note, viewSize, axis);
        const noteSpan = layerSpan(layout, rect.left, rect.width);
        if (!noteSpan) {
          return null;
        }
        const noteWidth = noteSpan.width;
        const fillColor = fillByVelocity
          ? velocityFillColor(note.color ?? 'var(--mantine-primary-color-filled)', note.velocity)
          : undefined;
        const active =
          isPlaying &&
          playhead !== undefined &&
          playhead >= note.start &&
          playhead < note.start + note.duration;
        const id = selectionId(note);
        return (
          <span
            key={note.id}
            className={classes.note}
            data-note-id={note.id}
            data-active={active || undefined}
            data-colored={note.color ? true : undefined}
            data-velocity-fill={fillColor ? true : undefined}
            data-selected={shown.has(id) || undefined}
            data-erasing={erasing?.has(id) || undefined}
            data-info={`${note.label} · ${note.start.toFixed(3)} qn · ${note.duration.toFixed(3)} qn`}
            title={
              infoBar
                ? undefined
                : `${note.label} · ${note.start.toFixed(3)} qn · ${note.duration.toFixed(3)} qn`
            }
            onPointerMove={
              withToolCursors && selectable
                ? (event) => {
                    // The edge zone under the pointer, for the cursor (the press uses the same rule).
                    event.currentTarget.dataset.zone = handlersRef.current.noteZone(
                      note,
                      handlersRef.current.rollPointAt(event).x
                    );
                  }
                : undefined
            }
            onPointerDown={
              selectable
                ? (event) => {
                    if (event.button !== 0) {
                      return;
                    }
                    // A pick is waiting: the press bubbles to the roll, which takes it as a pick.
                    if (pickPitchActive || handlersRef.current.justPicked(event.timeStamp)) {
                      return;
                    }
                    // These tools sweep across notes, so the roll takes the press.
                    if (swallowNotePress) {
                      return;
                    }
                    // Selecting a note must not start a marquee on the roll behind it.
                    event.stopPropagation();
                    handlersRef.current.beginNoteGesture(note, event);
                  }
                : undefined
            }
            style={{
              height: rect.height,
              left: noteSpan.left,
              // With the velocity fill the note stays opaque; velocity is saturation only.
              opacity: fillByVelocity ? undefined : 0.62 + velocityLevel(note.velocity) * 0.38,
              top: rect.top,
              width: noteWidth,
              ...(note.color ? ({ '--note-color': note.color } as CSSProperties) : {}),
              ...(fillColor ? ({ '--note-fill': fillColor } as CSSProperties) : {}),
            }}
          >
            {noteWidth > 34 ? renderPitchLabel(note.label) : ''}
          </span>
        );
      })}
    </>
  );
});

const RulerLayer = memo(function RulerLayer({
  grid,
  pixelsPerQuarter,
  origin,
  loopSpan,
  endSpan,
  playheadSpan,
  fluid,
  canSeek,
  canDragLoop,
  pickPitchActive,
  handlersRef,
}: {
  grid: PianoRollGridLine[];
  pixelsPerQuarter: number;
  origin: number;
  loopSpan: { left: number; width: number } | null;
  endSpan: { left: number; width: number } | null;
  playheadSpan: { left: number; width: number } | null;
  fluid: boolean;
  canSeek: boolean;
  canDragLoop: boolean;
  pickPitchActive: boolean;
  handlersRef: RefObject<RollLayerHandlers>;
}) {
  const interactiveRuler = fluid || canSeek;
  return (
    <div
      className={classes.ruler}
      data-testid="roll-ruler"
      data-band-press
      data-fluid={fluid || undefined}
      onPointerDown={
        interactiveRuler
          ? (event) => {
              if (event.button === 1 && fluid) {
                handlersRef.current.beginPan(event);
              } else if (event.button === 0 && !pickPitchActive) {
                if (fluid) {
                  handlersRef.current.beginRulerZoom(event);
                } else if (canSeek) {
                  handlersRef.current.beginRulerSeek(event);
                }
              }
            }
          : undefined
      }
      onPointerMove={
        interactiveRuler || canDragLoop
          ? (event) => handlersRef.current.moveNavDrag(event)
          : undefined
      }
      onPointerUp={
        interactiveRuler || canDragLoop
          ? (event) => handlersRef.current.endNavDrag(event)
          : undefined
      }
      onPointerCancel={
        interactiveRuler || canDragLoop ? () => handlersRef.current.cancelNavDrag() : undefined
      }
      onLostPointerCapture={
        interactiveRuler || canDragLoop ? () => handlersRef.current.cancelNavDrag() : undefined
      }
      aria-hidden="true"
    >
      {grid
        .filter((line) => !line.subdivision)
        .map((line) => (
          <i
            key={`ruler-tick:${line.at}:${line.kind}`}
            className={classes.rulerTick}
            data-tick-kind={line.kind}
            aria-hidden="true"
            style={{ left: line.at * pixelsPerQuarter - origin }}
          />
        ))}
      {grid
        .filter((line) => line.label !== undefined)
        .map((line) => (
          <span
            key={`ruler:${line.at}:${line.kind}`}
            data-tick-kind={line.kind}
            style={{ left: line.at * pixelsPerQuarter - origin }}
          >
            {line.label}
          </span>
        ))}
      {loopSpan && (
        <span
          className={classes.loopRuler}
          data-testid="roll-loop-band"
          data-interactive={canDragLoop || undefined}
          style={{ left: loopSpan.left, width: loopSpan.width }}
          onPointerDown={
            canDragLoop
              ? (event) => {
                  if (event.button === 0) {
                    handlersRef.current.beginLoopDrag(event, loopSpan.width);
                  }
                }
              : undefined
          }
          onPointerMove={
            canDragLoop ? (event) => handlersRef.current.moveNavDrag(event) : undefined
          }
          onPointerUp={canDragLoop ? (event) => handlersRef.current.endNavDrag(event) : undefined}
          onPointerCancel={canDragLoop ? () => handlersRef.current.cancelNavDrag() : undefined}
          onLostPointerCapture={canDragLoop ? () => handlersRef.current.cancelNavDrag() : undefined}
        />
      )}
      {endSpan && (
        <span
          className={classes.endBracket}
          data-testid="roll-end-bracket"
          style={{ left: endSpan.left }}
        />
      )}
      {playheadSpan && (
        <i className={classes.playheadCap} aria-hidden="true" style={{ left: playheadSpan.left }} />
      )}
    </div>
  );
});

export function PianoRoll({
  notes,
  duration,
  gridLines,
  view,
  onViewChange,
  playhead,
  isPlaying = false,
  height = 440,
  ariaLabel = 'Piano roll',
  showToolbar = true,
  selectedIds,
  onSelectionChange,
  tools,
  activeTool,
  onToolChange,
  actions,
  onAddNote,
  onMoveNotes,
  onResizeNotes,
  onResizeNotesStart,
  onDeleteNotes,
  onVelocityChange,
  onMarqueeRange,
  onMoveTimeRange,
  selectedRange,
  selectedItemsRange,
  ghostDrag = false,
  endMarker,
  loopBand,
  onSeek,
  onLoopChange,
  fill = false,
  wheelZoom = false,
  timeZoomRange,
  pitchZoomRange,
  fluidNavigation,
  gridUnit,
  gridGuide,
  snapQuarters,
  entryLength,
  onEntryLengthChange,
  entryVelocity,
  onEntryVelocityChange,
  onPaintNotes,
  onSplitNote,
  velocityFill: fillByVelocity = false,
  detachedScroll = false,
  lane,
  barGutter,
  pitchColor,
  keyActions,
  reveal,
  pickPitch,
  toolCursors: withToolCursors = false,
  ghostNotes: ghostOverlay,
  onAnchorClick,
  onAnchorHover,
  rows,
}: PianoRollProps) {
  const axis = rows ?? DEFAULT_12EDO_ROWS;
  const customRows = rows !== undefined;
  const gutterWidth = axis.gutterWidth ?? KEYBOARD_WIDTH;
  const infoBar = useInfoBarActive();
  const minTimeZoom = timeZoomRange?.min ?? DEFAULT_MIN_TIME_ZOOM;
  const maxTimeZoom = timeZoomRange?.max ?? DEFAULT_MAX_TIME_ZOOM;
  const minPitchZoom = pitchZoomRange?.min ?? MIN_PITCH_ZOOM;
  const maxPitchZoom = pitchZoomRange?.max ?? MAX_PITCH_ZOOM;
  const fluid = Boolean(fluidNavigation);
  const invertZoomDrag =
    typeof fluidNavigation === 'object' && fluidNavigation.invertZoomDrag === true;
  const selectable = onSelectionChange !== undefined;
  const selected = useMemo(() => new Set(selectedIds ?? []), [selectedIds]);
  const actionContext = useMemo(() => ({ selectedIds: selectedIds ?? [] }), [selectedIds]);
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null);

  function openMenu(event: ReactMouseEvent<HTMLDivElement>) {
    if (pickPitch) {
      // A pick is waiting: the right button is not a pick and must not select or open a menu.
      event.preventDefault();
      return;
    }
    if (!selectable || !actions?.length) {
      return;
    }
    event.preventDefault();
    const at = rollPoint(event);
    const point = { left: at.x, top: at.y, width: 1, height: 1 };
    const [hit] = notesInRect(notes, view, point, axis);
    // Right-clicking a note outside the selection selects it first, as editors usually do.
    if (hit !== undefined && !selected.has(hit)) {
      onSelectionChange?.([hit]);
    }
    setMenuAt({ x: event.clientX, y: event.clientY });
  }
  const [marquee, setMarquee] = useState<PixelRect | null>(null);
  // While a marquee is dragged: the selection it would make. Drawn as selected, committed on release.
  const [marqueeIds, setMarqueeIds] = useState<string[] | null>(null);
  const shown = useMemo(
    () => (marqueeIds ? new Set(marqueeIds) : selected),
    [marqueeIds, selected]
  );
  const drag = useRef<{ x: number; y: number; additive: boolean; moved: boolean } | null>(null);

  /** Pointer positions are in timeline pixels: the layer's own offset plus the window origin. */
  function rollPoint(event: ReactPointerEvent<HTMLElement> | ReactMouseEvent<HTMLElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - box.left + layout.origin, y: event.clientY - box.top };
  }

  const rollRef = useRef<HTMLDivElement>(null);
  // The last cell reported through onAnchorHover (to report changes only), and the latest callback.
  const anchorHoverCell = useRef<string | null>(null);
  const onAnchorHoverRef = useRef(onAnchorHover);
  onAnchorHoverRef.current = onAnchorHover;
  useEffect(() => {
    // The tool changed (or the roll went away): clear whatever hover was reported.
    return () => {
      if (anchorHoverCell.current !== null) {
        anchorHoverCell.current = null;
        onAnchorHoverRef.current?.(null);
      }
    };
  }, [activeTool]);
  // The pitch row under the pointer while a pick is waiting (roll or keys), for the highlight.
  const [pickHover, setPickHover] = useState<number | null>(null);
  const gesture = useRef<Gesture | null>(null);
  const [preview, setPreview] = useState<GesturePreview | null>(null);
  const navDrag = useRef<NavDrag | null>(null);
  const [navMode, setNavMode] = useState<NavDrag['kind'] | null>(null);
  // Cursor state (opt-in): hover, and the modifier keys read live (on their keydown and keyup, not
  // only at the next pointer move). The same keys also refresh a time-band drag, whose copy and merge
  // modes are read live, and fluid Shift snap bypass during active gestures.
  const [hovering, setHovering] = useState(false);
  const lastPoint = useRef<{ x: number; y: number } | null>(null);
  const [heldKeys, syncKeys] = useModifierKeys(
    (withToolCursors && hovering) || preview?.kind === 'timeMove' || (fluid && preview !== null),
    (event) => {
      const current = gesture.current;
      if (!current || !lastPoint.current) {
        return;
      }
      if (current.kind === 'timeMove') {
        current.copy = event.ctrlKey || event.metaKey;
        current.merge = event.altKey;
        if (fluid) {
          current.bypassSnap = event.shiftKey;
        }
        setPreview(previewFor(current, lastPoint.current));
        return;
      }
      if (
        fluid &&
        (current.kind === 'move' ||
          current.kind === 'resize' ||
          current.kind === 'resizeStart' ||
          current.kind === 'draw')
      ) {
        current.bypassSnap = event.shiftKey;
        setPreview(previewFor(current, lastPoint.current));
      }
    }
  );
  const editable = Boolean(onMoveNotes || onResizeNotes || onResizeNotesStart || onVelocityChange);
  const snapUnit = gridUnit ?? adaptiveSubdivision(view.pixelsPerQuarter);
  const entryDefault = entryLength ?? snapUnit;
  const entryVelocityDefault = clamp(entryVelocity ?? DEFAULT_ENTRY_VELOCITY, 0, 1);
  // The last empty-space press with the pointer tool, to recognise the second press of a double-click.
  const lastEmptyPress = useRef<{ time: number; x: number; y: number } | null>(null);
  // A press-and-hold double-click already entered its note, so the dblclick that follows must not
  // act on it (it would delete the note it just made).
  const doubleDrewAt = useRef<number | null>(null);
  // When the last pick press happened: the second press of a double-click on the pick must be
  // swallowed too (the pick is already over, so it would otherwise clear the selection).
  const lastPickAt = useRef<number | null>(null);
  const justPicked = (timeStamp: number) =>
    lastPickAt.current !== null &&
    timeStamp >= lastPickAt.current &&
    timeStamp - lastPickAt.current <= DOUBLE_PRESS_MS;

  function snapped(quarters: number, mode: 'nearest' | 'floor' = 'nearest') {
    if (snapQuarters) {
      return snapQuarters(quarters, mode);
    }
    return mode === 'floor'
      ? Math.floor(quarters / snapUnit + 1e-9) * snapUnit
      : Math.round(quarters / snapUnit) * snapUnit;
  }

  function snapTime(quarters: number, bypass?: boolean) {
    return bypass ? quarters : snapped(quarters, 'nearest');
  }

  function rollPointAt(event: { clientX: number; clientY: number }) {
    const box = rollRef.current?.getBoundingClientRect();
    return {
      x: event.clientX - (box?.left ?? 0) + layout.origin,
      y: event.clientY - (box?.top ?? 0),
    };
  }

  /** The grid step under an x position, and the row under a y position. */
  function cellAt(point: { x: number; y: number }) {
    const rowIndex = clamp(
      Math.floor(point.y / view.pixelsPerSemitone),
      0,
      Math.max(0, axis.rowCount - 1)
    );
    const row = axis.rowAt(rowIndex);
    return {
      index: Math.max(0, Math.floor(point.x / view.pixelsPerQuarter / snapUnit + 1e-9)),
      rowIndex,
      row,
      midi: row.midi ?? rowIndex,
    };
  }

  function paintedNotes(current: Extract<Gesture, { kind: 'paint' }>): PianoRollNewNote[] {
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

  /** Paints every step between the last one and the pointer, at the row under the pointer. */
  function advancePaint(
    current: Extract<Gesture, { kind: 'paint' }>,
    point: { x: number; y: number }
  ) {
    const { index, rowIndex } = cellAt(point);
    const direction = index >= current.last ? 1 : -1;
    for (let step = current.last; step !== index; step += direction) {
      if (!current.cells.has(step + direction)) {
        current.cells.set(step + direction, rowIndex);
      }
    }
    current.cells.set(index, rowIndex);
    current.last = index;
  }

  /** Marks every note the pointer crossed since the last move, sampled so a fast sweep skips none. */
  function advanceErase(
    current: Extract<Gesture, { kind: 'erase' }>,
    point: { x: number; y: number }
  ) {
    const steps = Math.max(1, Math.ceil(Math.hypot(point.x - current.x, point.y - current.y) / 4));
    for (let step = 1; step <= steps; step += 1) {
      const x = current.x + ((point.x - current.x) * step) / steps;
      const y = current.y + ((point.y - current.y) * step) / steps;
      notesInRect(notes, view, { left: x, top: y, width: 1, height: 1 }, axis).forEach((id) =>
        current.ids.add(id)
      );
    }
    current.x = point.x;
    current.y = point.y;
  }

  /** The time span a time-selection drag covers, snapped outward to the grid. */
  function timeRangeOf(fromX: number, toX: number): PianoRollRange {
    const start = Math.max(
      0,
      Math.floor(Math.min(fromX, toX) / view.pixelsPerQuarter / snapUnit + 1e-9) * snapUnit
    );
    const end =
      Math.ceil(Math.max(fromX, toX) / view.pixelsPerQuarter / snapUnit - 1e-9) * snapUnit;
    return { start, end: end > start ? end : start + snapUnit };
  }

  function previewFor(current: Gesture, point: { x: number; y: number }): GesturePreview {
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
      const rawDuration = dx / view.pixelsPerQuarter;
      const duration = sized
        ? snapQuarters && !current.bypassSnap
          ? Math.max(
              MIN_NOTE_QUARTERS,
              snapQuarters(Math.max(0, current.start + rawDuration), 'nearest') - current.start
            )
          : Math.max(
              current.bypassSnap ? MIN_NOTE_QUARTERS : snapUnit,
              snapTime(rawDuration, current.bypassSnap)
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
      return { ...blank, painted: paintedNotes(current) };
    }
    if (current.kind === 'erase') {
      return { ...blank, erasing: new Set(current.ids) };
    }
    if (current.kind === 'time') {
      return { ...blank, timeRange: timeRangeOf(current.x, point.x) };
    }
    if (current.kind === 'timeMove') {
      // Time only, on the grid (unless Shift bypasses snap), and the span never starts before 0.
      const dStart = Math.max(
        snapTime((point.x - current.x) / view.pixelsPerQuarter, current.bypassSnap),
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
    const rawDxQuarters = (point.x - current.x) / view.pixelsPerQuarter;
    const bypass = 'bypassSnap' in current ? Boolean(current.bypassSnap) : false;
    let dx = snapTime(rawDxQuarters, bypass);
    const dy = point.y - current.y;
    const ids = new Set(current.ids);
    if (
      snapQuarters &&
      !bypass &&
      (current.kind === 'move' || current.kind === 'resize' || current.kind === 'resizeStart')
    ) {
      const anchor =
        (current.anchorId
          ? notes.find((note) => selectionId(note) === current.anchorId)
          : undefined) ?? notes.find((note) => ids.has(selectionId(note)));
      if (anchor) {
        if (current.kind === 'move' || current.kind === 'resizeStart') {
          const targetStart = Math.max(0, anchor.start + rawDxQuarters);
          dx = snapQuarters(targetStart, 'nearest') - anchor.start;
        } else {
          const anchorEnd = anchor.start + anchor.duration;
          const targetEnd = Math.max(0, anchorEnd + rawDxQuarters);
          dx = snapQuarters(targetEnd, 'nearest') - anchorEnd;
        }
      }
    }
    let dStart = current.kind === 'move' || current.kind === 'resizeStart' ? dx : 0;
    let dRows = current.kind === 'move' ? -Math.round(dy / view.pixelsPerSemitone) || 0 : 0;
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

  function moveGesture(event: ReactPointerEvent<HTMLDivElement>) {
    const current = gesture.current;
    if (!current) {
      return;
    }
    const point = rollPointAt(event);
    lastPoint.current = point;
    if (
      fluid &&
      (current.kind === 'move' ||
        current.kind === 'resize' ||
        current.kind === 'resizeStart' ||
        current.kind === 'timeMove' ||
        current.kind === 'draw')
    ) {
      current.bypassSnap = event.shiftKey;
    }
    if (current.kind === 'paint') {
      advancePaint(current, point);
    } else if (current.kind === 'erase') {
      advanceErase(current, point);
    } else if (current.kind === 'time' || current.kind === 'timeMove') {
      if (current.kind === 'timeMove') {
        current.copy = event.ctrlKey || event.metaKey;
        current.merge = event.altKey;
      }
      if (!current.moved && Math.abs(point.x - current.x) < DRAG_PIXELS) {
        return;
      }
      current.moved = true;
    } else if (current.kind !== 'draw') {
      if (!current.moved && Math.hypot(point.x - current.x, point.y - current.y) < DRAG_PIXELS) {
        return;
      }
      current.moved = true;
    }
    setPreview(previewFor(current, point));
  }

  function endGesture(event: ReactPointerEvent<HTMLDivElement>) {
    const current = gesture.current;
    gesture.current = null;
    setPreview(null);
    if (!current) {
      return;
    }
    if (
      fluid &&
      (current.kind === 'move' ||
        current.kind === 'resize' ||
        current.kind === 'resizeStart' ||
        current.kind === 'timeMove' ||
        current.kind === 'draw')
    ) {
      current.bypassSnap = event.shiftKey;
    }
    const point = rollPointAt(event);
    if (current.kind === 'draw') {
      // The browser's dblclick fires on release: the swallow window runs from here, not the press.
      if (doubleDrewAt.current !== null) {
        doubleDrewAt.current = event.timeStamp;
      }
      const result = previewFor(current, point);
      if (result.lengthSet) {
        onEntryLengthChange?.(result.drawn!.duration);
      }
      if (result.velocitySet) {
        onEntryVelocityChange?.(result.drawn!.velocity!);
      }
      onAddNote?.(result.drawn!);
      return;
    }
    if (current.kind === 'paint') {
      advancePaint(current, point);
      onPaintNotes?.(paintedNotes(current));
      return;
    }
    if (current.kind === 'erase') {
      advanceErase(current, point);
      if (current.ids.size) {
        onDeleteNotes?.([...current.ids]);
      }
      return;
    }
    if (current.kind === 'timeMove') {
      if (!current.moved) {
        // A press in the band without a drag is a click: it clears, like a click on empty space.
        onSelectionChange?.([]);
        return;
      }
      current.copy = event.ctrlKey || event.metaKey;
      current.merge = event.altKey;
      const result = previewFor(current, point);
      if (result.dStart !== 0) {
        if (current.copy || current.merge) {
          onMoveTimeRange?.(current.range, result.dStart, {
            copy: current.copy,
            merge: current.merge,
          });
        } else {
          onMoveTimeRange?.(current.range, result.dStart);
        }
      }
      return;
    }
    if (current.kind === 'time') {
      if (!current.moved) {
        // A click without a drag clears, like a click on empty space with the pointer.
        if (!current.additive) {
          onSelectionChange?.([]);
        }
        return;
      }
      const range = timeRangeOf(current.x, point.x);
      const inside = notes
        // Every note that overlaps the span, one that only touches an edge included.
        .filter(
          (note) =>
            note.start + note.duration >= range.start - 1e-9 && note.start <= range.end + 1e-9
        )
        .map(selectionId);
      onSelectionChange?.(
        marqueeSelection(
          selectedIds ?? [],
          inside.filter((id, index) => inside.indexOf(id) === index),
          current.additive
        )
      );
      if (current.additive) {
        onMarqueeRange?.(range, true, true);
      } else {
        onMarqueeRange?.(range, true);
      }
      return;
    }
    if (!current.moved) {
      if (current.collapseTo !== undefined) {
        onSelectionChange?.([current.collapseTo]);
      }
      if (current.toggleOnRelease !== undefined) {
        onSelectionChange?.(clickSelection(selectedIds ?? [], current.toggleOnRelease, true));
      }
      return;
    }
    const result = previewFor(current, point);
    if (
      current.kind === 'move' &&
      (result.dStart !== 0 || result.dPitch !== 0 || (customRows && result.dRows !== 0))
    ) {
      const delta = customRows
        ? { start: result.dStart, pitchMidicents: result.dPitch, deltaRows: result.dRows }
        : { start: result.dStart, pitchMidicents: result.dPitch };
      if (current.copy) {
        onMoveNotes?.(current.ids, delta, { copy: true });
      } else {
        onMoveNotes?.(current.ids, delta);
      }
    } else if (current.kind === 'resize' && result.dDuration !== 0) {
      onResizeNotes?.(current.ids, result.dDuration);
    } else if (current.kind === 'resizeStart' && result.dStart !== 0) {
      onResizeNotesStart?.(current.ids, result.dStart);
    } else if (current.kind === 'velocity' && Math.abs(result.dVelocity) >= 0.01) {
      onVelocityChange?.(current.ids, result.dVelocity);
    }
  }

  function cancelGesture() {
    // A cancelled double-press draw must not let a later dblclick add a note either.
    if (gesture.current?.kind === 'draw' && doubleDrewAt.current !== null) {
      doubleDrewAt.current = performance.now();
    }
    gesture.current = null;
    setPreview(null);
  }

  function cancelNavDrag() {
    navDrag.current = null;
    setNavMode(null);
  }

  // A gesture left running (the window loses focus mid-sweep) must not commit later.
  const gestureActive = preview !== null;
  useEffect(() => {
    if (!gestureActive) {
      return undefined;
    }
    const cancel = () => cancelGesture();
    window.addEventListener('blur', cancel);
    return () => window.removeEventListener('blur', cancel);
  }, [gestureActive]);

  useEffect(() => {
    if (!navMode) {
      return undefined;
    }
    const onBlur = () => cancelNavDrag();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        cancelNavDrag();
      }
    };
    window.addEventListener('blur', onBlur);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('keydown', onKey);
    };
  }, [navMode]);

  /** A ghost drag leaves the real notes alone and draws ghosts instead. */
  const ghosting =
    preview !== null &&
    (preview.kind === 'timeMove' ||
      (ghostDrag &&
        (preview.kind === 'move' || preview.kind === 'resize' || preview.kind === 'resizeStart')) ||
      (preview.kind === 'move' && preview.copy === true));

  /** What the roll draws: the notes, moved, resized or re-voiced by the gesture in progress. */
  const shownNotes = useMemo(() => {
    if (!preview || ghosting) {
      return notes;
    }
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
  }, [notes, preview, ghosting, pitchColor, customRows, axis]);

  /** Where the dragged notes would land, drawn as ghosts; a move's label is the pitch under it. */
  const ghostNotes = useMemo(() => {
    if (!preview || !ghosting) {
      return [];
    }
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
  }, [notes, preview, ghosting, pitchColor, customRows, axis]);

  function startGesture(event: ReactPointerEvent<HTMLDivElement>, current: Gesture) {
    const point = rollPoint(event);
    lastPoint.current = point;
    gesture.current = current;
    setPreview(previewFor(current, point));
    event.currentTarget.setPointerCapture?.(event.pointerId);
    event.currentTarget.focus();
  }

  function beginDraw(event: ReactPointerEvent<HTMLDivElement>) {
    const point = rollPoint(event);
    const { index, row } = cellAt(point);
    const bypassSnap = fluid && event.shiftKey;
    startGesture(event, {
      kind: 'draw',
      start: bypassSnap
        ? Math.max(0, point.x / view.pixelsPerQuarter)
        : snapQuarters
          ? Math.max(0, snapQuarters(point.x / view.pixelsPerQuarter, 'floor'))
          : index * snapUnit,
      pitchMidicents: row.pitchMidicents,
      x: point.x,
      y: point.y,
      length: entryDefault,
      velocity: entryVelocityDefault,
      bypassSnap,
    });
  }

  function beginPaint(event: ReactPointerEvent<HTMLDivElement>) {
    const { index, rowIndex } = cellAt(rollPoint(event));
    startGesture(event, {
      kind: 'paint',
      cells: new Map([[index, rowIndex]]),
      last: index,
      velocity: entryVelocityDefault,
    });
  }

  function beginErase(event: ReactPointerEvent<HTMLDivElement>) {
    const point = rollPoint(event);
    const current: Gesture = { kind: 'erase', ids: new Set(), x: point.x, y: point.y };
    advanceErase(current, point);
    startGesture(event, current);
  }

  /** Whether a timeline x position (pixels) is inside the selected time band. */
  function insideBand(x: number) {
    return (
      selectedRange !== null &&
      selectedRange !== undefined &&
      selectedRange.end > selectedRange.start &&
      x >= selectedRange.start * view.pixelsPerQuarter &&
      x <= selectedRange.end * view.pixelsPerQuarter
    );
  }

  /** Starts moving the time selection when the press is inside its band; reports whether it did. */
  function beginTimeMove(event: ReactPointerEvent<HTMLDivElement>) {
    const point = rollPoint(event);
    if (!onMoveTimeRange || !selectedRange || !insideBand(point.x)) {
      return false;
    }
    startGesture(event, {
      kind: 'timeMove',
      range: { ...selectedRange },
      x: point.x,
      moved: false,
      copy: event.ctrlKey || event.metaKey,
      merge: event.altKey,
      bypassSnap: fluid && event.shiftKey,
    });
    return true;
  }

  function beginTime(event: ReactPointerEvent<HTMLDivElement>) {
    if (beginTimeMove(event)) {
      return;
    }
    startGesture(event, {
      kind: 'time',
      x: rollPoint(event).x,
      moved: false,
      additive: event.shiftKey || event.ctrlKey || event.metaKey,
    });
  }

  /**
   * Which part of a note a pointer x (timeline pixels) is over: an edge zone (when that edge's resize
   * is wired) of min(6 px, a third of the width) at each side, otherwise the body. One rule for the
   * press and the hover cursor.
   */
  function noteZone(note: PianoRollNote, x: number): 'left' | 'right' | 'body' {
    const rect = noteRect(note, view);
    const edge = Math.min(RESIZE_HANDLE_PIXELS, rect.width / 3);
    if (onResizeNotesStart && x <= rect.left + edge) {
      return 'left';
    }
    if (onResizeNotes && x >= rect.left + rect.width - edge) {
      return 'right';
    }
    return 'body';
  }

  function beginNoteGesture(note: PianoRollNote, event: ReactPointerEvent<HTMLElement>) {
    doubleDrewAt.current = null;
    lastEmptyPress.current = null;
    const id = selectionId(note);
    const velocityDrag = event.altKey && Boolean(onVelocityChange);
    const toggle = !velocityDrag && (event.shiftKey || event.ctrlKey || event.metaKey);
    // The knife splits at the grid line nearest the pointer and leaves the selection as it was.
    if (activeTool === 'knife' && onSplitNote) {
      const at = snapped(rollPointAt(event).x / view.pixelsPerQuarter);
      if (at > note.start + 1e-6 && at < note.start + note.duration - 1e-6) {
        onSplitNote(id, at);
      }
      return;
    }
    const alreadySelected = selected.has(id);
    // A Ctrl/Cmd press (not Shift) with editing on is a toggle that may become a COPY drag: a press on
    // an unselected note adds it at once and a drag copies the whole selection; a press on a selected
    // note keeps the selection while it is held and toggles that note off on release only if nothing
    // was dragged.
    const copyPress = editable && toggle && !event.shiftKey && Boolean(onMoveNotes);
    // With editing on, pressing a selected note keeps the whole selection so it can be dragged
    // together; it collapses to this note on release if nothing was dragged.
    const keepSelection = editable && alreadySelected && !toggle;
    if (!keepSelection && !(copyPress && alreadySelected)) {
      onSelectionChange?.(clickSelection(selectedIds ?? [], id, toggle));
    }
    event.currentTarget.parentElement?.focus();
    if (!editable || (toggle && !copyPress)) {
      return;
    }
    const point = rollPointAt(event);
    const zone = noteZone(note, point.x);
    const kind = velocityDrag
      ? 'velocity'
      : copyPress
        ? 'move'
        : zone === 'right'
          ? 'resize'
          : zone === 'left'
            ? 'resizeStart'
            : onMoveNotes
              ? 'move'
              : null;
    if (!kind) {
      return;
    }
    lastPoint.current = point;
    gesture.current = {
      kind,
      ids: alreadySelected
        ? [...(selectedIds ?? [])]
        : copyPress
          ? [...(selectedIds ?? []), id]
          : [id],
      anchorId: id,
      x: point.x,
      y: point.y,
      moved: false,
      collapseTo: keepSelection && kind !== 'velocity' ? id : undefined,
      base: kind === 'velocity' ? velocityLevel(note.velocity) : undefined,
      copy: copyPress && kind === 'move' ? true : undefined,
      toggleOnRelease: copyPress && alreadySelected ? id : undefined,
      bypassSnap: fluid && event.shiftKey,
    };
    rollRef.current?.setPointerCapture?.(event.pointerId);
  }

  function beginPan(event: ReactPointerEvent<HTMLElement>) {
    event.preventDefault();
    event.stopPropagation();
    navDrag.current = { kind: 'pan', lastX: event.clientX, lastY: event.clientY };
    setNavMode('pan');
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }

  function beginRulerZoom(event: ReactPointerEvent<HTMLElement>) {
    event.preventDefault();
    event.stopPropagation();
    const element = scroller.current;
    const box = element?.getBoundingClientRect();
    const visibleWidth = Math.max(0, (element?.clientWidth || viewport.width) - inset);
    const anchorPx = clamp(event.clientX - (box?.left ?? 0) - inset, 0, visibleWidth);
    const latest = viewRef.current;
    const currentLeft = detachedScroll
      ? latest.scrollLeft
      : (element?.scrollLeft ?? latest.scrollLeft);
    navDrag.current = {
      kind: 'zoomX',
      startX: event.clientX,
      startY: event.clientY,
      startZoom: latest.pixelsPerQuarter,
      anchorPx,
      musicalAnchor: (currentLeft + anchorPx) / latest.pixelsPerQuarter,
    };
    setNavMode('zoomX');
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }

  function beginGutterZoom(event: ReactPointerEvent<HTMLElement>) {
    event.preventDefault();
    event.stopPropagation();
    const element = scroller.current;
    const box = element?.getBoundingClientRect();
    const viewHeight = element?.clientHeight || viewport.height;
    const visibleHeight = Math.max(0, viewHeight - RULER_HEIGHT);
    const anchorPx = clamp(event.clientY - (box?.top ?? 0) - RULER_HEIGHT, 0, visibleHeight);
    const latest = viewRef.current;
    const currentTop = detachedScroll ? latest.scrollTop : (element?.scrollTop ?? latest.scrollTop);
    navDrag.current = {
      kind: 'zoomY',
      startX: event.clientX,
      startY: event.clientY,
      startZoom: latest.pixelsPerSemitone,
      anchorPx,
      anchorRow: (currentTop + anchorPx) / latest.pixelsPerSemitone,
    };
    setNavMode('zoomY');
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }

  function beginRulerSeek(event: ReactPointerEvent<HTMLElement>) {
    event.preventDefault();
    event.stopPropagation();
    navDrag.current = {
      kind: 'seek',
      startX: event.clientX,
      startY: event.clientY,
    };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }

  function beginLoopDrag(event: ReactPointerEvent<HTMLElement>, widthPx: number) {
    if (!loopBand || !onLoopChange) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const box = event.currentTarget.getBoundingClientRect();
    const localX = event.clientX - box.left;
    const edgePx = Math.min(8, widthPx / 3);
    const mode: 'start' | 'end' | 'body' =
      localX <= edgePx ? 'start' : localX >= widthPx - edgePx ? 'end' : 'body';
    navDrag.current = {
      kind: 'loop',
      mode,
      startX: event.clientX,
      startLoopStart: loopBand.start,
      startLoopEnd: loopBand.end,
    };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }

  function moveNavDrag(event: ReactPointerEvent<HTMLElement>) {
    const nav = navDrag.current;
    if (!nav) {
      return false;
    }
    if (nav.kind === 'seek') {
      return true;
    }
    if (nav.kind === 'loop') {
      if (!onLoopChange) {
        return true;
      }
      const deltaQ = (event.clientX - nav.startX) / viewRef.current.pixelsPerQuarter;
      const minLen = Math.min(0.25, snapUnit || 0.25);
      if (nav.mode === 'start') {
        const nextStart = Math.max(
          0,
          Math.min(nav.startLoopEnd - minLen, snapTime(nav.startLoopStart + deltaQ, event.shiftKey))
        );
        onLoopChange({ start: nextStart, end: nav.startLoopEnd });
      } else if (nav.mode === 'end') {
        const nextEnd = Math.max(
          nav.startLoopStart + minLen,
          snapTime(nav.startLoopEnd + deltaQ, event.shiftKey)
        );
        onLoopChange({ start: nav.startLoopStart, end: nextEnd });
      } else {
        const span = nav.startLoopEnd - nav.startLoopStart;
        const nextStart = Math.max(0, snapTime(nav.startLoopStart + deltaQ, event.shiftKey));
        onLoopChange({ start: nextStart, end: nextStart + span });
      }
      return true;
    }
    if (nav.kind === 'pan') {
      const dx = event.clientX - nav.lastX;
      const dy = event.clientY - nav.lastY;
      nav.lastX = event.clientX;
      nav.lastY = event.clientY;
      scrollBy(-dx, -dy);
      return true;
    }
    if (nav.kind === 'zoomX') {
      const dy = event.clientY - nav.startY;
      const dx = event.clientX - nav.startX;
      const signed = invertZoomDrag ? -dy : dy;
      const pixelsPerQuarter = clamp(
        nav.startZoom * Math.exp(signed * ZOOM_DRAG_SENSITIVITY),
        minTimeZoom,
        maxTimeZoom
      );
      changeView({
        pixelsPerQuarter,
        scrollLeft: clampLeft(
          nav.musicalAnchor * pixelsPerQuarter - (nav.anchorPx + dx),
          pixelsPerQuarter
        ),
        framed: true,
      });
      return true;
    }
    const element = scroller.current;
    const viewHeight = element?.clientHeight || viewport.height;
    const dx = event.clientX - nav.startX;
    const dy = event.clientY - nav.startY;
    const signed = invertZoomDrag ? -dx : dx;
    const pixelsPerSemitone = clamp(
      nav.startZoom * Math.exp(signed * ZOOM_DRAG_SENSITIVITY),
      minPitchZoom,
      maxPitchZoom
    );
    const longest = viewHeight
      ? Math.max(0, axis.rowCount * pixelsPerSemitone + RULER_HEIGHT - viewHeight)
      : Infinity;
    changeView({
      pixelsPerSemitone,
      scrollTop: clamp(nav.anchorRow * pixelsPerSemitone - (nav.anchorPx + dy), 0, longest),
      framed: true,
    });
    return true;
  }

  function endNavDrag(event?: ReactPointerEvent<HTMLElement>) {
    const nav = navDrag.current;
    if (!nav) {
      return false;
    }
    if ((nav.kind === 'zoomX' || nav.kind === 'seek') && onSeek && event) {
      const moved = Math.hypot(event.clientX - nav.startX, event.clientY - nav.startY);
      if (moved < 4) {
        const box = event.currentTarget.getBoundingClientRect();
        const x = event.clientX - box.left + layout.origin;
        const raw = Math.max(0, x / viewRef.current.pixelsPerQuarter);
        onSeek(Math.max(0, snapTime(raw, event.shiftKey)));
      }
    }
    cancelNavDrag();
    return true;
  }

  /** A pick press: reports the row and swallows the press (no gesture, no selection change). */
  function pickRow(rowIndex: number, timeStamp: number) {
    lastEmptyPress.current = null;
    // The dblclick of a quick second click must not draw or delete a note.
    doubleDrewAt.current = timeStamp;
    lastPickAt.current = timeStamp;
    const row = axis.rowAt(rowIndex);
    if (customRows) {
      const upper = rowIndex > 0 ? axis.rowAt(rowIndex - 1) : undefined;
      pickPitch?.onPick(row.pitchMidicents / 100, {
        pitchMidicents: row.pitchMidicents,
        pitch: row.pitch,
        ...(upper ? { upperPitchMidicents: upper.pitchMidicents, upperPitch: upper.pitch } : {}),
      });
    } else {
      pickPitch?.onPick(row.midi ?? rowIndex);
    }
  }

  function beginMarquee(event: ReactPointerEvent<HTMLDivElement>) {
    if (fluid && event.button === 1) {
      beginPan(event);
      return;
    }
    if (!selectable || event.button !== 0) {
      return;
    }
    if (pickPitch) {
      pickRow(cellAt(rollPointAt(event)).rowIndex, event.timeStamp);
      return;
    }
    if (justPicked(event.timeStamp)) {
      // The second press of a double-click on the pick: swallowed (only the one press).
      lastPickAt.current = null;
      return;
    }
    lastPickAt.current = null;
    if (activeTool === 'chords' && onAnchorClick) {
      const { index, row } = cellAt(rollPoint(event));
      lastEmptyPress.current = null;
      doubleDrewAt.current = null;
      onAnchorClick({
        pitchMidicents: row.pitchMidicents,
        ...(customRows ? { rowId: row.id, ...(row.pitch ? { pitch: row.pitch } : {}) } : {}),
        start: index * snapUnit,
        step: snapUnit,
        ctrlKey: event.ctrlKey || event.metaKey,
      });
      event.currentTarget.focus();
      return;
    }
    if (activeTool === 'pencil' && onAddNote) {
      beginDraw(event);
      return;
    }
    if (activeTool === 'paint' && onPaintNotes) {
      beginPaint(event);
      return;
    }
    if (activeTool === 'eraser' && onDeleteNotes) {
      beginErase(event);
      return;
    }
    if (activeTool === 'time') {
      beginTime(event);
      return;
    }
    if (activeTool === 'knife' && onSplitNote) {
      return;
    }
    if (activeTool === 'pointer' && beginTimeMove(event)) {
      // Empty space inside a time band: press and drag moves its content (a note is handled by its own press).
      lastEmptyPress.current = null;
      doubleDrewAt.current = null;
      return;
    }
    const point = rollPoint(event);
    if (activeTool === 'pointer' && onAddNote) {
      // Double-click and hold: the second press enters the note where it lands, and the drag that
      // follows sets its length (sideways) and velocity (up and down), as the pencil does.
      const previous = lastEmptyPress.current;
      const now = event.timeStamp;
      if (
        previous &&
        now - previous.time <= DOUBLE_PRESS_MS &&
        Math.hypot(point.x - previous.x, point.y - previous.y) <= DOUBLE_PRESS_PIXELS
      ) {
        lastEmptyPress.current = null;
        doubleDrewAt.current = now;
        beginDraw(event);
        return;
      }
      lastEmptyPress.current = { time: now, x: point.x, y: point.y };
    }
    doubleDrewAt.current = null;
    drag.current = {
      x: point.x,
      y: point.y,
      additive: event.shiftKey || event.ctrlKey || event.metaKey,
      moved: false,
    };
    event.currentTarget.setPointerCapture?.(event.pointerId);
    event.currentTarget.focus();
  }

  /** Pointer tool: a double-click on empty space adds a note, on a note deletes it. */
  function doubleClick(event: ReactMouseEvent<HTMLDivElement>) {
    if (!selectable || activeTool !== 'pointer' || pickPitch) {
      return;
    }
    const drewAt = doubleDrewAt.current;
    doubleDrewAt.current = null;
    if (drewAt !== null && event.timeStamp - drewAt <= DOUBLE_PRESS_MS) {
      return;
    }
    const point = rollPoint(event);
    // Overlapping notes: a selected one is drawn on top (z-index), otherwise the one drawn last is.
    const hits = notesInRect(
      notes,
      view,
      { left: point.x, top: point.y, width: 1, height: 1 },
      axis
    );
    const hit = hits.filter((id) => selected.has(id)).pop() ?? hits.pop();
    if (hit !== undefined) {
      onDeleteNotes?.([hit]);
      return;
    }
    if (onAddNote) {
      const { index, row } = cellAt(point);
      onAddNote({
        start: index * snapUnit,
        duration: entryDefault,
        pitchMidicents: row.pitchMidicents,
        ...(customRows ? { rowId: row.id, ...(row.pitch ? { pitch: row.pitch } : {}) } : {}),
        velocity: entryVelocityDefault,
      });
    }
  }

  function moveMarquee(event: ReactPointerEvent<HTMLDivElement>) {
    const start = drag.current;
    if (!start) {
      return;
    }
    const point = rollPoint(event);
    if (!start.moved && Math.hypot(point.x - start.x, point.y - start.y) < 4) {
      return;
    }
    start.moved = true;
    const rect = rectFromCorners(start.x, start.y, point.x, point.y);
    setMarquee(rect);
    // Show what the marquee would select while it is dragged, not only after release.
    setMarqueeIds(
      marqueeSelection(selectedIds ?? [], notesInRect(notes, view, rect, axis), start.additive)
    );
  }

  function endMarquee(event: ReactPointerEvent<HTMLDivElement>) {
    const start = drag.current;
    drag.current = null;
    setMarquee(null);
    setMarqueeIds(null);
    if (!start || !onSelectionChange) {
      return;
    }
    if (!start.moved) {
      // A plain click on empty space clears; with a modifier it leaves the selection alone.
      if (!start.additive) {
        onSelectionChange([]);
      }
      return;
    }
    const point = rollPoint(event);
    const box = rectFromCorners(start.x, start.y, point.x, point.y);
    const hit = notesInRect(notes, view, box, axis);
    onSelectionChange(marqueeSelection(selectedIds ?? [], hit, start.additive));
    const boxRange = {
      start: Math.max(0, Math.floor(box.left / view.pixelsPerQuarter / snapUnit) * snapUnit),
      end: Math.ceil((box.left + box.width) / view.pixelsPerQuarter / snapUnit) * snapUnit,
    };
    // A shift/ctrl marquee that caught nothing while notes are selected adds nothing: it is not a
    // time selection (that would turn the whole note selection into a band).
    const timeOnly = hit.length === 0 && !(start.additive && (selectedIds?.length ?? 0) > 0);
    if (start.additive) {
      onMarqueeRange?.(boxRange, timeOnly, true);
    } else {
      onMarqueeRange?.(boxRange, timeOnly);
    }
  }
  const scroller = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const [viewport, setViewport] = useState({ width: 0, height });
  const [panelHeight, setPanelHeight] = useState(0);
  const [scrollbarWidth, setScrollbarWidth] = useState(0);
  const inset = detachedScroll ? 0 : gutterWidth;
  const safeDuration = Math.max(1, duration);
  /** The timeline's width at a zoom: in fill mode it runs at least to the right edge of the view. */
  function timelineWidthAt(pixelsPerQuarter: number) {
    const quarters =
      fill && viewport.width
        ? Math.max(safeDuration, (viewport.width - inset) / pixelsPerQuarter)
        : safeDuration;
    return Math.max(1, quarters * pixelsPerQuarter);
  }
  const visibleQuarters =
    fill && viewport.width
      ? Math.max(safeDuration, (viewport.width - inset) / view.pixelsPerQuarter)
      : safeDuration;
  const timelineWidth = timelineWidthAt(view.pixelsPerQuarter);
  /**
   * In the unified panel the scroll position is kept inside the timeline's true range, the same
   * range the bar scrolls, so nothing can ask for a position the other side cannot show. Elsewhere
   * the native scroller clamps for itself.
   */
  function clampLeft(scrollLeft: number, pixelsPerQuarter: number) {
    return detachedScroll
      ? clampScrollLeft(scrollLeft, timelineWidthAt(pixelsPerQuarter), viewport.width)
      : Math.max(0, scrollLeft);
  }
  const barRange = scrollRange(timelineWidth, viewport.width);
  // A timeline too wide to lay out whole is windowed around the view (timelineLayout.ts): the
  // content layer starts at `layout.origin` and holds only `layout.from..to`.
  // Non-windowed timelines (`<= SAFE_TIMELINE_WIDTH`) keep `layoutScrollLeft = 0` so horizontal
  // scrolling never invalidates `layout`, `RulerLayer`, `TimeGridLayer`, or `NotesLayer`.
  const isWindowedTimeline = detachedScroll && timelineWidth > SAFE_TIMELINE_WIDTH;
  const layoutScrollLeft = isWindowedTimeline ? view.scrollLeft : 0;
  const layout = useMemo(
    () => timelineLayout(layoutScrollLeft, viewport.width, detachedScroll ? timelineWidth : 0),
    [layoutScrollLeft, viewport.width, detachedScroll, timelineWidth]
  );
  /** Where a timeline x position is drawn inside the content layer. */
  const contentWidth = layout.windowed ? layout.width : timelineWidth;
  /** Where a timeline x position is drawn inside the content layer. */
  const atX = (x: number) => x - layout.origin;
  /** An element spanning `left` to `left + width` (timeline pixels) as drawn, or null when it is out of the window. */
  const spanOf = (left: number, width = 0) => layerSpan(layout, left, width);
  const quarters = (start: number, end: number) =>
    spanOf(start * view.pixelsPerQuarter, (end - start) * view.pixelsPerQuarter);
  const loopSpan = useMemo(
    () =>
      loopBand && loopBand.end > loopBand.start
        ? layerSpan(
            layout,
            loopBand.start * view.pixelsPerQuarter,
            (loopBand.end - loopBand.start) * view.pixelsPerQuarter
          )
        : null,
    [loopBand, layout, view.pixelsPerQuarter]
  );
  const rangeSpan =
    selectedRange && selectedRange.end > selectedRange.start && preview?.kind !== 'timeMove'
      ? quarters(selectedRange.start, selectedRange.end)
      : null;
  const itemsRangeSpan =
    !selectedRange && selectedItemsRange && selectedItemsRange.end > selectedItemsRange.start
      ? quarters(selectedItemsRange.start, selectedItemsRange.end)
      : null;
  const endSpan = useMemo(
    () =>
      endMarker !== undefined && endMarker > 0
        ? layerSpan(layout, endMarker * view.pixelsPerQuarter)
        : null,
    [endMarker, layout, view.pixelsPerQuarter]
  );
  const timePreviewSpan = preview?.timeRange
    ? quarters(preview.timeRange.start, preview.timeRange.end)
    : null;
  const marqueeSpan = marquee ? spanOf(marquee.left, marquee.width) : null;
  // The latest horizontal position asked for, so wheel events that arrive faster than renders add up.
  // The latest view, updated synchronously by changeView and on every render, so event handlers that
  // fire faster than React renders (scroll, wheel, pinch bursts) never compute from a stale view.
  const viewRef = useRef(view);
  viewRef.current = view;
  const pitchHeight = axis.rowCount * view.pixelsPerSemitone;
  const playheadX = playhead === undefined ? undefined : playhead * view.pixelsPerQuarter;
  const playheadSpan = useMemo(
    () => (playheadX !== undefined ? layerSpan(layout, playheadX) : null),
    [layout, playheadX]
  );
  const laneMetrics = useMemo<PianoRollScrollMetrics>(
    () => ({
      contentWidth: timelineWidth,
      viewWidth: viewport.width,
      scrollbarWidth,
      panelHeight,
      gutterWidth,
    }),
    [timelineWidth, viewport.width, scrollbarWidth, panelHeight, gutterWidth]
  );
  // A source is asked only for the time on screen (plus a margin) and decides its own density; an
  // array is drawn whole (Mixer scrolls natively with a fixed view.scrollLeft, so it is never windowed).
  const windowed = typeof gridLines === 'function';
  const gridBounds = windowed
    ? gridWindow(view.scrollLeft, viewport.width, view.pixelsPerQuarter, visibleQuarters)
    : null;
  const gridFromQ = gridBounds?.from;
  const gridToQ = gridBounds?.to;
  const grid = useMemo(
    () =>
      rollGridLines(
        gridLines,
        gridUnit,
        visibleQuarters,
        view.pixelsPerQuarter,
        windowed && gridFromQ !== undefined && gridToQ !== undefined
          ? { from: gridFromQ, to: gridToQ }
          : undefined
      ),
    [gridLines, gridUnit, visibleQuarters, view.pixelsPerQuarter, windowed, gridFromQ, gridToQ]
  );

  useEffect(() => {
    const element = scroller.current;
    if (!element) {
      return;
    }
    const observer = new ResizeObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.target === rootRef.current) {
          setPanelHeight(entry.contentRect.height);
        } else {
          setViewport({ width: entry.contentRect.width, height: entry.contentRect.height });
          setScrollbarWidth(Math.max(0, element.offsetWidth - element.clientWidth));
        }
      });
    });
    observer.observe(element);
    if (rootRef.current) {
      observer.observe(rootRef.current);
    }
    return () => observer.disconnect();
  }, []);

  // Vertical positions this roll wrote into the scroller, so a late scroll event echoing one of them
  // is not taken for a user move. Cleared by a genuine user scroll.
  const writtenTops = useRef<number[]>([]);
  const writtenZoom = useRef(view.pixelsPerSemitone);

  // The owner's view is the source of truth and is written one way, into the scroller. In the
  // unified panel the scroller's own horizontal position is never read back (see onScroll).
  // A layout effect: crossing an origin boundary moves the layer and the scroller together, so no
  // frame is painted with the layer at the new origin and the scroller at the old position.
  useLayoutEffect(() => {
    const element = scroller.current;
    if (!element) {
      return;
    }
    // The scroller's own position is relative to the window origin (0 unless the timeline is huge).
    const nativeLeft = view.scrollLeft - layout.origin;
    if (Math.abs(element.scrollLeft - nativeLeft) > 1) {
      element.scrollLeft = nativeLeft;
    }
    // A zoom changes what a remembered position means: forget it.
    if (writtenZoom.current !== view.pixelsPerSemitone) {
      writtenZoom.current = view.pixelsPerSemitone;
      writtenTops.current = [];
    }
    if (Math.abs(element.scrollTop - view.scrollTop) > 1) {
      element.scrollTop = view.scrollTop;
      writtenTops.current = recordWritten(writtenTops.current, view.scrollTop);
    }
  }, [
    view.scrollLeft,
    view.scrollTop,
    view.pixelsPerQuarter,
    view.pixelsPerSemitone,
    layout.origin,
    contentWidth,
  ]);

  // A shrunken timeline or a wider view can leave the position past the new end: bring it back.
  useEffect(() => {
    if (detachedScroll && viewport.width && view.scrollLeft > barRange + 1) {
      changeView({ scrollLeft: barRange });
    }
  }, [detachedScroll, viewport.width, barRange, view.scrollLeft]);

  function changeView(patch: Partial<PianoRollViewState>) {
    viewRef.current = { ...viewRef.current, ...patch };
    onViewChange(viewRef.current);
  }

  /**
   * Scrolls by a wheel delta in one view change: sideways through the owner's view (kept in range;
   * a move that changes nothing is dropped, so the end never echoes), and pitch through the
   * scroller, written at once so the one-way sync below finds nothing to undo.
   */
  function scrollBy(sideways: number, vertical: number) {
    const patch: Partial<PianoRollViewState> = {};
    const latest = viewRef.current;
    const element = scroller.current;
    if (sideways !== 0) {
      const next = clampLeft(latest.scrollLeft + sideways, latest.pixelsPerQuarter);
      if (Math.abs(next - latest.scrollLeft) > 0.01) {
        patch.scrollLeft = next;
        if (element) {
          const nextOrigin = isWindowedTimeline
            ? timelineLayout(next, viewport.width, timelineWidthAt(latest.pixelsPerQuarter)).origin
            : 0;
          if (nextOrigin === layout.origin) {
            element.scrollLeft = next - layout.origin;
          }
        }
      }
    }
    if (vertical !== 0 && element) {
      const viewHeight = element.clientHeight || viewport.height;
      const longest = viewHeight ? Math.max(0, pitchHeight + RULER_HEIGHT - viewHeight) : Infinity;
      const next = clamp(element.scrollTop + vertical, 0, longest);
      element.scrollTop = next;
      writtenTops.current = recordWritten(writtenTops.current, next);
      if (Math.abs(next - latest.scrollTop) > 0.01) {
        patch.scrollTop = next;
      }
    }
    if (Object.keys(patch).length) {
      changeView({ ...patch, framed: true });
    }
  }

  // Keyboard selection moves ask for the note to be brought into view (nothing to do before layout).
  const revealedToken = useRef<number | null>(null);
  useEffect(() => {
    if (!reveal || revealedToken.current === reveal.token) {
      return;
    }
    const element = scroller.current;
    if (!viewport.width || !viewport.height || !element) {
      return;
    }
    revealedToken.current = reveal.token;
    const rects: Array<{
      start: number;
      duration: number;
      pitchMidicents: number;
      pitchEndMidicents?: number;
    }> =
      'id' in reveal
        ? notes.filter((note) => (note.sourceId ?? note.id) === reveal.id)
        : [
            {
              start: reveal.start,
              duration: Math.max(0, reveal.end - reveal.start),
              pitchMidicents: Math.min(
                reveal.pitchMidicents,
                reveal.pitchEndMidicents ?? reveal.pitchMidicents
              ),
              pitchEndMidicents: Math.max(
                reveal.pitchMidicents,
                reveal.pitchEndMidicents ?? reveal.pitchMidicents
              ),
            },
          ];
    if (!rects.length) {
      return;
    }
    const margin = 8;
    const left = Math.min(...rects.map((note) => note.start)) * view.pixelsPerQuarter;
    const right =
      Math.max(...rects.map((note) => note.start + note.duration)) * view.pixelsPerQuarter;
    let sideways = 0;
    if (left - margin < view.scrollLeft) {
      sideways = left - margin - view.scrollLeft;
    } else if (right + margin > view.scrollLeft + viewport.width) {
      sideways = Math.min(
        right + margin - (view.scrollLeft + viewport.width),
        left - margin - view.scrollLeft
      );
    }
    const rows = rects.flatMap((note) => [
      axis.rowIndexFor({ pitchMidicents: note.pitchMidicents }),
      axis.rowIndexFor({ pitchMidicents: note.pitchEndMidicents ?? note.pitchMidicents }),
    ]);
    const top = Math.min(...rows) * view.pixelsPerSemitone;
    const bottom = (Math.max(...rows) + 1) * view.pixelsPerSemitone;
    const visibleHeight = viewport.height - RULER_HEIGHT;
    let vertical = 0;
    if (top - margin < element.scrollTop) {
      vertical = top - margin - element.scrollTop;
    } else if (bottom + margin > element.scrollTop + visibleHeight) {
      vertical = Math.min(
        bottom + margin - (element.scrollTop + visibleHeight),
        top - margin - element.scrollTop
      );
    }
    if (sideways !== 0 || vertical !== 0) {
      scrollBy(sideways, vertical);
    }
  });

  function fitNotes() {
    if (!notes.length || !viewport.width || !viewport.height) {
      return;
    }
    const rowIndices = notes.map((note) => axis.rowIndexFor(note));
    const minRow = Math.min(...rowIndices);
    const maxRow = Math.max(...rowIndices);
    const pitchSpan = Math.max(5, maxRow - minRow + 3);
    const pixelsPerSemitone = clamp(
      (viewport.height - RULER_HEIGHT - 16) / pitchSpan,
      minPitchZoom,
      maxPitchZoom
    );
    const pixelsPerQuarter = clamp(
      (viewport.width - inset - 24) / safeDuration,
      minTimeZoom,
      maxTimeZoom
    );
    const scrollTop = clamp(
      (minRow - 1.5) * pixelsPerSemitone,
      0,
      Math.max(0, axis.rowCount * pixelsPerSemitone - viewport.height + RULER_HEIGHT)
    );
    changeView({ pixelsPerQuarter, pixelsPerSemitone, scrollLeft: 0, scrollTop, framed: true });
  }

  useEffect(() => {
    if (!view.framed && notes.length && viewport.width) {
      fitNotes();
    }
  });

  function centerPlayhead() {
    if (playheadX === undefined) {
      return;
    }
    changeView({
      scrollLeft: clamp(
        playheadX - (viewport.width - inset) / 2,
        0,
        timelineWidth - viewport.width + inset
      ),
    });
  }

  useEffect(() => {
    const element = scroller.current;
    if (!element || !view.followPlayback || playheadX === undefined) {
      return;
    }
    const visibleStart = detachedScroll ? viewRef.current.scrollLeft : element.scrollLeft;
    const visibleEnd = visibleStart + element.clientWidth - inset;
    if (playheadX < visibleStart || playheadX > visibleEnd - 24) {
      const next = detachedScroll
        ? clampLeft(playheadX, view.pixelsPerQuarter)
        : clamp(playheadX, 0, timelineWidth);
      // Already there (the playhead is at the very end): nothing to change.
      if (Math.abs(next - visibleStart) > 0.01) {
        changeView({ scrollLeft: next });
      }
    }
  }, [playheadX, timelineWidth, view.followPlayback]);

  /**
   * Zooms time. `anchor` is a pixel offset into the visible roll (default: its middle) that stays
   * put; it is kept inside the visible roll, so a pointer over the keys, the palette or the lane's
   * margin anchors at the nearest edge. In the unified panel the position comes from the latest
   * view (the DOM may not have caught up with earlier wheel events of the same burst).
   */
  function zoomTime(factor: number, anchor?: number) {
    const element = scroller.current;
    const visibleWidth = Math.max(0, (element?.clientWidth || viewport.width) - inset);
    const at = clamp(anchor ?? visibleWidth / 2, 0, visibleWidth);
    const latest = viewRef.current;
    const currentLeft = detachedScroll
      ? latest.scrollLeft
      : (element?.scrollLeft ?? latest.scrollLeft);
    const musicalAnchor = (currentLeft + at) / latest.pixelsPerQuarter;
    const pixelsPerQuarter = clamp(latest.pixelsPerQuarter * factor, minTimeZoom, maxTimeZoom);
    changeView({
      pixelsPerQuarter,
      scrollLeft: clampLeft(musicalAnchor * pixelsPerQuarter - at, pixelsPerQuarter),
      framed: true,
    });
  }

  /**
   * Zooms pitch. `anchor` is a pixel offset below the ruler (default: the middle) that stays put,
   * kept inside the visible keys. The scroll position is the latest view's (the DOM's lags within a
   * wheel burst) and the result stays inside the taller or shorter pitch range.
   */
  function zoomPitch(factor: number, anchor?: number) {
    const element = scroller.current;
    const viewHeight = element?.clientHeight || viewport.height;
    const visibleHeight = Math.max(0, viewHeight - RULER_HEIGHT);
    const at = clamp(anchor ?? visibleHeight / 2, 0, visibleHeight);
    const latest = viewRef.current;
    const anchorRow = (latest.scrollTop + at) / latest.pixelsPerSemitone;
    const pixelsPerSemitone = clamp(latest.pixelsPerSemitone * factor, minPitchZoom, maxPitchZoom);
    const longest = viewHeight
      ? Math.max(0, axis.rowCount * pixelsPerSemitone + RULER_HEIGHT - viewHeight)
      : Infinity;
    changeView({
      pixelsPerSemitone,
      scrollTop: clamp(anchorRow * pixelsPerSemitone - at, 0, longest),
      framed: true,
    });
  }

  // The wheel needs a non-passive listener so Ctrl+wheel does not zoom the page. It reads the latest
  // handler through a ref, so the listener is attached once.
  const wheelHandler = useRef<(event: WheelEvent) => void>(() => undefined);
  wheelHandler.current = (event) => {
    const element = scroller.current;
    if (!wheelZoom || !element) {
      return;
    }
    if (event.ctrlKey || event.metaKey) {
      event.preventDefault();
      // A sideways-only trackpad swipe has no zoom direction.
      if (event.deltaY === 0) {
        return;
      }
      const box = element.getBoundingClientRect();
      const factor = event.deltaY < 0 ? 1.15 : 1 / 1.15;
      if (event.altKey) {
        zoomPitch(factor, Math.max(0, event.clientY - box.top - RULER_HEIGHT));
      } else {
        zoomTime(factor, Math.max(0, event.clientX - box.left - inset));
      }
    } else if (detachedScroll) {
      // The unified panel: the wheel works over the roll, the keys, the lane and the palette. The
      // horizontal position is the owner's view, so sideways motion goes through it.
      const target = event.target as Node | null;
      if (target && barRef.current?.contains(target)) {
        return; // the bar is a native scroller: it handles its own wheel and swipes
      }
      const pixels = (delta: number) => (event.deltaMode === 1 ? delta * 16 : delta);
      const modified = event.shiftKey || event.altKey;
      // Shift or Alt and the wheel scroll sideways; so does a trackpad swipe or tilt wheel (deltaX).
      const sideways = pixels(modified ? event.deltaY || event.deltaX : event.deltaX);
      const vertical = modified ? 0 : pixels(event.deltaY);
      const overKeys = Boolean(target && gutterRef.current?.contains(target));
      const overRoll = Boolean(target && element.contains(target));
      if (sideways !== 0) {
        event.preventDefault();
        // Default is prevented, so a diagonal swipe's vertical part is applied here too.
        scrollBy(sideways, overKeys || overRoll ? vertical : 0);
      } else if (vertical !== 0 && overKeys) {
        // Over the keys the plain wheel scrolls pitch, as over the roll (which is native there).
        event.preventDefault();
        scrollBy(0, vertical);
      }
    } else if (event.shiftKey || event.altKey) {
      // Shift or Alt and the wheel scroll sideways (Ctrl, with or without Alt, zooms above).
      event.preventDefault();
      element.scrollLeft += event.deltaY || event.deltaX;
    }
  };
  useEffect(() => {
    // The unified panel listens on the whole body (keys, roll, lane, bar, palette), the plain roll
    // on its scroller.
    const element = detachedScroll ? bodyRef.current : scroller.current;
    if (!element || !wheelZoom) {
      return undefined;
    }
    const listener = (event: WheelEvent) => wheelHandler.current(event);
    element.addEventListener('wheel', listener, { passive: false });
    return () => element.removeEventListener('wheel', listener);
  }, [wheelZoom, detachedScroll]);

  /**
   * Keys, handled for the whole panel (roll, keys, lane, bar, palette) so a click anywhere in it
   * leaves the shortcuts working. Text fields are never taken, and neither are modified keys.
   */
  function panelKeyDown(event: ReactKeyboardEvent<HTMLElement>) {
    if (!selectable) {
      return;
    }
    const target = event.target as HTMLElement;
    if (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) {
      return;
    }
    if (pickPitch) {
      // While a pick waits, Escape and Enter belong to the owner (cancel / default) and only the
      // tool shortcuts (which also end the pick) are live: the selection is not touched.
      const tool = shortcutMatch(tools ?? [], event);
      if (tool) {
        event.preventDefault();
        onToolChange?.(tool.id);
      }
      return;
    }
    if (event.key === 'Escape') {
      // Escape first cancels a drag in progress (nothing is committed); only an idle
      // roll clears the selection.
      if (navDrag.current) {
        cancelNavDrag();
      } else if (gesture.current) {
        cancelGesture();
      } else {
        onSelectionChange?.([]);
      }
      return;
    }
    const tool = shortcutMatch(tools ?? [], event);
    if (tool) {
      event.preventDefault();
      onToolChange?.(tool.id);
      return;
    }
    const action = shortcutMatch(actions ?? [], event);
    if (action && actionEnabled(action, actionContext)) {
      event.preventDefault();
      action.run(actionContext);
      return;
    }
    const keyAction = detachedScroll ? shortcutMatch(keyActions ?? [], event) : undefined;
    if (keyAction) {
      event.preventDefault();
      keyAction.run();
    }
  }

  const layerHandlersRef = useRef<RollLayerHandlers>({
    beginPan,
    beginGutterZoom,
    beginRulerZoom,
    beginRulerSeek,
    beginLoopDrag,
    moveNavDrag,
    endNavDrag,
    cancelNavDrag,
    pickRow,
    setPickHover,
  });
  layerHandlersRef.current = {
    beginPan,
    beginGutterZoom,
    beginRulerZoom,
    beginRulerSeek,
    beginLoopDrag,
    moveNavDrag,
    endNavDrag,
    cancelNavDrag,
    pickRow,
    setPickHover,
  };
  const noteHandlersRef = useRef<NoteLayerHandlers>({
    noteZone,
    rollPointAt,
    beginNoteGesture,
    justPicked,
  });
  noteHandlersRef.current = {
    noteZone,
    rollPointAt,
    beginNoteGesture,
    justPicked,
  };
  const pickPitchActive = Boolean(pickPitch);
  const swallowNotePress =
    activeTool === 'time' ||
    (activeTool === 'paint' && Boolean(onPaintNotes)) ||
    (activeTool === 'eraser' && Boolean(onDeleteNotes)) ||
    (activeTool === 'chords' && Boolean(onAnchorClick));
  const keyboard = (
    <KeyboardLayer
      axis={axis}
      pixelsPerSemitone={view.pixelsPerSemitone}
      pickPitchActive={pickPitchActive}
      pickHover={pickPitchActive ? pickHover : null}
      fluidNotDetached={fluid && !detachedScroll}
      handlersRef={layerHandlersRef}
    />
  );

  const labelSize =
    view.pixelsPerSemitone >= 46
      ? 'xl'
      : view.pixelsPerSemitone >= 34
        ? 'lg'
        : view.pixelsPerSemitone >= 26
          ? 'md'
          : view.pixelsPerSemitone >= 20
            ? 'sm'
            : 'xs';

  return (
    <div
      ref={rootRef}
      className={classes.root}
      aria-label={ariaLabel}
      data-fill={fill || undefined}
      data-label-size={labelSize}
    >
      {pickPitch && (
        <div className={classes.pickBanner} role="status" data-testid="roll-pick-banner">
          {pickPitch.hint}
        </div>
      )}
      {showToolbar && (
        <Group justify="space-between" gap="xs" className={classes.toolbar}>
          <Group gap={4} wrap="nowrap">
            <Button size="compact-xs" variant="default" onClick={fitNotes}>
              Fit notes
            </Button>
            <ActionIcon
              size="xs"
              variant="default"
              aria-label="Zoom out in time"
              onClick={() => zoomTime(0.8)}
            >
              −
            </ActionIcon>
            <Text size="xs" ff="monospace" className={classes.zoomReadout}>
              Time
            </Text>
            <ActionIcon
              size="xs"
              variant="default"
              aria-label="Zoom in in time"
              onClick={() => zoomTime(1.25)}
            >
              +
            </ActionIcon>
            <ActionIcon
              size="xs"
              variant="default"
              aria-label="Zoom out in pitch"
              onClick={() => zoomPitch(0.8)}
            >
              −
            </ActionIcon>
            <Text size="xs" ff="monospace" className={classes.zoomReadout}>
              Pitch
            </Text>
            <ActionIcon
              size="xs"
              variant="default"
              aria-label="Zoom in in pitch"
              onClick={() => zoomPitch(1.25)}
            >
              +
            </ActionIcon>
          </Group>
          <Group gap="xs" wrap="nowrap">
            <Button
              size="compact-xs"
              variant="subtle"
              disabled={playhead === undefined}
              onClick={centerPlayhead}
            >
              Center playhead
            </Button>
            <Switch
              size="xs"
              label="Follow playback"
              checked={view.followPlayback}
              onChange={(event) => changeView({ followPlayback: event.currentTarget.checked })}
            />
          </Group>
        </Group>
      )}

      <div
        ref={bodyRef}
        className={classes.body}
        data-panel={detachedScroll || undefined}
        data-nav={navMode ?? undefined}
        tabIndex={detachedScroll && selectable ? -1 : undefined}
        onKeyDown={detachedScroll ? panelKeyDown : undefined}
        onMouseDown={
          fluid
            ? (event) => {
                if (event.button === 1) {
                  event.preventDefault();
                }
              }
            : undefined
        }
        onAuxClick={
          fluid
            ? (event) => {
                if (event.button === 1) {
                  event.preventDefault();
                }
              }
            : undefined
        }
      >
        <div className={classes.column} data-panel={detachedScroll || undefined}>
          <div className={classes.rollRow} data-panel={detachedScroll || undefined}>
            {detachedScroll && (
              <div
                ref={gutterRef}
                className={classes.gutter}
                style={{ width: gutterWidth }}
                aria-hidden="true"
              >
                <div className={classes.gutterCorner} style={{ height: RULER_HEIGHT }} />
                <div
                  className={classes.gutterKeys}
                  data-fluid={fluid || undefined}
                  onPointerDown={
                    fluid
                      ? (event) => {
                          if (event.button === 1) {
                            beginPan(event);
                          } else if (event.button === 0 && !pickPitch) {
                            beginGutterZoom(event);
                          }
                        }
                      : undefined
                  }
                  onPointerMove={fluid ? (event) => moveNavDrag(event) : undefined}
                  onPointerUp={fluid ? () => endNavDrag() : undefined}
                  onPointerCancel={fluid ? () => cancelNavDrag() : undefined}
                  onLostPointerCapture={fluid ? () => cancelNavDrag() : undefined}
                >
                  <div
                    className={classes.gutterSlide}
                    style={{ height: pitchHeight, transform: `translateY(${-view.scrollTop}px)` }}
                  >
                    {keyboard}
                  </div>
                </div>
              </div>
            )}
            <div
              ref={scroller}
              data-detached={detachedScroll || undefined}
              className={classes.scroller}
              style={fill ? undefined : { height }}
              onScroll={(event) => {
                const { scrollLeft, scrollTop } = event.currentTarget;
                const latest = viewRef.current;
                if (detachedScroll) {
                  // Horizontal position is the owner's view, never read back from here: if the browser
                  // moved this hidden scroller (focus scrolling into view), put it back. Only the
                  // vertical position is taken from the scroller.
                  const latestOrigin = timelineLayout(
                    latest.scrollLeft,
                    viewport.width,
                    timelineWidthAt(latest.pixelsPerQuarter)
                  ).origin;
                  if (Math.abs(scrollLeft - (latest.scrollLeft - latestOrigin)) > 1) {
                    event.currentTarget.scrollLeft = latest.scrollLeft - latestOrigin;
                  }
                  // A scroll event is the echo of a write when it reports a position this roll wrote
                  // (the browser fires it a frame late, after a newer wheel event moved the view on).
                  if (isWrittenEcho(writtenTops.current, scrollTop)) {
                    return;
                  }
                  if (Math.abs(scrollTop - latest.scrollTop) > 1) {
                    writtenTops.current = [];
                    changeView({ scrollTop, framed: true });
                  }
                  return;
                }
                if (
                  Math.abs(scrollLeft - latest.scrollLeft) > 1 ||
                  Math.abs(scrollTop - latest.scrollTop) > 1
                ) {
                  changeView({ scrollLeft, scrollTop, framed: true });
                }
              }}
            >
              <div
                className={classes.content}
                style={{
                  gridTemplateColumns: `${inset}px ${contentWidth}px`,
                  gridTemplateRows: `${RULER_HEIGHT}px ${pitchHeight}px`,
                }}
              >
                {!detachedScroll && <div className={classes.corner} aria-hidden="true" />}
                <RulerLayer
                  grid={grid}
                  pixelsPerQuarter={view.pixelsPerQuarter}
                  origin={layout.origin}
                  loopSpan={loopSpan}
                  endSpan={endSpan}
                  playheadSpan={playheadSpan}
                  fluid={fluid}
                  canSeek={onSeek !== undefined}
                  canDragLoop={onLoopChange !== undefined}
                  pickPitchActive={pickPitchActive}
                  handlersRef={layerHandlersRef}
                />
                {!detachedScroll && keyboard}
                <div
                  ref={rollRef}
                  className={classes.roll}
                  role={selectable ? 'group' : 'img'}
                  aria-label={`${ariaLabel}; ${notes.length} notes${selectable ? `, ${selected.size} selected` : ''}`}
                  data-selectable={selectable || undefined}
                  data-tool={selectable ? activeTool : undefined}
                  data-copying={preview?.copy ? '' : undefined}
                  data-cursors={withToolCursors || undefined}
                  data-alt={withToolCursors && heldKeys.alt && onVelocityChange ? '' : undefined}
                  data-copy-key={withToolCursors && heldKeys.copy && onMoveNotes ? '' : undefined}
                  data-gesture={
                    withToolCursors &&
                    preview &&
                    ['move', 'resize', 'resizeStart', 'velocity', 'timeMove'].includes(preview.kind)
                      ? preview.kind
                      : undefined
                  }
                  style={withToolCursors ? toolCursorStyle : undefined}
                  data-picking={pickPitch ? '' : undefined}
                  data-band-press
                  tabIndex={selectable ? 0 : undefined}
                  onKeyDown={detachedScroll ? undefined : panelKeyDown}
                  onPointerDown={beginMarquee}
                  onPointerEnter={withToolCursors ? () => setHovering(true) : undefined}
                  onPointerMove={(event) => {
                    if (moveNavDrag(event)) {
                      return;
                    }
                    if (withToolCursors) {
                      syncKeys(event);
                    }
                    if (pickPitch) {
                      setPickHover(cellAt(rollPointAt(event)).rowIndex);
                      return;
                    }
                    if (activeTool === 'chords' && onAnchorHover) {
                      const { index, row } = cellAt(rollPoint(event));
                      const key = `${index}:${row.id}`;
                      if (anchorHoverCell.current !== key) {
                        anchorHoverCell.current = key;
                        onAnchorHover({
                          pitchMidicents: row.pitchMidicents,
                          ...(customRows
                            ? { rowId: row.id, ...(row.pitch ? { pitch: row.pitch } : {}) }
                            : {}),
                          start: index * snapUnit,
                          step: snapUnit,
                        });
                      }
                    }
                    if (gesture.current) {
                      moveGesture(event);
                    } else {
                      moveMarquee(event);
                    }
                  }}
                  onPointerUp={(event) => {
                    if (endNavDrag()) {
                      return;
                    }
                    if (gesture.current) {
                      endGesture(event);
                    } else {
                      endMarquee(event);
                    }
                  }}
                  onLostPointerCapture={() => {
                    cancelNavDrag();
                    // Capture released by the browser or the system: the release will never reach us.
                    // After a normal pointerup the gesture is already finished, so this is a no-op.
                    cancelGesture();
                  }}
                  onPointerCancel={() => {
                    cancelNavDrag();
                    cancelGesture();
                    drag.current = null;
                    setMarquee(null);
                    setMarqueeIds(null);
                  }}
                  onPointerLeave={() => {
                    if (anchorHoverCell.current !== null) {
                      anchorHoverCell.current = null;
                      onAnchorHover?.(null);
                    }
                    if (pickPitch) {
                      setPickHover(null);
                    }
                    if (withToolCursors) {
                      setHovering(false);
                    }
                  }}
                  onContextMenu={openMenu}
                  onDoubleClick={doubleClick}
                >
                  {pickPitch && pickHover !== null && (
                    <span
                      className={classes.pickRow}
                      data-testid="roll-pick-row"
                      data-midi={axis.rowAt(pickHover).midi}
                      style={{
                        top: pickHover * view.pixelsPerSemitone,
                        height: view.pixelsPerSemitone,
                      }}
                    />
                  )}
                  <PitchGridLayer
                    axis={axis}
                    customRows={customRows}
                    pixelsPerSemitone={view.pixelsPerSemitone}
                  />
                  <TimeGridLayer
                    grid={grid}
                    pixelsPerQuarter={view.pixelsPerQuarter}
                    origin={layout.origin}
                  />
                  {endSpan && (
                    <>
                      <span className={classes.afterEnd} style={{ left: endSpan.left }} />
                      <span
                        className={classes.endLine}
                        data-testid="roll-end-line"
                        style={{ left: endSpan.left }}
                      />
                    </>
                  )}
                  {loopSpan && (
                    <span
                      className={classes.loopTint}
                      data-testid="roll-loop-tint"
                      style={{ left: loopSpan.left, width: loopSpan.width }}
                    />
                  )}
                  {itemsRangeSpan && (
                    <span
                      className={classes.itemsRange}
                      data-testid="roll-items-range"
                      style={{ left: itemsRangeSpan.left, width: itemsRangeSpan.width }}
                    />
                  )}
                  {rangeSpan && (
                    <span
                      className={classes.range}
                      data-testid="roll-range"
                      style={{ left: rangeSpan.left, width: rangeSpan.width }}
                    />
                  )}
                  <NotesLayer
                    notes={shownNotes}
                    pixelsPerQuarter={view.pixelsPerQuarter}
                    pixelsPerSemitone={view.pixelsPerSemitone}
                    axis={axis}
                    layout={layout}
                    shown={shown}
                    erasing={preview?.erasing}
                    fillByVelocity={fillByVelocity}
                    isPlaying={isPlaying}
                    playhead={isPlaying ? playhead : undefined}
                    infoBar={infoBar}
                    withToolCursors={withToolCursors}
                    selectable={selectable}
                    pickPitchActive={pickPitchActive}
                    swallowNotePress={swallowNotePress}
                    handlersRef={noteHandlersRef}
                  />
                  {ghostNotes.map((note) => {
                    const rect = noteRect(note, view, axis);
                    const ghostSpan = spanOf(rect.left, rect.width);
                    if (!ghostSpan) {
                      return null;
                    }
                    // The note's color (the single note color when it has none) at its velocity's saturation.
                    const base = note.color ?? 'var(--mantine-primary-color-filled)';
                    const ghostFill = fillByVelocity
                      ? velocityFillColor(base, note.velocity)
                      : base;
                    return (
                      <span
                        key={note.id}
                        className={`${classes.note} ${classes.ghost}`}
                        data-colored={note.color ? true : undefined}
                        data-ghost={note.sourceId ?? note.id}
                        aria-hidden="true"
                        style={
                          {
                            height: rect.height,
                            left: ghostSpan.left,
                            top: rect.top,
                            width: ghostSpan.width,
                            '--ghost-fill': ghostFill,
                          } as CSSProperties
                        }
                      >
                        {ghostSpan.width > 34 ? renderPitchLabel(note.label) : ''}
                      </span>
                    );
                  })}
                  {ghostOverlay?.map((ghost, index) => {
                    const rect = noteRect(
                      {
                        id: '',
                        label: '',
                        pitchMidicents: ghost.pitchMidicents,
                        ...(ghost.pitch ? { pitch: ghost.pitch } : {}),
                        ...(ghost.rowId ? { rowId: ghost.rowId } : {}),
                        start: ghost.start,
                        duration: ghost.duration,
                      },
                      view,
                      axis
                    );
                    const span = spanOf(rect.left, rect.width);
                    if (!span) {
                      return null;
                    }
                    const ghostColor = pitchColor?.(ghost.pitchMidicents);
                    return (
                      <span
                        // oxlint-disable-next-line react/no-array-index-key
                        key={`${index}`}
                        className={`${classes.note} ${classes.ghostOverlay}`}
                        data-colored={ghostColor ? true : undefined}
                        data-ghost-overlay={ghost.variant}
                        data-label-placement={ghost.labelPlacement ?? 'on-note'}
                        aria-hidden="true"
                        style={{
                          height: rect.height,
                          left: span.left,
                          top: rect.top,
                          width: span.width,
                          ...(ghostColor ? ({ '--note-color': ghostColor } as CSSProperties) : {}),
                        }}
                      >
                        {ghost.labelPlacement === 'side' ? (
                          ghost.label ? (
                            <span className={classes.ghostSideLabel}>
                              {renderPitchLabel(ghost.label)}
                            </span>
                          ) : null
                        ) : ghost.label && span.width > 14 ? (
                          renderPitchLabel(ghost.label)
                        ) : (
                          ''
                        )}
                      </span>
                    );
                  })}
                  {timePreviewSpan && (
                    <span
                      className={classes.range}
                      data-testid="roll-time-preview"
                      style={{ left: timePreviewSpan.left, width: timePreviewSpan.width }}
                    />
                  )}
                  {preview?.readout && (
                    <span
                      className={classes.readout}
                      data-testid="roll-velocity-readout"
                      style={{
                        left: atX(preview.readout.x) + 12,
                        top: Math.max(0, preview.readout.y - 28),
                      }}
                    >
                      {preview.readout.text}
                    </span>
                  )}
                  {marquee && (
                    <span
                      className={classes.marquee}
                      style={{
                        left: marqueeSpan?.left ?? 0,
                        top: marquee.top,
                        width: marqueeSpan?.width ?? 0,
                        height: marquee.height,
                      }}
                    />
                  )}
                  {playheadSpan && (
                    <span className={classes.playhead} style={{ left: playheadSpan.left }} />
                  )}
                </div>
              </div>
            </div>
          </div>
          {detachedScroll ? (
            <>
              <div className={classes.laneSlot} style={{ paddingRight: scrollbarWidth }}>
                {lane?.(laneMetrics)}
              </div>
              <div className={classes.barRow} style={{ paddingRight: scrollbarWidth }}>
                <div className={classes.barGutter} style={{ width: gutterWidth }}>
                  {barGutter}
                </div>
                <div ref={barRef} className={classes.barCell}>
                  <HorizontalScrollbar
                    range={barRange}
                    scrollLeft={view.scrollLeft}
                    onScrollLeft={(scrollLeft) => {
                      const next = clampLeft(scrollLeft, view.pixelsPerQuarter);
                      if (scroller.current) {
                        const nextOrigin = isWindowedTimeline
                          ? timelineLayout(next, viewport.width, timelineWidth).origin
                          : 0;
                        if (nextOrigin === layout.origin) {
                          scroller.current.scrollLeft = next - layout.origin;
                        }
                      }
                      changeView({
                        scrollLeft: next,
                        framed: true,
                      });
                    }}
                  />
                </div>
                {gridGuide && (
                  <span
                    className={classes.barGridGuide}
                    data-testid="roll-grid-guide"
                    aria-label="Grid subdivision"
                  >
                    {gridGuide}
                  </span>
                )}
              </div>
            </>
          ) : (
            gridGuide && (
              <span
                className={classes.gridGuideOverlay}
                data-testid="roll-grid-guide"
                aria-label="Grid subdivision"
              >
                {gridGuide}
              </span>
            )
          )}
        </div>
        {selectable && (
          <EditorPalette
            tools={tools}
            activeTool={activeTool}
            onToolChange={(id) => {
              onToolChange?.(id);
              // Back to the roll, so the number keys work without clicking it first.
              rollRef.current?.focus();
            }}
            actions={actions}
            context={actionContext}
          />
        )}
      </div>
      {selectable && actions && (
        <EditorContextMenu
          at={menuAt}
          onClose={() => setMenuAt(null)}
          actions={actions}
          context={actionContext}
        />
      )}
    </div>
  );
}
