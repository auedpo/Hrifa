import { Fragment, useEffect, useRef, useState } from 'react';
import { listen } from '../../../lib/core';
import { createFifthsCounter, listenHeldWheel, SHIFT_FINE } from '../../../ui/heldWheel';
import {
  formatLength,
  formatPosition,
  parseLength,
  parsePosition,
  stepTime,
  type TimePart,
} from '../meterTime';
import { compareRational, rational, rationalToNumber, type Rational } from '../musicalTime';
import classes from '../../../ui/kit.module.css';

const PARTS: readonly TimePart[] = ['bar', 'beat', 'tick', 'percent'];

/** Pixels of drag per step, the same as `ScrubNumber` (right or up increases). */
const PIXELS_PER_STEP = 6;

/** The text of a time; a value the format cannot show (negative) falls back to quarter notes. */
function timeText(value: Rational, meter: string, kind: 'position' | 'length'): string {
  try {
    return kind === 'position' ? formatPosition(value, meter) : formatLength(value, meter);
  } catch {
    return `${rationalToNumber(value)} quarter notes`;
  }
}

/** The value as an exact fraction of a whole note, for the hover text: 1/3 quarter is `1/12n`. */
const wholeNoteRatio = (value: Rational) => {
  const whole = rational(value.numerator, value.denominator * 4);
  return `${whole.numerator}/${whole.denominator}n`;
};

/**
 * A time (a Start or a Duration) as a scrub box in `BARs.BEATs.TICKs.%`. Same look and gestures as
 * `ScrubNumber` (shared `kit.module.css` classes): the part under the pointer at pointer-down sets the
 * step for that drag; every step is computed from the value the drag began at (no drift) and committed
 * on its own. A Ctrl+click (Cmd+click on Mac) without movement opens text entry, which accepts the same text as
 * `parsePosition` / `parseLength`, ratios included; text equal to what is shown commits nothing, so a
 * field only writes back when it is edited. Double-click resets to `defaultValue`. Arrow keys step the
 * part last used (the bar until a part has been pressed).
 */
