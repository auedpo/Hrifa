import {
  ratioNote,
  sternBrocotBranches,
  type Direction,
  type Note,
  type RingRatio,
} from '../../../lib/harmonic-field';
import { metricValue, type EntropySource, type RelRadius } from '../state/intervalColor';
import { RADIUS_DIP_SHARE, radiusScaleValue, radiusValue } from '../state/nearRadius';

/** The inner ring's circle as a multiple of the main ring's circle (the human's floor is 0.9). */
export const INNER_RATIO = 1.15;
/** The bands' radial widths (pixels at scale 1) before the narrowing, and the gap between bands. */
export const MENU_BAND_WIDTHS = [30, 32, 34, 36, 40, 44, 48, 54, 60] as const;
export const MENU_GAP = 4;
/** The narrowest the bands get (a factor on their widths) before the whole picture scales down instead. */
export const MIN_BAND_FACTOR = 0.75;
/** Full-screen experiment: the inner ring shrinks (never under this multiple of the main ring) so the bands keep this factor. */
export const MIN_INNER_RATIO = 0.5;
export const PREF_BAND_FACTOR = 0.85;
/** The places always show this many consecutive groups of the ring sequence (one per entry of `MENU_BAND_WIDTHS`). */
export const MENU_PLACES = MENU_BAND_WIDTHS.length;
/** Experiment switch: the modal fills the window (set false, with 4 widths, to go back). */
export const FULLSCREEN = true;
/** A band writes its labels along the radius when one cell's arc at the band's middle is shorter than this many pixels. */
export const RADIAL_BELOW_ARC_PX = 36;
/** The sequence has no end, so `ringStart` has no upper limit; it never goes below 0. */
export const clampRingStart = (n: number): number => Math.max(0, Math.round(n));

/** The key a navigation press means: `Digit2` or `Digit3` (Shift changes `e.key`, so the physical code is read), else null. */
export function navMove(e: {
  code: string;
  shiftKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
}): { dir: 1 | -1; prime: 0 | 1 | 5 } | null {
  if ((e.code !== 'Digit2' && e.code !== 'Digit3') || e.altKey || e.metaKey) {
    return null;
  }
  const dir = e.code === 'Digit3' ? 1 : -1;
  if (e.shiftKey) {
    return { dir, prime: e.ctrlKey ? 5 : 1 };
  }
  return e.ctrlKey ? null : { dir, prime: 0 };
}

/** M8d meta ring: the settings (runtime only, kept by the page), their defaults and ranges, and the most dots drawn. */
export interface MetaSettings {
  /** The whole window in cents (+-half around the center). */
  spanC: number;
  oddCap: number;
  /** The angle (degrees) the window spreads over, centered on noon; the rest (the seam) is centered at 6 o'clock. */
  arc: number;
  /** How the dots are joined: not at all, in complexity order (one zigzag), or one thread per largest prime. */
  connect: MetaConnect;
  /** Faint circles at round complexity values. */
  rings: boolean;
  /** Radial spokes at round cent offsets. */
  cents: boolean;
  /** M9: the harmonic entropy curve as a thin line in a band outside the ring, at each cent offset's angle (runtime only, like the others). */
  entropy: boolean;
  /**
   * Where offset 0 sits: at noon, or at the true angle of the pitch the center interval would add (from the clicked note, in the
   * current direction) on the center ring (1/1 at noon). With Alt (below) the window mirrors, so with Span 1200 and Arc 360 every
   * dot sits at the true angle of the pitch it would add.
   */
  zero: MetaZero;
  /** The radius scale: linear in the complexity, its log, or even (square root of the count-like size). */
  scale: MetaScale;
  /** Prime filter (25 slots like the generator's, not linked to it): dots using a prime that is off are dropped. */
  mask: boolean[];
}
export type MetaConnect = 'off' | 'order' | 'prime' | 'parents';
export type MetaZero = 'noon' | 'landing';
export type MetaScale = 'linear' | 'log' | 'even';
export const META_DEFAULTS: MetaSettings = {
  spanC: 1200,
  oddCap: 123,
  arc: 360,
  connect: 'off',
  rings: true,
  cents: true,
  entropy: false,
  zero: 'landing',
  scale: 'even',
  mask: Array.from({ length: 25 }, () => true),
};
/** The two settings sets: the Near button (everything near the clicked note, 1/1) and Ctrl+click / typed Near (near that interval). */
export interface MetaSets {
  nearButton: MetaSettings;
  nearClick: MetaSettings;
}
export const META_SETS_DEFAULTS: MetaSets = {
  nearButton: { ...META_DEFAULTS, mask: [...META_DEFAULTS.mask] },
  nearClick: { ...META_DEFAULTS, spanC: 100, arc: 210, mask: [...META_DEFAULTS.mask] },
};
export type MetaContext = keyof MetaSets;
export const META_RANGES = {
  spanC: [4, 1200],
  oddCap: [3, 499],
  arc: [30, 360],
} as const;
export const META_MAX_DOTS = 3500;
/** The default arc (degrees); the rest of the circle (the seam, at 6 o'clock) stays empty. */
export const META_SWEEP = 300;

