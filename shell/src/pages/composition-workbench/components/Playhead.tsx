import { useEffect, useRef, useSyncExternalStore } from 'react';
import { subscribeFrame } from '../../../lib/core';
import { useAudioEngine } from '../audio/AudioEngineProvider';
import classes from './Playhead.module.css';

/**
 * A moving line over a duration strip while its node's preview sounds. Place it inside a
 * positioned container (the strips' `durationTimeline` already is). Updates its position
 * imperatively via `subscribeFrame` without React re-renders per frame (`FOUNDATION-2`).
 */
export function Playhead({
  sourceId,
  unitSeconds,
  length,
  cyclic = true,
  visible = true,
}: {
  /** The node instance whose preview drives it. */
  sourceId: string;
  /** Seconds per strip unit (the transport pulse), or a stable function that returns it when the clock starts. */
  unitSeconds: number | (() => number);
  /** Strip length in units. */
  length: number;
  /** In a loop, material that runs past the end wraps to the start (a late-starting rhythm). */
  cyclic?: boolean;
  /** For nodes with several strips: whether this strip is the one sounding. */
  visible?: boolean;
}) {
  const engine = useAudioEngine();
  const clock = useSyncExternalStore(
    (listener) => engine.subscribe(listener),
    () => engine.clock(sourceId)?.startedAtMs
  );
  const spanRef = useRef<HTMLSpanElement>(null);
  const active =
    clock !== undefined &&
    visible &&
    (typeof unitSeconds === 'function' || unitSeconds > 0) &&
    length > 0;

  useEffect(() => {
    const element = spanRef.current;
    if (!element || !active || clock === undefined) {
      return undefined;
    }
    const unit = typeof unitSeconds === 'function' ? unitSeconds() : unitSeconds;
    if (!(unit > 0)) {
      return undefined;
    }
    const paint = (time: number) => {
      const units = (time - clock) / 1000 / unit;
      if (units < 0 || (!cyclic && units > length)) {
        element.style.visibility = 'hidden';
        return;
      }
      const position = cyclic ? units % length : units;
      element.style.left = `${(position / length) * 100}%`;
      element.style.visibility = 'visible';
    };
    paint(performance.now());
    const sub = subscribeFrame(paint);
    return () => sub.terminate();
  }, [active, clock, unitSeconds, length, cyclic]);

  if (!active) {
    return null;
  }
  return (
    <span ref={spanRef} className={classes.playhead} aria-hidden style={{ visibility: 'hidden' }} />
  );
}
