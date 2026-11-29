import { rationalToNumber, type Rational } from '../musicalTime';
import { computeLoopGuide } from '../scene/arrangerLoopSeams';
import classes from './ArrangerPanel.module.css';

interface ArrangerLoopOverlayProps {
  durationQ: number;
  cycleLengthQ: number | null | undefined;
  offset?: Rational;
  pixelsPerQuarter: number;
  clipOffsetPx: number;
  clipWidthPx: number;
}

/**
 * Renders Bitwig-inspired subtle left-to-right loop gradient bands and vertical dashed seam lines
 * at each cycle boundary of a looping Arranger object (M2). Purely visual (`pointer-events: none`).
 */
export function ArrangerLoopOverlay({
  durationQ,
  cycleLengthQ,
  offset,
  pixelsPerQuarter,
  clipOffsetPx,
  clipWidthPx,
}: ArrangerLoopOverlayProps) {
  if (!cycleLengthQ) {
    return null;
  }
  const { bands, seamsPx } = computeLoopGuide({
    durationQ,
    cycleLengthQ,
    offsetQ: offset ? rationalToNumber(offset) : 0,
    pixelsPerQuarter,
    clipOffsetPx,
    clipWidthPx,
  });
  if (seamsPx.length === 0) {
    return null;
  }
  return (
    <div className={classes.loopOverlay} data-testid="arranger-loop-overlay" aria-hidden>
      {bands.map((band) => (
        <span
          key={`band:${band.index}`}
          className={classes.loopBand}
          data-testid="arranger-loop-band-item"
          style={{ left: band.leftPx, width: band.widthPx }}
        />
      ))}
      {seamsPx.map((x, idx) => (
        <span
          key={`seam:${idx}`}
          className={classes.loopSeam}
          data-testid="arranger-loop-seam"
          style={{ left: x }}
        />
      ))}
    </div>
  );
}