/** The largest prime of numerator and denominator together (2 when there is none, as for 1/1). */
export function largestPrime(text: string): number {
  const [n, d] = text.split('/').map(Number);
  let m = (n || 1) * (d || 1);
  let best = 2;
  for (let f = 2; f * f <= m; f += f === 2 ? 1 : 2) {
    while (m % f === 0) {
      best = Math.max(best, f);
      m /= f;
    }
  }
  return m > 1 ? Math.max(best, m) : best;
}
/** The labeled cents steps, and for each the finer step the unlabeled spokes use. */
export const CENTS_STEPS = [1, 2, 5, 10, 20, 50, 100] as const;
export const CENTS_FINE: Record<number, number> = {
  1: 0.5,
  2: 0.5,
  5: 1,
  10: 2,
  20: 5,
  50: 10,
  100: 20,
};
export const centsStep = (half: number): number =>
  CENTS_STEPS.find((s) => half / s <= 6) ?? CENTS_STEPS[CENTS_STEPS.length - 1];
/** The least gap (px) between two complexity rings. */
export const RING_GAP = 12;
/** A cents offset as text with a real minus sign: `+9.9 c`, `−7.7 c`. */
export const signedCents = (c: number, dp = 1): string =>
  `${c < 0 ? '−' : '+'}${Math.abs(c).toFixed(dp)} c`;
/** The meta ring's center: a ratio (a ring cell, or typed) or plain cents (typed). */
export interface MetaCenter {
  note: Note;
  text: string;
}

/** What the pointer or focus is on. */
export interface RelativeHover {
  ratio: RingRatio;
  dir: Direction;
}

/** The angle (degrees clockwise from the top) of cell `i` of a band of `n`: spread evenly in pitch order. */
export const spreadAngle = (i: number, n: number): number => ((i + 0.5) / n) * 360;

/** The ratio's true angle (degrees clockwise from the top, folded into one turn) for a repeat of `repC` cents. */
export const trueAngle = (cents: number, repC: number): number =>
  repC > 0 ? ((((cents / repC) * 360) % 360) + 360) % 360 : 0;

export const polar = (C: number, r: number, deg: number) => {
  const a = (deg * Math.PI) / 180;
  return { x: C + r * Math.sin(a), y: C - r * Math.cos(a) };
};

/** An annulus (ring-shaped band) as one path, filled even-odd. */
export const annulus = (C: number, ri: number, ro: number): string =>
  [ro, ri]
    .map((r) => `M${C - r} ${C}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`)
    .join('');

/** One cell of a band: the annular sector between two angles (degrees clockwise from the top). */
export const sectorPath = (C: number, ri: number, ro: number, a0: number, a1: number): string => {
  const o0 = polar(C, ro, a0);
  const o1 = polar(C, ro, a1);
  const i0 = polar(C, ri, a0);
  const i1 = polar(C, ri, a1);
  return `M${o0.x} ${o0.y}A${ro} ${ro} 0 0 1 ${o1.x} ${o1.y}L${i1.x} ${i1.y}A${ri} ${ri} 0 0 0 ${i0.x} ${i0.y}Z`;
};

