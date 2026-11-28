import { memo, useMemo } from 'react';
import { heCurveAt, heRange, type Note, type RingRatio } from '../../../lib/harmonic-field';
import {
  measuredCents,
  primeColor,
  type EntropySource,
  type IntervalTint,
  type RelRadius,
} from '../state/intervalColor';
import { radiusRingLabel, radiusRingValues } from '../state/nearRadius';
import {
  CENTS_FINE,
  HE_BAND_GAP,
  HE_BAND_H,
  HE_POINTS,
  MENU_GAP,
  RADIAL_BELOW_ARC_PX,
  RING_GAP,
  annulus,
  centsStep,
  metaDotPos,
  metaParentLinks,
  metaRadius,
  polar,
  sectorPath,
  spreadAngle,
  trueAngle,
  type MetaCenter,
  type MetaDot,
  type MetaGeometry,
  type MetaSettings,
} from './relativeMenuMath';
import classes from './relativeMenu.module.css';

export interface MetaLayerProps {
  C: number;
  bands: readonly (readonly [number, number])[];
  rMin: number;
  rMax: number;
  lo: number;
  hi: number;
  /** Entropy radius: where the main scale starts (see `radiusFloor`). */
  floor?: number;
  zero: number;
  sign: 1 | -1;
  mSet: MetaSettings;
  /** The radius metric drawn (Near's Radius channel) and, for Entropy, its curve's exact values. */
  radius: RelRadius;
  he: EntropySource | null;
  meta: MetaCenter;
  dots: readonly MetaDot[];
  onDotEnter: (ratio: RingRatio, altKey?: boolean) => void;
  onDotLeave: () => void;
  onDotClick: (ratio: RingRatio, altKey: boolean) => void;
  onDotKey: (
    ratio: RingRatio,
    e: { key: string; altKey: boolean; preventDefault: () => void }
  ) => void;
  onSurfaceClick: (ctrlKey: boolean) => void;
  /** Connect: Parents only: the ratio text of the hovered dot (null: none, and always null in the other connect modes). */
  hoverText: string | null;
  /** M8o: each dot's tint from the picker's Color menu (null: Color Off, the dots keep the plain look). */
  dotTints: ReadonlyMap<RingRatio, IntervalTint> | null;
  /** M9: the harmonic entropy curve to draw around the ring (null: not drawn). */
  heCurve: Float64Array | null;
  /** M9d: what the dots' measures read (null: the plain step above). */
  measureOf: ((n: Note) => Note) | null;
  /** The entropy curve is drawn at the cents the dots measure (`measuredCents`): Landing, Alt below (Colors follow Alt), source cents. */
  curveLanding: boolean;
  curveBelow: boolean;
  fromC: number;
}

/**
 * The meta ring's whole drawing (surface, guides, threads, dots with hit circles). Memoized with stable props and callbacks, so a
 * hover (which only changes the parent's `cell`) never re-renders it; the hovered highlight is one circle drawn above it.
 */
