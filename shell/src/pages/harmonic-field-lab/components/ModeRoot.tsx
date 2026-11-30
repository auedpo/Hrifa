/**
 * The mode-root marker: one bold chevron in `--text` (no color of its own), the same shape in every view that shows
 * single notes. `ModeChevron` is the SVG form (tip at a point, pointing a given way), `RootGlyph` the small inline form
 * for table rows. The root is the subset's mode root (`base.idx[base.mode]`); with no notes selected there is none.
 */
import { MODE_ROOT_TIP } from '../texts';
import { useLab } from './ui';
import classes from './lab.module.css';

/** The field index of the mode root, or null when nothing is selected. */
export function useModeRoot(): number | null {
  const { base } = useLab();
  return base.idx.length ? (base.idx[base.mode % base.idx.length] ?? null) : null;
}

/** ", mode root" for an aria-label when `i` is the root, else an empty string. */
export const rootLabel = (root: number | null, i: number): string =>
  root === i ? ', mode root' : '';

/**
 * A chevron whose tip is at (x, y) and that points `deg` degrees clockwise from "right" (90 = down, 180 = left). The
 * arms trail behind the tip. `scale` shrinks it (the stroke is kept from going hair-thin).
 */
export function ModeChevron({
  x,
  y,
  deg,
  scale = 1,
  strokeWidth,
  testId = 'mode-root',
}: {
  x: number;
  y: number;
  deg: number;
  scale?: number;
  /** The drawn stroke width in the SVG's own units (default: about 2.6 px scaled, never under 1.5). */
  strokeWidth?: number;
  testId?: string;
}) {
  return (
    <path
      className={classes.modeChevron}
      data-testid={testId}
      d="M-6 -5.5L0 0L-6 5.5"
      strokeWidth={(strokeWidth ?? Math.max(1.5, 2.6 * scale)) / scale}
      transform={`translate(${x} ${y}) rotate(${deg}) scale(${scale})`}
      aria-hidden="true"
    />
  );
}

/**
 * The marker for a note on a ring: a chevron outside the note's dot pointing in toward the ring center `(cx, cy)`, its
 * tip `gap` from the dot center. Labels avoid its box (`chevronBox` in state/labelLayout.ts).
 */
export const RING_GAP = 8;
export function RingChevron({
  cx,
  cy,
  x,
  y,
  gap = RING_GAP,
  scale,
}: {
  cx: number;
  cy: number;
  x: number;
  y: number;
  gap?: number;
  /** Shrinks the chevron (small rings). */
  scale?: number;
}) {
  const a = Math.atan2(y - cy, x - cx);
  return (
    <ModeChevron
      x={x + gap * Math.cos(a)}
      y={y + gap * Math.sin(a)}
      deg={(a * 180) / Math.PI + 180}
      scale={scale}
    />
  );
}

/** Small inline glyph for table rows and other HTML: a chevron pointing right, pixel-exact 12×12 1:1. */
export function RootGlyph() {
  return (
    <svg
      className={classes.modeGlyph}
      data-testid="mode-root"
      viewBox="0 0 12 12"
      width="12"
      height="12"
      role="img"
      aria-label="mode root"
      style={{ display: 'block', flex: 'none' }}
    >
      <title>{MODE_ROOT_TIP}</title>
      <path d="M4.5 2.5L8 6l-3.5 3.5" />
    </svg>
  );
}