export interface MenuLayout {
  /** Pixels per SVG unit of the inner ring before the uniform scale. */
  ppu: number;
  /** The inner radius of band 1 (outside the inner ring's labels), pixels at scale 1. */
  r0: number;
  /** The band widths' factor (1 down to `MIN_BAND_FACTOR`). */
  f: number;
  /** Each band's inner and outer radius, pixels at scale 1. */
  bands: [number, number][];
  /** The whole picture's half-size at scale 1, and the uniform scale that makes it fit (<= 1). */
  half: number;
  scale: number;
}

/**
 * The picture's geometry. `mainPpu`: the main ring's pixels per unit. The inner ring is `INNER_RATIO` times it, so the inner
 * ring's circle (diameter 2 * RING_R * ppu * scale) is `INNER_RATIO * scale` times the main ring's. `vbHalf` is half the inner
 * svg's drawing (its labels). `availR` is the largest radius the window allows. Bands narrow to fit, then `scale` shrinks all.
 */
export function layoutFor(mainPpu: number, vbHalf: number, availR: number): MenuLayout {
  const widthSum = MENU_BAND_WIDTHS.reduce((a, b) => a + b, 0);
  const gaps = MENU_GAP * MENU_BAND_WIDTHS.length;
  // the inner ring shrinks (down to MIN_INNER_RATIO of the main ring) so the bands keep PREF_BAND_FACTOR of their widths
  const ppuFit = (availR - gaps - 2 - widthSum * PREF_BAND_FACTOR - 2) / (vbHalf * 1.08);
  const ppu = Math.max(mainPpu * MIN_INNER_RATIO, Math.min(mainPpu * INNER_RATIO, ppuFit));
  const r0 = vbHalf * ppu * 1.08 + 2;
  const fixed = r0 + gaps + 2;
  const f = Math.max(MIN_BAND_FACTOR, Math.min(1, (availR - fixed) / widthSum));
  const bands: [number, number][] = [];
  let ri = r0 + MENU_GAP;
  for (const w of MENU_BAND_WIDTHS) {
    const ro = ri + w * f;
    bands.push([ri, ro]);
    ri = ro + MENU_GAP;
  }
  const half = bands[bands.length - 1][1] + 2;
  return { ppu, r0, f, bands, half, scale: Math.min(1, availR / half) };
}

export type BandMode = 'from' | 'fixed';
export type RelativeMode = 'rings' | 'monzo';

/** One meta dot: its ratio, offset from the center, complexity, largest prime, and whether it is the center itself. */
export interface MetaDot {
  ratio: RingRatio;
  offsetC: number;
  v: number;
  prime: number;
  isCenter: boolean;
}

/** The complexity range of the dots (the radius scale). */
export function metaRange(dots: readonly MetaDot[]): { lo: number; hi: number } {
  let lo = Infinity;
  let hi = -Infinity;
  for (const d of dots) {
    lo = Math.min(lo, d.v);
    hi = Math.max(hi, d.v);
  }
  return dots.length ? { lo, hi } : { lo: 0, hi: 0 };
}

/** The radius transform, one function for the dots, the highlight and the complexity rings (see `radiusScaleValue`). */
export const metaScaleValue = radiusScaleValue;

