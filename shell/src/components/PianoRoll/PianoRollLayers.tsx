import {
  memo,
  useMemo,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { ImperativePlayheadCap, type PlayheadSource } from './ImperativePlayhead';
import type { PianoRollGridLine, PianoRollNote } from './model';
import type { RollRows } from './rollRows';
import { noteRect, selectionId } from './selection';
import { layerSpan, type TimelineLayout } from './timelineLayout';
import { velocityFillColor, velocityLevel } from './velocityFill';
import classes from './PianoRoll.module.css';

const SMUFL_RE = /([\uE260-\uE4FF]+)/g;

export function renderPitchLabel(text: string): ReactNode {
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

export interface VisibleRowRange {
  start: number;
  end: number;
}

export const PIANO_ROLL_ROW_OVERSCAN = 6;
export const PIANO_ROLL_VIRTUALIZE_THRESHOLD = 128;

/** Computes inclusive visible row indices `[start, end]` with overscan for large tuning rolls. */
export function computeVisibleRowRange(
  rowCount: number,
  pixelsPerSemitone: number,
  scrollTop: number,
  viewportHeight: number,
  overscan = PIANO_ROLL_ROW_OVERSCAN
): VisibleRowRange {
  if (rowCount <= 0) {
    return { start: 0, end: -1 };
  }
  if (pixelsPerSemitone <= 0 || viewportHeight <= 0) {
    return { start: 0, end: rowCount - 1 };
  }
  const maxScrollTop = Math.max(0, rowCount * pixelsPerSemitone - viewportHeight);
  const top = Math.min(maxScrollTop, Math.max(0, scrollTop));
  const first = Math.floor(top / pixelsPerSemitone);
  const last = Math.ceil((top + viewportHeight) / pixelsPerSemitone);
  return {
    start: Math.max(0, first - overscan),
    end: Math.min(rowCount - 1, last + overscan),
  };
}

export interface RollLayerHandlers {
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

export const KeyboardLayer = memo(function KeyboardLayer({
  axis,
  pixelsPerSemitone,
  visibleRowRange,
  pickPitchActive,
  pickHover,
  fluidNotDetached,
  handlersRef,
}: {
  axis: RollRows;
  pixelsPerSemitone: number;
  visibleRowRange?: VisibleRowRange | null;
  pickPitchActive: boolean;
  pickHover: number | null;
  fluidNotDetached: boolean;
  handlersRef: RefObject<RollLayerHandlers>;
}) {
  const isDefault = axis.kind === 'piano-12edo';
  const start = visibleRowRange ? Math.max(0, visibleRowRange.start) : 0;
  const end = visibleRowRange
    ? Math.min(axis.rowCount - 1, visibleRowRange.end)
    : axis.rowCount - 1;
  const rows = useMemo(() => {
    const out = [];
    for (let index = start; index <= end; index += 1) {
      out.push(axis.rowAt(index));
    }
    return out;
  }, [axis, start, end]);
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

export const PitchGridLayer = memo(function PitchGridLayer({
  axis,
  customRows,
  pixelsPerSemitone,
  visibleRowRange,
}: {
  axis: RollRows;
  customRows: boolean;
  pixelsPerSemitone: number;
  visibleRowRange?: VisibleRowRange | null;
}) {
  const start = visibleRowRange ? Math.max(0, visibleRowRange.start) : 0;
  const end = visibleRowRange
    ? Math.min(axis.rowCount - 1, visibleRowRange.end)
    : axis.rowCount - 1;
  const lineEnd = visibleRowRange ? Math.min(axis.rowCount, end + 1) : axis.rowCount;
  const bandRows = useMemo(() => {
    const out = [];
    for (let index = start; index <= end; index += 1) {
      const row = axis.rowAt(index);
      if (customRows ? row.tone === 'root' || row.tone === 'field' : row.tone === 'black') {
        out.push(row);
      }
    }
    return out;
  }, [axis, customRows, start, end]);
  const lineIndices = useMemo(() => {
    const out: number[] = [];
    for (let index = start; index <= lineEnd; index += 1) {
      out.push(index);
    }
    return out;
  }, [start, lineEnd]);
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

export const TimeGridLayer = memo(function TimeGridLayer({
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

export interface NoteLayerHandlers {
  noteZone(note: PianoRollNote, x: number): 'left' | 'body' | 'right';
  rollPointAt(event: { clientX: number; clientY: number }): { x: number; y: number };
  beginNoteGesture(note: PianoRollNote, event: ReactPointerEvent<HTMLElement>): void;
  justPicked(timeStamp: number): boolean;
}

export const NotesLayer = memo(function NotesLayer({
  notes,
  pixelsPerQuarter,
  pixelsPerSemitone,
  axis,
  layout,
  visibleRowRange,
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
  visibleRowRange?: VisibleRowRange | null;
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
  const safeRowHeight = Math.max(1, pixelsPerSemitone);
  return (
    <>
      {notes.map((note) => {
        const rect = noteRect(note, viewSize, axis);
        const id = selectionId(note);
        if (visibleRowRange && !shown.has(id)) {
          const topRow = Math.floor(rect.top / safeRowHeight);
          const bottomRow = Math.floor((rect.top + Math.max(0, rect.height - 0.5)) / safeRowHeight);
          if (bottomRow < visibleRowRange.start || topRow > visibleRowRange.end) {
            return null;
          }
        }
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

export const RulerLayer = memo(function RulerLayer({
  grid,
  pixelsPerQuarter,
  origin,
  loopSpan,
  endSpan,
  playheadSpan,
  playheadSource,
  layout,
  isPlaying,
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
  playheadSource?: PlayheadSource;
  layout?: TimelineLayout;
  isPlaying?: boolean;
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
      {playheadSpan ? (
        <i className={classes.playheadCap} aria-hidden="true" style={{ left: playheadSpan.left }} />
      ) : (
        playheadSource &&
        layout && (
          <ImperativePlayheadCap
            source={playheadSource}
            pixelsPerQuarter={pixelsPerQuarter}
            layout={layout}
            isPlaying={isPlaying ?? false}
          />
        )
      )}
    </div>
  );
});
