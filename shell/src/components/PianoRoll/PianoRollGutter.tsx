import type { PointerEvent as ReactPointerEvent, ReactNode, RefObject } from 'react';
import classes from './PianoRoll.module.css';

export interface PianoRollGutterProps {
  gutterRef: RefObject<HTMLDivElement | null>;
  gutterWidth: number;
  rulerHeight: number;
  fluid: boolean;
  pickPitchActive: boolean;
  pitchHeight: number;
  scrollTop: number;
  keyboard: ReactNode;
  onBeginPan: (event: ReactPointerEvent<HTMLElement>) => void;
  onBeginGutterZoom: (event: ReactPointerEvent<HTMLElement>) => void;
  onMoveNavDrag: (event: ReactPointerEvent<HTMLElement>) => void;
  onEndNavDrag: () => void;
  onCancelNavDrag: () => void;
}

export function PianoRollGutter({
  gutterRef,
  gutterWidth,
  rulerHeight,
  fluid,
  pickPitchActive,
  pitchHeight,
  scrollTop,
  keyboard,
  onBeginPan,
  onBeginGutterZoom,
  onMoveNavDrag,
  onEndNavDrag,
  onCancelNavDrag,
}: PianoRollGutterProps) {
  return (
    <div
      ref={gutterRef}
      className={classes.gutter}
      style={{ width: gutterWidth }}
      aria-hidden="true"
    >
      <div className={classes.gutterCorner} style={{ height: rulerHeight }} />
      <div
        className={classes.gutterKeys}
        data-fluid={fluid || undefined}
        onPointerDown={
          fluid
            ? (event) => {
                if (event.button === 1) {
                  onBeginPan(event);
                } else if (event.button === 0 && !pickPitchActive) {
                  onBeginGutterZoom(event);
                }
              }
            : undefined
        }
        onPointerMove={fluid ? (event) => onMoveNavDrag(event) : undefined}
        onPointerUp={fluid ? () => onEndNavDrag() : undefined}
        onPointerCancel={fluid ? () => onCancelNavDrag() : undefined}
        onLostPointerCapture={fluid ? () => onCancelNavDrag() : undefined}
      >
        <div
          className={classes.gutterSlide}
          style={{ height: pitchHeight, transform: `translateY(${-scrollTop}px)` }}
        >
          {keyboard}
        </div>
      </div>
    </div>
  );
}