/** The radius of a complexity value between the transformed lo and hi. */
export function metaRadius(
  g: {
    rMin: number;
    rMax: number;
    lo: number;
    hi: number;
    measure: RelRadius;
    scale: MetaScale;
    floor?: number;
  },
  v: number
): number {
  if (g.floor !== undefined && g.floor > g.lo && g.floor < g.hi) {
    // F10: the Entropy dip (values below the Fixed bounds) takes the inner RADIUS_DIP_SHARE; the main scale starts at the floor
    const f = (x: number) => metaScaleValue(g.measure, g.scale, x);
    const rFloor = g.rMin + (g.rMax - g.rMin) * RADIUS_DIP_SHARE;
    return v < g.floor
      ? g.rMin + ((rFloor - g.rMin) * (f(v) - f(g.lo))) / (f(g.floor) - f(g.lo) || 1)
      : rFloor + ((g.rMax - rFloor) * (f(v) - f(g.floor))) / (f(g.hi) - f(g.floor) || 1);
  }
  const f0 = metaScaleValue(g.measure, g.scale, g.lo);
  const f1 = metaScaleValue(g.measure, g.scale, g.hi);
  return (
    g.rMin + ((g.rMax - g.rMin) * (metaScaleValue(g.measure, g.scale, v) - f0)) / (f1 - f0 || 1)
  );
}

export interface MetaGeometry {
  /** The radius metric (the Near Radius channel; the name is kept from the old measure toggle). */
  measure: RelRadius;
  /** The entropy curve's exact values (Radius Entropy only). */
  he?: EntropySource | null;
  /** M9d: Landing measure: a step's landing from 1/1 (null or absent: the radius measures the step itself). */
  measureOf?: ((n: Note) => Note) | null;
  scale: MetaScale;
  C: number;
  rMin: number;
  rMax: number;
  lo: number;
  hi: number;
  /** Entropy radius: where the main scale starts (the dip below it takes the inner share, see `radiusFloor`). */
  floor?: number;
  zero: number;
  sign: 1 | -1;
  arc: number;
  spanC: number;
}

/** Where a dot sits: shared by the memoized layer and the hover highlight so they always agree. */
export function metaDotPos(g: MetaGeometry, d: { v: number; offsetC: number }) {
  const r = Math.max(0, metaRadius(g, d.v));
  return polar(g.C, r, g.zero + (g.sign * d.offsetC * g.arc) / g.spanC);
}

/** A ratio folded into [1, 2) in lowest terms. */
function foldFrac(n: number, d: number): [number, number] {
  let a = n;
  let b = d;
  while (a >= 2 * b) {
    b *= 2;
  }
  while (a < b) {
    a *= 2;
  }
  const gcd = (x: number, y: number): number => (y === 0 ? x : gcd(y, x % y));
  const k = gcd(a, b);
  return [a / k, b / k];
}
const oddPart = (v: number): number => {
  let m = v;
  while (m % 2 === 0) {
    m /= 2;
  }
  return m;
};
const wrap1200 = (x: number): number => ((x % 1200) + 1200) % 1200;

export interface MetaParentLinks {
  segments: { key: string; x1: number; y1: number; x2: number; y2: number; dashed: boolean }[];
  ghosts: { key: string; x: number; y: number }[];
}

/**
 * Connect: Parents. Every Stern-Brocot edge on the ancestry of the dot `hoverText` (p/q), each end placed exactly as a dot of that
 * ratio is (folded into one octave, offset from the center `centerC`, `metaDotPos`). An end is inside the window when its offset is
 * within the span (so within the arc) and its radius within `rMax`. An edge with one end outside is cut where it leaves the arc or
 * the outer ring; one with both ends outside is dropped. An inside end that is no drawn dot (prime off, over the ceiling, past the
 * cap, or 1/1 when it is not the center) gets a ghost, and every edge to it is dashed.
 */