export function PositionScrub({
  value,
  meter,
  kind,
  onCommit,
  onError,
  defaultValue,
  disabled = false,
  info,
  className,
  'aria-label': ariaLabel,
}: {
  value: Rational;
  meter: string;
  kind: 'position' | 'length';
  /** Returns the refusal text, or null when the value landed. */
  onCommit: (value: Rational) => string | null;
  /** Typed text that is not a time (its refusal), for the panel's message line. */
  onError?: (message: string) => void;
  defaultValue?: Rational;
  disabled?: boolean;
  /** Hover help; the exact value is appended. A lock reason replaces it (pass it as `info`). */
  info?: string;
  className?: string;
  'aria-label': string;
}) {
  const text = timeText(value, meter, kind);
  const [editing, setEditing] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [draft, setDraft] = useState(text);
  const [lastPart, setLastPart] = useState<TimePart>('bar');
  const inputRef = useRef<HTMLInputElement>(null);
  const dragRef = useRef<{
    startX: number;
    startY: number;
    start: Rational;
    part: TimePart;
    moved: boolean;
    /** Held-wheel notches so far (wheel up is +1); they add to the drag's steps. */
    notches: number;
    /** Steps from the drag alone, so a wheel notch after a drag keeps the drag's steps. */
    dragCount: number;
    /** The last value written (starts at the value the hold began at). */
    last: Rational;
    stopHold: () => void;
  } | null>(null);

  useEffect(() => () => dragRef.current?.stopHold(), []);

  useEffect(() => {
    if (editing && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [editing]);

  const stepBy = (from: Rational, part: TimePart, count: number): Rational => {
    let next = from;
    for (let index = 0; index < Math.abs(count); index += 1) {
      next = stepTime(next, meter, kind, part, count > 0 ? 1 : -1);
    }
    return next;
  };

  const commitDraft = () => {
    setEditing(false);
    const typed = draft.trim();
    if (typed === text) {
      return; // looking at a value never rewrites it (a triplet stays exact)
    }
    const parsed = kind === 'position' ? parsePosition(typed, meter) : parseLength(typed, meter);
    if (!parsed.ok) {
      onError?.(parsed.error);
      return;
    }
    if (compareRational(parsed.value, value) !== 0) {
      onCommit(parsed.value);
    }
  };

  if (editing && !disabled) {
    return (
      <div className={className} data-info={info}>
        <input
          ref={inputRef}
          type="text"
          aria-label={ariaLabel}
          className={classes.scrubInput}
          value={draft}
          onChange={(event) => setDraft(event.currentTarget.value)}
          onBlur={commitDraft}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              commitDraft();
            } else if (event.key === 'Escape') {
              event.preventDefault();
              setEditing(false);
            }
          }}
        />
      </div>
    );
  }

  const open = () => {
    setDraft(text);
    setEditing(true);
  };
  const pieces = text.split('.');
  return (
    <div
      className={className}
      data-info={disabled ? info : `${info ?? ''}${info ? ' ' : ''}= ${wholeNoteRatio(value)}`}
    >
      <div
        role="spinbutton"
        tabIndex={disabled ? -1 : 0}
        aria-label={ariaLabel}
        aria-valuenow={rationalToNumber(value)}
        aria-valuetext={text}
        aria-disabled={disabled || undefined}
        data-kit="scrub-number"
        data-dragging={dragging ? 'true' : undefined}
        data-disabled={disabled ? 'true' : undefined}
        className={classes.scrub}
        onPointerDown={(event) => {
          if (disabled || event.button !== 0) {
            return;
          }
          event.currentTarget.setPointerCapture?.(event.pointerId);
          const hit = (event.target as HTMLElement).closest?.('[data-part]');
          const part = (hit?.getAttribute('data-part') as TimePart | null) ?? lastPart;
          setLastPart(part);
          dragRef.current?.stopHold();
          const hold: NonNullable<typeof dragRef.current> = {
            startX: event.clientX,
            startY: event.clientY,
            start: value,
            part,
            moved: false,
            notches: 0,
            dragCount: 0,
            last: value,
            stopHold: () => undefined,
          };
          // Held wheel (M10): while the button is down each notch steps the part pressed, one step each,
          // cumulative from the value the hold began at; Shift counts fifths (M10 c: 5 notches = one part).
          // Each step is committed, as the drag's steps are. Escape undoes the hold.
          const wholeWheel = createFifthsCounter();
          const write = () => {
            const next = stepBy(hold.start, hold.part, hold.dragCount + hold.notches);
            if (compareRational(next, hold.last) !== 0) {
              hold.last = next;
              onCommit(next);
            }
          };
          const stopNotches = listenHeldWheel((notches, fine) => {
            if (dragRef.current !== hold) {
              return;
            }
            hold.moved = true;
            setDragging(true);
            hold.notches += wholeWheel(notches, fine);
            write();
          });
          const onEscape = (key: KeyboardEvent) => {
            if (key.key !== 'Escape' || dragRef.current !== hold) {
              return;
            }
            key.preventDefault();
            key.stopPropagation();
            dragRef.current = null;
            hold.stopHold();
            setDragging(false);
            if (compareRational(hold.start, hold.last) !== 0) {
              onCommit(hold.start);
            }
          };
          // `listen` (FOUNDATION-3: no raw keydown listeners); the hold owns it and ends it in stopHold.
          const escape = listen(window, 'keydown', (key) => onEscape(key as KeyboardEvent), true);
          hold.stopHold = () => {
            stopNotches();
            escape.terminate();
          };
          dragRef.current = hold;
        }}
        onPointerMove={(event) => {
          const drag = dragRef.current;
          if (disabled || !drag) {
            return;
          }
          const dx = event.clientX - drag.startX;
          const dy = drag.startY - event.clientY;
          if (!drag.moved && Math.hypot(dx, dy) < 3) {
            return;
          }
          drag.moved = true;
          setDragging(true);
          drag.dragCount = Math.round(
            ((dx + dy) / PIXELS_PER_STEP) * (event.shiftKey ? SHIFT_FINE : 1)
          );
          const next = stepBy(drag.start, drag.part, drag.dragCount + drag.notches);
          if (compareRational(next, drag.last) !== 0) {
            drag.last = next;
            onCommit(next);
          }
        }}
        onPointerCancel={() => {
          // Every way a press ends stops its held wheel (M10 review: without these, a cancelled press left
          // the window listener on, so every wheel on the page stepped this field).
          const drag = dragRef.current;
          dragRef.current = null;
          drag?.stopHold();
          setDragging(false);
        }}
        onLostPointerCapture={() => {
          const drag = dragRef.current;
          dragRef.current = null;
          drag?.stopHold();
          setDragging(false);
        }}
        onPointerUp={(event) => {
          const drag = dragRef.current;
          dragRef.current = null;
          drag?.stopHold();
          setDragging(false);
          if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
            event.currentTarget.releasePointerCapture(event.pointerId);
          }
          if (
            !disabled &&
            drag &&
            !drag.moved &&
            event.detail < 2 &&
            (event.ctrlKey || event.metaKey)
          ) {
            open();
          }
        }}
        onDoubleClick={() => {
          if (!disabled && defaultValue !== undefined) {
            setEditing(false);
            if (compareRational(defaultValue, value) !== 0) {
              onCommit(defaultValue);
            }
          }
        }}
        onKeyDown={(event) => {
          if (disabled) {
            return;
          }
          // Space and Enter do not open text entry (human 2026-12-01); Space must reach the transport.
          if (['ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft'].includes(event.key)) {
            event.preventDefault();
            const up = event.key === 'ArrowUp' || event.key === 'ArrowRight';
            const next = stepTime(value, meter, kind, lastPart, up ? 1 : -1);
            if (compareRational(next, value) !== 0) {
              onCommit(next);
            }
          }
        }}
      >
        <span className={classes.scrubValue}>
          {pieces.length === PARTS.length
            ? pieces.map((piece, index) => (
                <Fragment key={PARTS[index]}>
                  {index > 0 && '.'}
                  <span data-part={PARTS[index]}>{piece}</span>
                </Fragment>
              ))
            : text}
        </span>
      </div>
    </div>
  );
}
