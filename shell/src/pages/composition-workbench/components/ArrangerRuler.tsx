import type { PointerEvent } from 'react';
import type { adaptiveBands, gridDensity } from '../../../components/PianoRoll/gridDensity';
import { layerSpan, type TimelineLayout } from '../../../components/PianoRoll/timelineLayout';
import classes from './ArrangerPanel.module.css';

export interface ArrangerRulerProps {
  layout: TimelineLayout;
  pxPerQuarter: number;
  nameRem: number;
  gridLines: ReturnType<typeof gridDensity>;
  barBands: ReturnType<typeof adaptiveBands>;
  loop: {
    enabled: boolean;
    startQuarters: number;
    endQuarters: number;
  };
  onBeginRulerZoom: (event: PointerEvent<HTMLElement>) => void;
  onMoveRulerZoom: (event: PointerEvent<HTMLElement>) => void;
  onEndRulerZoom: (event: PointerEvent<HTMLElement>) => void;
  onCancelRulerZoom: () => void;
  onResetZoom: () => void;
  onBeginLoopDrag: (event: PointerEvent<HTMLElement>, widthPx: number) => void;
  onMoveLoopDrag: (event: PointerEvent<HTMLElement>) => void;
  onEndLoopDrag: () => void;
}

export function ArrangerRuler({
  layout,
  pxPerQuarter,
  nameRem,
  gridLines,
  barBands,
  loop,
  onBeginRulerZoom,
  onMoveRulerZoom,
  onEndRulerZoom,
  onCancelRulerZoom,
  onResetZoom,
  onBeginLoopDrag,
  onMoveLoopDrag,
  onEndLoopDrag,
}: ArrangerRulerProps) {
  const loopSpan = loop.enabled
    ? layerSpan(
        layout,
        loop.startQuarters * pxPerQuarter,
        (loop.endQuarters - loop.startQuarters) * pxPerQuarter
      )
    : null;

  return (
    <>
      <div className={classes.header}>
        <div className={classes.corner} />
        <div
          className={classes.ruler}
          data-testid="arranger-ruler"
          data-info="Drag vertically to zoom, horizontally to pan; double-click to reset"
          style={{ width: layout.width }}
          onPointerDown={onBeginRulerZoom}
          onPointerMove={onMoveRulerZoom}
          onPointerUp={onEndRulerZoom}
          onPointerCancel={onCancelRulerZoom}
          onLostPointerCapture={onCancelRulerZoom}
          onDoubleClick={onResetZoom}
          aria-hidden
        >
          {gridLines.map((line) => {
            const span = layerSpan(layout, line.at * pxPerQuarter, 0);
            if (!span) {
              return null;
            }
            return (
              <span
                key={`tick:${line.at}:${line.kind}:${line.subdivision ? 'sub' : 'main'}`}
                className={classes.rulerTick}
                data-kind={line.kind}
                data-subdivision={line.subdivision ? 'true' : undefined}
                style={{ left: span.left }}
              >
                {line.label !== undefined && (
                  <span className={classes.markLabel}>{line.label}</span>
                )}
              </span>
            );
          })}
          {loopSpan && (
            <span
              className={classes.loopRuler}
              data-testid="arranger-loop-band"
              style={{ left: loopSpan.left, width: loopSpan.width }}
              onPointerDown={(event) => onBeginLoopDrag(event, loopSpan.width)}
              onPointerMove={onMoveLoopDrag}
              onPointerUp={onEndLoopDrag}
              onPointerCancel={onEndLoopDrag}
              onLostPointerCapture={onEndLoopDrag}
            />
          )}
        </div>
      </div>
      <div
        className={classes.gridLayer}
        data-testid="arranger-grid"
        aria-hidden
        style={{ left: `${nameRem}rem`, width: layout.width }}
      >
        {loopSpan && (
          <span
            className={classes.loopTint}
            data-testid="arranger-loop-tint"
            style={{ left: loopSpan.left, width: loopSpan.width }}
          />
        )}
        {barBands.map((band) => {
          const span = layerSpan(layout, band.start * pxPerQuarter, band.width * pxPerQuarter);
          if (!span) {
            return null;
          }
          return (
            <span
              key={`band:${band.index}`}
              className={classes.gridBand}
              style={{ left: span.left, width: span.width }}
            />
          );
        })}
        {gridLines.map((line) => {
          const span = layerSpan(layout, line.at * pxPerQuarter, 0);
          if (!span) {
            return null;
          }
          return (
            <span
              key={`grid:${line.at}:${line.kind}:${line.subdivision ? 'sub' : 'main'}`}
              className={classes.gridLine}
              data-kind={line.kind}
              data-subdivision={line.subdivision ? 'true' : undefined}
              style={{ left: span.left }}
            />
          );
        })}
      </div>
    </>
  );
}

/** Bar bands and grid lines for the pinned bottom section, which covers the scene-wide grid layer. */
export function ArrangerBottomGrid({
  layout,
  pxPerQuarter,
  nameRem,
  gridLines,
  barBands,
}: Pick<ArrangerRulerProps, 'layout' | 'pxPerQuarter' | 'nameRem' | 'gridLines' | 'barBands'>) {
  return (
    <div
      className={classes.bottomGrid}
      data-testid="arranger-bottom-grid"
      aria-hidden
      style={{ left: `${nameRem}rem`, width: layout.width }}
    >
      {barBands.map((band) => {
        const span = layerSpan(layout, band.start * pxPerQuarter, band.width * pxPerQuarter);
        return span ? (
          <span
            key={`band:${band.index}`}
            className={classes.gridBand}
            style={{ left: span.left, width: span.width }}
          />
        ) : null;
      })}
      {gridLines.map((line) => {
        const span = layerSpan(layout, line.at * pxPerQuarter, 0);
        return span ? (
          <span
            key={`grid:${line.at}:${line.kind}:${line.subdivision ? 'sub' : 'main'}`}
            className={classes.gridLine}
            data-kind={line.kind}
            data-subdivision={line.subdivision ? 'true' : undefined}
            style={{ left: span.left }}
          />
        ) : null;
      })}
    </div>
  );
}