export function metaParentLinks(
  g: MetaGeometry,
  centerC: number,
  dots: readonly MetaDot[],
  hoverText: string
): MetaParentLinks {
  const [pn, pd] = hoverText.split('/').map(Number);
  const edges = sternBrocotBranches(pn, pd);
  const dotTexts = new Set(dots.map((d) => d.ratio.text));
  const t = wrap1200(centerC);
  const half = g.spanC / 2;
  interface PNode {
    x: number;
    y: number;
    inside: boolean;
    isDot: boolean;
    key: string;
  }
  const nodes = new Map<string, PNode>();
  const nodeOf = (n: number, d: number): PNode => {
    const [fn, fd] = foldFrac(n, d);
    const key = `${fn}/${fd}`;
    let node = nodes.get(key);
    if (!node) {
      const offsetC = wrap1200(1200 * Math.log2(n / d) - t + 600) - 600;
      const step = ratioNote(fn, fd);
      const v = g.measureOf
        ? (metricValue(g.measure, g.measureOf(step), g.he) ?? 0)
        : radiusValue(
            g.measure,
            {
              note: step,
              odd: Math.max(oddPart(fn), oddPart(fd)),
              tenney: Math.log2(fn * fd),
            },
            g.he
          );
      const p = metaDotPos(g, { v, offsetC });
      const r = Math.hypot(p.x - g.C, p.y - g.C);
      node = {
        x: p.x,
        y: p.y,
        key,
        inside: Math.abs(offsetC) <= half + 1e-9 && r <= g.rMax + 0.5,
        isDot: dotTexts.has(key),
      };
      nodes.set(key, node);
    }
    return node;
  };
  const insideAt = (x: number, y: number): boolean => {
    const dx = x - g.C;
    const dy = y - g.C;
    if (Math.hypot(dx, dy) > g.rMax + 0.5) {
      return false;
    }
    if (g.arc >= 360) {
      return true;
    }
    const ang = (Math.atan2(dx, -dy) * 180) / Math.PI;
    const delta = ((((ang - g.zero + 180) % 360) + 360) % 360) - 180;
    return Math.abs(delta) <= g.arc / 2 + 1e-6;
  };
  const segments: MetaParentLinks['segments'] = [];
  const used = new Set<string>();
  const seen = new Set<string>();
  for (const e of edges) {
    const a = nodeOf(e.from.n, e.from.d);
    const b = nodeOf(e.to.n, e.to.d);
    const pair = a.key < b.key ? `${a.key}-${b.key}` : `${b.key}-${a.key}`;
    if (a.key === b.key || seen.has(pair) || (!a.inside && !b.inside)) {
      continue;
    }
    seen.add(pair);
    if (a.inside && b.inside) {
      const dashed = !a.isDot || !b.isDot;
      segments.push({ key: pair, x1: a.x, y1: a.y, x2: b.x, y2: b.y, dashed });
      used.add(a.key);
      used.add(b.key);
      continue;
    }
    // one end inside: from it toward the other, stopping at the window's edge
    const [i, o] = a.inside ? [a, b] : [b, a];
    const STEPS = 48;
    let lastIn = 0;
    let firstOut = -1;
    for (let k = 1; k <= STEPS; k++) {
      const u = k / STEPS;
      if (insideAt(i.x + (o.x - i.x) * u, i.y + (o.y - i.y) * u)) {
        lastIn = u;
      } else {
        firstOut = u;
        break;
      }
    }
    if (firstOut >= 0) {
      let u0 = lastIn;
      let u1 = firstOut;
      for (let k = 0; k < 16; k++) {
        const mid = (u0 + u1) / 2;
        if (insideAt(i.x + (o.x - i.x) * mid, i.y + (o.y - i.y) * mid)) {
          u0 = mid;
        } else {
          u1 = mid;
        }
      }
      lastIn = u0;
    }
    segments.push({
      key: pair,
      x1: i.x,
      y1: i.y,
      x2: i.x + (o.x - i.x) * lastIn,
      y2: i.y + (o.y - i.y) * lastIn,
      dashed: !i.isDot,
    });
    used.add(i.key);
  }
  const ghosts = [...used]
    .map((k) => nodes.get(k))
    .filter((n): n is PNode => !!n && !n.isDot)
    .map((n) => ({ key: n.key, x: n.x, y: n.y }));
  return { segments, ghosts };
}

/** The entropy curve's band outside the ring (SVG units): its gap from the outermost dot radius and its height (inside the bands' 16 px margin). */
export const HE_BAND_GAP = 3;
export const HE_BAND_H = 11;
/** Points of the entropy polyline across the span. */
export const HE_POINTS = 240;
