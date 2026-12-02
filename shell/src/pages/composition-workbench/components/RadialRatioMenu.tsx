import { useEffect, useMemo, useRef, type WheelEvent as ReactWheelEvent } from 'react';
import { mod, type Direction, type Note } from '../../../lib/harmonic-field';
import type { Pitch } from '../../../lib/pitch-output/pitch';
import {
  RADIAL_BAR_HEIGHT,
  RADIAL_BAR_WIDTH,
  RADIAL_DEADZONE_PX,
  RADIAL_HUB_R,
  annulusPath,
  clampRadialCenter,
  computeRadialGeometry,
  computeUnfoldedLanding,
  parseRadialTypedInput,
  polarPoint,
  radialLabelSpec,
  ringGroupsFor,
  sectorPath,
  stepWheelAccumulator,
  type RadialNoteBox,
  type RadialOffsetHit,
  type RadialViewport,
} from '../radialRatioModel';
import classes from './RadialRatioMenu.module.css';

export interface RadialRatioMenuProps {
  pinned: boolean;
  flicking: boolean;
  anchorPitch: Pitch;
  anchorLabel: string;
  anchorBox: RadialNoteBox | null;
  viewport: RadialViewport;
  center: { cx: number; cy: number };
  direction: Direction;
  ringStart: number;
  keepLimit: boolean;
  anchorAsUnison: boolean;
  hover: RadialOffsetHit | null;
  flickOffset: { dx: number; dy: number } | null;
  typedRaw: string;
  onHoverChange(hover: RadialOffsetHit | null): void;
  onDirectionToggle(): void;
  onKeepLimitToggle(): void;
  onAnchorAsUnisonToggle(): void;
  onRingStartStep(delta: number, prime?: boolean): void;
  onCenterChange(center: { cx: number; cy: number }): void;
  onTypedRawChange(raw: string): void;
  onCommitStep(step: Note, keepOpen: boolean): void;
  onClose(): void;
}