export const MetaLayer = memo(function MetaLayer({
  C,
  bands,
  rMin,
  rMax,
  lo,
  hi,
  floor,
  zero,
  sign,
  mSet,
  radius,
  he,
  meta,
  dots,
  onDotEnter,
  onDotLeave,
  onDotClick,
  onDotKey,
  onSurfaceClick,
  hoverText,
  dotTints,
  heCurve,
  measureOf,
  curveLanding,
  curveBelow,
  fromC,
}: MetaLayerProps) {
  const arc = mSet.arc;
  const geo: MetaGeometry = {
    measure: radius,
    he,
    measureOf,
    scale: mSet.scale,
    C,
    rMin,
    rMax,
    lo,
    hi,
    floor,
    zero,
    sign,
    arc,
    spanC: mSet.spanC,
  };
  const metaAngle = (offsetC: number) => zero + (sign * offsetC * arc) / mSet.spanC;
  const radiusOf = (v: number) => metaRadius(geo, v);
  const metaPos = (d: { v: number; offsetC: number }) => metaDotPos(geo, d);
  const pts = (list: readonly MetaDot[]) =>
    list
      .map((d) => metaPos(d))
      .map((p) => `${p.x},${p.y}`)
      .join(' ');
  const metaLine = useMemo(
    () => pts(dots),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- pts reads geo fields listed here
    [dots, C, rMin, rMax, lo, hi, floor, zero, sign, arc, mSet.spanC, radius, mSet.scale]
  );
  // M9: the entropy curve as a radial polyline: the pitch at offset o is the center interval plus o, drawn at the dots' own angle for
  // o; low entropy (consonant) sits nearest the ring; with a smaller Span only that arc is drawn
  const hePoints = useMemo(() => {
    if (!heCurve) {
      return null;
    }
    const { min, max } = heRange(heCurve);
    const out: string[] = [];
    for (let i = 0; i <= HE_POINTS; i++) {
      const o = -mSet.spanC / 2 + (mSet.spanC * i) / HE_POINTS;
      const t =
        max > min
          ? (heCurveAt(heCurve, measuredCents(meta.note.c + o, fromC, curveLanding, curveBelow)) -
              min) /
            (max - min)
          : 0;
      const p = polar(C, rMax + HE_BAND_GAP + HE_BAND_H * t, metaAngle(o));
      out.push(`${p.x.toFixed(1)},${p.y.toFixed(1)}`);
    }
    return out.join(' ');
    // eslint-disable-next-line react-hooks/exhaustive-deps -- metaAngle reads zero, sign, arc, mSet.spanC
  }, [heCurve, C, rMax, zero, sign, arc, mSet.spanC, meta.note.c, curveLanding, curveBelow, fromC]);
  // one thread per largest prime (groups of two or more, in complexity order)
  const threads = useMemo(() => {
    const byPrime = new Map<number, MetaDot[]>();
    for (const d of dots) {
      const g = byPrime.get(d.prime);
      if (g) {
        g.push(d);
      } else {
        byPrime.set(d.prime, [d]);
      }
    }
    return [...byPrime.entries()].filter(([, g]) => g.length > 1).sort(([a], [b]) => a - b);
  }, [dots]);
  // Connect: Parents: the hovered dot's whole Stern-Brocot ancestry (nothing is drawn without a hover)
  const parentLinks = useMemo(
    () =>
      mSet.connect === 'parents' && hoverText
        ? metaParentLinks(geo, meta.note.c, dots, hoverText)
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps -- geo is rebuilt each render; its fields are listed
    [
      mSet.connect,
      hoverText,
      dots,
      C,
      rMin,
      rMax,
      lo,
      hi,
      floor,
      zero,
      sign,
      arc,
      mSet.spanC,
      radius,
      he,
      mSet.scale,
      meta.note.c,
      measureOf,
    ]
  );
  const seamHalf = Number((mSet.spanC / 2).toFixed(2));
  const closed = arc >= 330;
  const seamGap = closed ? 0 : 14;
  const seamEdge = (s: -1 | 1) => metaAngle((s * mSet.spanC) / 2) + s * sign * seamGap;
  const seamL = polar(C, (rMin + rMax) / 2, closed ? zero + 180 : seamEdge(-1));
  const seamR = polar(C, (rMin + rMax) / 2, seamEdge(1));
  // guides: complexity rings (round values inside the drawn range) and cents spokes
  const ringValues: number[] = [];
  if (mSet.rings && dots.length) {
    // the rings label the main scale only: the dip below `floor` is drawn without rings, inward of the innermost labeled one
    const candidates = radiusRingValues(radius, floor ?? lo, hi);
    // thin by distance on the drawn radius (the transform crowds one end): from the outside in, keep a ring only when it
    // sits at least RING_GAP px inside the last kept one
    let lastR = Infinity;
    for (let i = candidates.length - 1; i >= 0; i--) {
      const r = radiusOf(candidates[i]);
      if (lastR - r >= RING_GAP) {
        ringValues.push(candidates[i]);
        lastR = r;
      }
    }
    ringValues.reverse();
  }
  const ringLabel = (v: number) => radiusRingLabel(radius, v);
  const arcPath = (r: number) => {
    const a0 = zero - arc / 2;
    const a1 = zero + arc / 2;
    const p0 = polar(C, r, a0);
    const pm = polar(C, r, zero);
    const p1 = polar(C, r, a1);
    return `M${p0.x} ${p0.y}A${r} ${r} 0 0 1 ${pm.x} ${pm.y}A${r} ${r} 0 0 1 ${p1.x} ${p1.y}`;
  };
  const halfC = mSet.spanC / 2;
  const labStep = centsStep(halfC);
  const spokes: { c: number; labeled: boolean }[] = [];
  if (mSet.cents) {
    for (let k = 1; k * labStep <= halfC + 1e-9; k++) {
      spokes.push({ c: k * labStep, labeled: true }, { c: -k * labStep, labeled: true });
    }
    const fine = CENTS_FINE[labStep];
    const px = (rMax * ((arc * Math.PI) / 180) * fine) / mSet.spanC;
    if (px >= 6) {
      for (let k = 1; k * fine <= halfC + 1e-9; k++) {
        const c = Math.round(k * fine * 100) / 100;
        if (Math.abs(c / labStep - Math.round(c / labStep)) > 1e-6) {
          spokes.push({ c, labeled: false }, { c: -c, labeled: false });
        }
      }
    }
  }
  const centsText = (c: number) => `${c < 0 ? '−' : '+'}${Math.abs(c)} c`;
  const dotFill = (d: { ratio: RingRatio }) => {
    const t = dotTints?.get(d.ratio);
    return t ? { fill: t.mark } : undefined;
  };
  return (
    <g data-testid="relative-meta" className={classes.metaOverlay}>
      {/* catches the pointer over the bands (they are dimmed): a Ctrl+click on empty space closes the meta ring */}
      <path
        className={classes.metaHit}
        d={annulus(C, bands[0][0] - MENU_GAP, bands[bands.length - 1][1] + 2)}
        fillRule="evenodd"
        onClick={(e) => {
          e.stopPropagation();
          onSurfaceClick(e.ctrlKey);
        }}
      />
      <line
        className={classes.metaGuide}
        x1={polar(C, rMin - 6, zero).x}
        y1={polar(C, rMin - 6, zero).y}
        x2={polar(C, rMax + 2, zero).x}
        y2={polar(C, rMax + 2, zero).y}
      />
      {(closed ? [zero + 180] : [zero - arc / 2, zero + arc / 2]).map((a) => (
        <line
          key={a}
          className={classes.metaGuide}
          x1={polar(C, rMin - 6, a).x}
          y1={polar(C, rMin - 6, a).y}
          x2={polar(C, rMax + 2, a).x}
          y2={polar(C, rMax + 2, a).y}
        />
      ))}
      {ringValues.map((v) => (
        <g key={`ring${v}`}>
          <path className={classes.metaRing} d={arcPath(radiusOf(v))} />
          <text
            className={classes.metaGuideLabel}
            x={polar(C, radiusOf(v), zero).x + 3}
            y={polar(C, radiusOf(v), zero).y - 1}
            textAnchor="start"
            dominantBaseline="auto"
          >
            {ringLabel(v)}
          </text>
        </g>
      ))}
      {spokes.map((s) => {
        const a = metaAngle(s.c);
        const p0 = polar(C, rMin - 6, a);
        const p1 = polar(C, rMax + 2, a);
        const t = polar(C, rMax + 10, a);
        return (
          <g key={`sp${s.c}`}>
            <line
              className={s.labeled ? classes.metaSpoke : classes.metaSpokeFine}
              x1={p0.x}
              y1={p0.y}
              x2={p1.x}
              y2={p1.y}
            />
            {s.labeled && (
              <text
                className={classes.metaGuideLabel}
                x={t.x}
                y={t.y}
                textAnchor="middle"
                dominantBaseline="central"
              >
                {centsText(s.c)}
              </text>
            )}
          </g>
        );
      })}
      {hePoints && (
        <polyline
          className={classes.metaHe}
          data-testid="relative-meta-entropy"
          points={hePoints}
          vectorEffect="non-scaling-stroke"
        />
      )}
      {mSet.cents && (
        <text
          className={classes.metaGuideLabel}
          x={polar(C, rMax + 10, zero).x}
          y={polar(C, rMax + 10, zero).y}
          textAnchor="middle"
          dominantBaseline="central"
        >
          0
        </text>
      )}
      <text
        className={classes.tag}
        x={seamL.x}
        y={seamL.y}
        textAnchor="middle"
        dominantBaseline="central"
      >
        {closed ? `±${seamHalf} c` : `−${seamHalf} c`}
      </text>
      {!closed && (
        <text
          className={classes.tag}
          x={seamR.x}
          y={seamR.y}
          textAnchor="middle"
          dominantBaseline="central"
        >
          +{seamHalf} c
        </text>
      )}
      {!meta.note.m && (
        <line
          className={classes.metaCenterTick}
          x1={polar(C, rMin - 8, zero).x}
          y1={polar(C, rMin - 8, zero).y}
          x2={polar(C, rMin + 8, zero).x}
          y2={polar(C, rMin + 8, zero).y}
        />
      )}
      {mSet.connect === 'order' && dots.length > 1 && (
        <polyline className={classes.metaLine} points={metaLine} />
      )}
      {mSet.connect === 'prime' &&
        threads.map(([p, g]) => (
          <polyline
            key={`th${p}`}
            className={classes.metaLine}
            style={{ stroke: primeColor(p) }}
            points={pts(g)}
          />
        ))}
      {parentLinks && (
        <g data-testid="relative-meta-parents">
          {parentLinks.segments.map((sg) => (
            <line
              key={sg.key}
              className={
                sg.dashed ? `${classes.metaParent} ${classes.metaParentDashed}` : classes.metaParent
              }
              x1={sg.x1}
              y1={sg.y1}
              x2={sg.x2}
              y2={sg.y2}
            />
          ))}
          {parentLinks.ghosts.map((gh) => (
            <circle key={gh.key} className={classes.metaGhost} cx={gh.x} cy={gh.y} r={2.6} />
          ))}
        </g>
      )}
      {dots.map((d) => {
        const p = metaPos(d);
        const ratio = d.ratio;
        return (
          <g key={ratio.text} className={classes.metaDotG}>
            <circle
              className={d.isCenter ? classes.metaCenter : classes.metaDot}
              cx={p.x}
              cy={p.y}
              r={d.isCenter ? 5 : 2.6}
              style={d.isCenter ? undefined : dotFill(d)}
            />
            <circle
              className={classes.metaDotHit}
              cx={p.x}
              cy={p.y}
              r={6}
              data-testid="relative-meta-dot"
              data-ratio={ratio.text}
              role="button"
              tabIndex={-1}
              aria-label={`${ratio.text} near ${meta.text}`}
              onMouseEnter={(e) => onDotEnter(ratio, e.altKey)}
              onMouseLeave={onDotLeave}
              onFocus={() => onDotEnter(ratio)}
              onBlur={onDotLeave}
              onClick={(e) => {
                e.stopPropagation();
                onDotClick(ratio, e.altKey);
              }}
              onKeyDown={(e) => onDotKey(ratio, e)}
            />
          </g>
        );
      })}
    </g>
  );
});

