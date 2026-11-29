import { useEffect, useRef } from 'react';
import { subscribeFrame } from '../../lib/core';
import { layerSpan, type TimelineLayout } from './timelineLayout';
import classes from './PianoRoll.module.css';

export interface PlayheadSource {
  getQuarters(): number | undefined;
  subscribe(listener: () => void): () => void;
}

function useImperativePosition(
  ref: React.RefObject<HTMLElement | null>,
  source: PlayheadSource,
  pixelsPerQuarter: number,
  layout: TimelineLayout,
  isPlaying: boolean,
  offsetPx = 0
) {
  const sourceRef = useRef(source);
  const pxRef = useRef(pixelsPerQuarter);
  const layoutRef = useRef(layout);
  sourceRef.current = source;
  pxRef.current = pixelsPerQuarter;
  layoutRef.current = layout;

  useEffect(() => {
    const el = ref.current;
    if (!el) {
      return undefined;
    }
    const update = () => {
      const q = sourceRef.current.getQuarters();
      if (q === undefined) {
        el.style.visibility = 'hidden';
        return;
      }
      const span = layerSpan(layoutRef.current, q * pxRef.current);
      if (!span) {
        el.style.visibility = 'hidden';
        return;
      }
      el.style.visibility = 'visible';
      el.style.transform = `translate3d(${span.left + offsetPx}px, 0, 0)`;
    };

    update();
    if (isPlaying) {
      const sub = subscribeFrame(update);
      const unsub = sourceRef.current.subscribe(update);
      return () => {
        sub.terminate();
        unsub();
      };
    }
    return sourceRef.current.subscribe(update);
  }, [ref, isPlaying, pixelsPerQuarter, layout, offsetPx]);
}

export function ImperativePlayheadLine({
  source,
  pixelsPerQuarter,
  layout,
  isPlaying,
}: {
  source: PlayheadSource;
  pixelsPerQuarter: number;
  layout: TimelineLayout;
  isPlaying: boolean;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  useImperativePosition(ref, source, pixelsPerQuarter, layout, isPlaying, 0);
  return <span ref={ref} className={classes.playhead} style={{ left: 0, visibility: 'hidden' }} />;
}

export function ImperativePlayheadCap({
  source,
  pixelsPerQuarter,
  layout,
  isPlaying,
}: {
  source: PlayheadSource;
  pixelsPerQuarter: number;
  layout: TimelineLayout;
  isPlaying: boolean;
}) {
  const ref = useRef<HTMLElement>(null);
  // Matches `.playheadCap`'s `-3.5px` horizontal centering without conflicting with transform.
  useImperativePosition(ref, source, pixelsPerQuarter, layout, isPlaying, -3.5);
  return (
    <i
      ref={ref}
      className={classes.playheadCap}
      aria-hidden="true"
      style={{ left: 0, visibility: 'hidden' }}
    />
  );
}