export function RadialRatioMenu({
  pinned,
  flicking,
  anchorPitch,
  anchorLabel,
  anchorBox,
  viewport,
  center,
  direction,
  ringStart,
  keepLimit,
  anchorAsUnison,
  hover,
  flickOffset,
  typedRaw,
  onHoverChange,
  onDirectionToggle,
  onKeepLimitToggle,
  onAnchorAsUnisonToggle,
  onRingStartStep,
  onCenterChange,
  onTypedRawChange,
  onCommitStep,
  onClose,
}: RadialRatioMenuProps) {
  const wheelAccumRef = useRef(0);
  const hubDragRef = useRef<{
    startX: number;
    startY: number;
    origCx: number;
    origCy: number;
    moved: boolean;
  } | null>(null);

  const geo = useMemo(() => computeRadialGeometry(viewport), [viewport]);
  const groups = useMemo(() => ringGroupsFor(ringStart, geo.ringCount), [ringStart, geo.ringCount]);
  const scaledOuterR = geo.outerR * geo.scale;
  const clamped = useMemo(
    () => clampRadialCenter(center.cx, center.cy, viewport, scaledOuterR),
    [center.cx, center.cy, viewport, scaledOuterR]
  );

  const parsedTyped = useMemo(() => parseRadialTypedInput(typedRaw), [typedRaw]);
  const activeStep = hover?.ratio.note ?? (parsedTyped.status === 'ok' ? parsedTyped.note : null);
  const landing = useMemo(
    () =>
      activeStep
        ? computeUnfoldedLanding(anchorPitch, activeStep, direction, { anchorAsUnison })
        : null,
    [activeStep, anchorPitch, direction, anchorAsUnison]
  );

  useEffect(() => {
    const onMove = (event: PointerEvent) => {
      const drag = hubDragRef.current;
      if (!drag) {
        return;
      }
      const dx = event.clientX - drag.startX;
      const dy = event.clientY - drag.startY;
      if (Math.hypot(dx, dy) > 4) {
        drag.moved = true;
      }
      if (drag.moved) {
        onCenterChange(
          clampRadialCenter(drag.origCx + dx, drag.origCy + dy, viewport, scaledOuterR)
        );
      }
    };
    const onUp = () => {
      const drag = hubDragRef.current;
      if (!drag) {
        return;
      }
      hubDragRef.current = null;
      if (!drag.moved) {
        onClose();
      }
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [onCenterChange, onClose, scaledOuterR, viewport]);

  const handleWheel = (event: ReactWheelEvent) => {
    event.preventDefault();
    event.stopPropagation();
    const stepped = stepWheelAccumulator(wheelAccumRef.current, event.deltaY);
    wheelAccumRef.current = stepped.accum;
    if (stepped.steps !== 0) {
      onRingStartStep(stepped.steps, event.shiftKey);
    }
  };

  const commitTyped = () => {
    if (parsedTyped.status === 'ok') {
      onCommitStep(parsedTyped.note, true);
      onTypedRawChange('');
    }
  };

  const C = geo.center;
  const barWidth = Math.min(RADIAL_BAR_WIDTH, Math.max(220, viewport.width - 16));
  const barLeft = Math.min(
    Math.max(8, clamped.cx - barWidth / 2),
    Math.max(8, viewport.width - barWidth - 8)
  );
  const barTop = Math.max(6, clamped.cy - scaledOuterR - RADIAL_BAR_HEIGHT - 4);
  const anchorDotPt = polarPoint(C, RADIAL_HUB_R - 6, 0);
  const clockPt = landing ? polarPoint(C, RADIAL_HUB_R - 6, landing.clockDegrees) : null;
  const deadzoneSvgR = RADIAL_DEADZONE_PX / (geo.scale > 0 ? geo.scale : 1);

  return (
    <div
      className={classes.overlay}
      data-testid="radial-ratio-menu"
      data-radial-menu=""
      data-dir={direction}
      data-pinned={pinned ? 'true' : 'false'}
      data-ring-start={ringStart}
      data-anchor-unison={anchorAsUnison ? 'true' : 'false'}
      onWheel={handleWheel}
    >
      {anchorBox && (
        <svg className={classes.leaderSvg} aria-hidden="true">
          <line
            className={classes.leaderLine}
            x1={anchorBox.left + anchorBox.width / 2}
            y1={anchorBox.top + anchorBox.height / 2}
            x2={clamped.cx}
            y2={clamped.cy}
          />
          <circle
            className={classes.leaderAnchor}
            cx={anchorBox.left + anchorBox.width / 2}
            cy={anchorBox.top + anchorBox.height / 2}
            r={3.5}
          />
        </svg>
      )}

      <div
        className={classes.bar}
        style={{ left: barLeft, top: barTop, width: barWidth }}
        onPointerDown={(event) => event.stopPropagation()}
      >
        <div className={classes.barRow}>
          <span className={classes.anchorPill} data-testid="radial-anchor-pill">
            {anchorAsUnison ? `From 1/1 (${anchorLabel})` : `From ${anchorLabel}`}
          </span>
          <button
            type="button"
            className={classes.dirButton}
            data-testid="radial-dir-toggle"
            data-dir={direction}
            aria-label={direction === 'above' ? 'Direction: Above' : 'Direction: Below'}
            title="Toggle Above / Below (Alt)"
            onClick={onDirectionToggle}
          >
            {direction === 'above' ? '▲' : '▼'}
          </button>
          <input
            type="text"
            className={classes.input}
            data-testid="radial-ratio-input"
            aria-label="Ratio or cents"
            placeholder="ratio 7/6 or 350c"
            value={typedRaw}
            data-invalid={parsedTyped.status === 'invalid' ? 'true' : undefined}
            // Enter adds a step and typing continues (W-148; human: "keep"): the shared rule must not blur it.
            data-keep-focus-on-enter
            onChange={(event) => onTypedRawChange(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                event.stopPropagation();
                commitTyped();
                return;
              }
              if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                onClose();
                return;
              }
              event.stopPropagation();
            }}
          />
          <button
            type="button"
            className={classes.addButton}
            disabled={parsedTyped.status !== 'ok'}
            onClick={commitTyped}
          >
            Add
          </button>
          <button
            type="button"
            className={classes.closeButton}
            aria-label="Close radial ratio menu"
            title="Close (Esc)"
            onClick={onClose}
          >
            ×
          </button>
        </div>
        <div className={classes.barOptions}>
          <div style={{ display: 'flex', gap: '0.25rem' }}>
            <button
              type="button"
              className={classes.optionToggle}
              aria-pressed={keepLimit}
              title="Keep odd-limit ring position when closing and reopening"
              onClick={onKeepLimitToggle}
            >
              Keep limit
            </button>
            <button
              type="button"
              className={classes.optionToggle}
              aria-pressed={anchorAsUnison}
              title="Project hub clock angle and relative readout from the clicked pitch as 1/1"
              onClick={onAnchorAsUnisonToggle}
            >
              Anchor as 1/1
            </button>
          </div>
          <span className={classes.barHint}>Shift+Wheel: primes</span>
        </div>
      </div>

      <svg
        className={classes.svg}
        data-testid="radial-ratio-svg"
        width={geo.size * geo.scale}
        height={geo.size * geo.scale}
        viewBox={`0 0 ${geo.size} ${geo.size}`}
        style={{
          left: clamped.cx - scaledOuterR,
          top: clamped.cy - scaledOuterR,
        }}
        role="group"
        aria-label={`Additive radial ratio menu from ${anchorLabel}`}
      >
        {groups.map((grp, bIdx) => {
          const [bri, bro] = geo.bands[bIdx];
          const n = grp.ratios.length;
          const startBottom = polarPoint(C, bri, 0);
          const startTop = polarPoint(C, bro, 0);
          const tagPos = polarPoint(C, (bri + bro) / 2, 0);
          return (
            <g key={grp.key}>
              <path className={classes.band} d={annulusPath(C, bri, bro)} fillRule="evenodd" />
              {grp.ratios.map((ratio, i) => {
                const a0 = (i / n) * 360;
                const a1 = ((i + 1) / n) * 360;
                const mid = ((i + 0.5) / n) * 360;
                const edgeA = polarPoint(C, bri, a0);
                const edgeB = polarPoint(C, bro, a0);
                const trueAngle = mod((ratio.note.c / 1200) * 360, 360);
                const t0 = polarPoint(C, bri, trueAngle);
                const t1 = polarPoint(C, bri + 5, trueAngle);
                const label = radialLabelSpec(C, bri, bro, mid, n, ratio.text, geo.scale);
                return (
                  <g key={ratio.text}>
                    <line
                      className={classes.cellEdge}
                      x1={edgeA.x}
                      y1={edgeA.y}
                      x2={edgeB.x}
                      y2={edgeB.y}
                    />
                    <line className={classes.tick} x1={t0.x} y1={t0.y} x2={t1.x} y2={t1.y} />
                    <text
                      className={
                        label.compact ? `${classes.label} ${classes.labelCompact}` : classes.label
                      }
                      x={label.x}
                      y={label.y}
                      textAnchor="middle"
                      dominantBaseline="central"
                      transform={
                        label.rotateDeg !== null
                          ? `rotate(${label.rotateDeg.toFixed(1)} ${label.x.toFixed(1)} ${label.y.toFixed(1)})`
                          : undefined
                      }
                    >
                      {ratio.text}
                    </text>
                    <path
                      className={classes.hit}
                      data-testid={`radial-cell-${bIdx}-${i}`}
                      data-ratio={ratio.text}
                      d={sectorPath(C, bri, bro, a0, a1)}
                      onPointerEnter={() => {
                        if (!flicking) {
                          onHoverChange({ bandIdx: bIdx, ratio });
                        }
                      }}
                      onPointerLeave={() => {
                        if (!flicking) {
                          onHoverChange(null);
                        }
                      }}
                      onPointerDown={(event) => {
                        if (event.button !== 0) {
                          return;
                        }
                        event.stopPropagation();
                        if (pinned) {
                          onCommitStep(ratio.note, true);
                        }
                      }}
                    />
                  </g>
                );
              })}
              <line
                className={classes.startEdge}
                x1={startBottom.x}
                y1={startBottom.y}
                x2={startTop.x}
                y2={startTop.y}
              />
              <text
                className={classes.tag}
                data-testid="radial-ring-tag"
                data-ring={grp.label}
                x={tagPos.x}
                y={tagPos.y}
                textAnchor="middle"
                dominantBaseline="central"
              >
                {grp.label}
              </text>
            </g>
          );
        })}

        <circle
          className={classes.hubBg}
          data-testid="radial-hub"
          cx={C}
          cy={C}
          r={RADIAL_HUB_R}
          onPointerDown={(event) => {
            if (event.button !== 0) {
              return;
            }
            event.stopPropagation();
            hubDragRef.current = {
              startX: event.clientX,
              startY: event.clientY,
              origCx: clamped.cx,
              origCy: clamped.cy,
              moved: false,
            };
          }}
        />
        <circle className={classes.hubClockRing} cx={C} cy={C} r={RADIAL_HUB_R - 6} />
        <circle className={classes.hubDeadzone} cx={C} cy={C} r={deadzoneSvgR} />
        <circle className={classes.hubAnchorDot} cx={anchorDotPt.x} cy={anchorDotPt.y} r={3.5} />
        <text className={classes.hubText} x={C} y={C - 4} textAnchor="middle">
          {anchorAsUnison ? '1/1' : anchorLabel}
        </text>
        <text className={classes.hubSub} x={C} y={C + 9} textAnchor="middle">
          {pinned ? 'drag / Esc' : 'flick…'}
        </text>

        {flicking && flickOffset && (
          <g>
            <line
              className={classes.hubVirtualRay}
              x1={C}
              y1={C}
              x2={C + flickOffset.dx / (geo.scale > 0 ? geo.scale : 1)}
              y2={C + flickOffset.dy / (geo.scale > 0 ? geo.scale : 1)}
            />
            <circle
              className={classes.hubVirtualDot}
              cx={C + flickOffset.dx / (geo.scale > 0 ? geo.scale : 1)}
              cy={C + flickOffset.dy / (geo.scale > 0 ? geo.scale : 1)}
              r={3.5}
            />
          </g>
        )}

        {hover &&
          groups[hover.bandIdx] &&
          (() => {
            const grp = groups[hover.bandIdx];
            const idx = grp.ratios.indexOf(hover.ratio);
            if (idx < 0) {
              return null;
            }
            const [bri, bro] = geo.bands[hover.bandIdx];
            return (
              <path
                className={classes.cellSel}
                data-testid="radial-wedge-selected"
                data-ratio={hover.ratio.text}
                data-dir={direction}
                d={sectorPath(
                  C,
                  bri,
                  bro,
                  (idx / grp.ratios.length) * 360,
                  ((idx + 1) / grp.ratios.length) * 360
                )}
              />
            );
          })()}

        {clockPt && (
          <g>
            <line
              className={classes.hubSpoke}
              data-dir={direction}
              x1={C}
              y1={C}
              x2={clockPt.x}
              y2={clockPt.y}
            />
            <circle
              className={classes.hubClockDot}
              data-testid="radial-clock-dot"
              data-dir={direction}
              cx={clockPt.x}
              cy={clockPt.y}
              r={4.5}
            />
          </g>
        )}
      </svg>
    </div>
  );
}