/** The band cells' event handlers, kept stable across hovers (they read the latest state through a ref). */
export interface CellHandlers {
  enter: (ratio: RingRatio, altKey: boolean) => void;
  leave: () => void;
  focus: (ratio: RingRatio) => void;
  click: (
    ratio: RingRatio,
    e: { altKey: boolean; ctrlKey: boolean; stopPropagation: () => void }
  ) => void;
  key: (ratio: RingRatio, e: { key: string; altKey: boolean; preventDefault: () => void }) => void;
}

/**
 * Every ratio cell of the bands (tick, label, click target). Memoized: a hover changes none of these props, so the several hundred
 * cells are not rebuilt on every pointer move (the hovered cell's tint is one separate path drawn by the modal on top).
 */
export const BandCells = memo(function BandCells({
  rings,
  bands,
  C,
  rot,
  scale,
  repC,
  on,
  tints,
}: {
  rings: RingRatio[][];
  bands: [number, number][];
  C: number;
  rot: number;
  scale: number;
  repC: number;
  on: CellHandlers;
  tints: ReadonlyMap<RingRatio, IntervalTint> | null;
}) {
  return (
    <>
      {rings.map((band, b) =>
        band.map((ratio, i) => {
          const [ri, ro] = bands[b];
          const mid = (ri + ro) / 2;
          const ang = spreadAngle(i, band.length) + rot;
          const p = polar(C, mid, ang);
          const t0 = polar(C, ri + 1, trueAngle(ratio.note.c, repC) + rot);
          const t1 = polar(C, ri + 5, trueAngle(ratio.note.c, repC) + rot);
          // horizontal text needs room along the arc: crowded bands write along the radius instead
          const radial = (2 * Math.PI * mid * scale) / band.length < RADIAL_BELOW_ARC_PX;
          const flip = ((ang % 360) + 360) % 360 > 180;
          const tint = tints?.get(ratio);
          const tintText = tint ? { fill: tint.text } : undefined;
          // the cell's whole annular sector is ONE button (the direction comes from Alt)
          const sector = sectorPath(
            C,
            ri,
            ro,
            (i / band.length) * 360 + rot,
            ((i + 1) / band.length) * 360 + rot
          );
          return (
            <g key={`${b}-${ratio.text}`} className={classes.btn} data-band={b + 1}>
              <title>{ratio.text}</title>
              <line className={classes.tick} x1={t0.x} y1={t0.y} x2={t1.x} y2={t1.y} />
              <text
                className={radial ? classes.labelSmall : classes.label}
                x={0}
                y={0}
                textAnchor="middle"
                dominantBaseline="central"
                transform={`translate(${p.x} ${p.y})${radial ? ` rotate(${flip ? ang + 90 : ang - 90})` : ''}`}
                style={tintText}
              >
                {ratio.text}
              </text>
              <path
                className={classes.half}
                d={sector}
                data-testid="relative-half"
                data-ratio={ratio.text}
                role="button"
                tabIndex={0}
                aria-label={`${ratio.text} from the source note (hold Alt for below)`}
                onMouseEnter={(e) => on.enter(ratio, e.altKey)}
                onMouseLeave={on.leave}
                onFocus={() => on.focus(ratio)}
                onBlur={on.leave}
                // Alt+click adds below; the click stops here so nothing behind it (the page's Alt+click pin) sees it
                onClick={(e) => on.click(ratio, e)}
                onKeyDown={(e) => on.key(ratio, e)}
              />
            </g>
          );
        })
      )}
    </>
  );
});

/** M8o: the tinted fill of every ring cell (its whole annular sector), under the dividers and labels; memoized like `BandCells`. */
export const CellTints = memo(function CellTints({
  rings,
  bands,
  C,
  rot,
  tints,
}: {
  rings: RingRatio[][];
  bands: [number, number][];
  C: number;
  rot: number;
  tints: ReadonlyMap<RingRatio, IntervalTint>;
}) {
  return (
    <>
      {rings.map((band, b) =>
        band.map((ratio, i) => {
          const t = tints.get(ratio);
          if (!t) {
            return null;
          }
          const [ri, ro] = bands[b];
          return (
            <path
              key={`t${b}-${ratio.text}`}
              className={classes.cellTint}
              d={sectorPath(
                C,
                ri,
                ro,
                (i / band.length) * 360 + rot,
                ((i + 1) / band.length) * 360 + rot
              )}
              style={{ fill: t.fill, stroke: t.border }}
              data-testid="relative-cell-tint"
              data-ratio={ratio.text}
            />
          );
        })
      )}
    </>
  );
});
