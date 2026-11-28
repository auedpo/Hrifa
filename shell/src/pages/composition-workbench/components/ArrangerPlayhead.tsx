import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import { subscribeFrame } from '../../../lib/core';
import { useAudioEngine } from '../audio/AudioEngineProvider';
import { playheadQuarters } from '../scene/arrangerGeometry';
import classes from './ArrangerPanel.module.css';

/**
 * A line over the rows at the scene's play position, driven by the audio clock of the scene's play
 * session (source id = the scene's block id, started from either Play button). It moves by `transform` from a frame loop that touches only this element,
 * so it costs no layout and re-renders nothing.
 */
export function ArrangerPlayhead({
  sceneId,
  tempo,
  pxPerQuarter,
  origin,
  timelineWidth,
  playheadQuartersValue,
  isPlaying,
}: {
  sceneId: string;
  tempo: number;
  pxPerQuarter: number;
  origin: number;
  timelineWidth: number;
  playheadQuartersValue: number;
  isPlaying: boolean;
}) {
  const engine = useAudioEngine();
  const subscribe = useCallback((listener: () => void) => engine.subscribe(listener), [engine]);
  const startedAt = useSyncExternalStore(subscribe, () => engine.clock?.(sceneId)?.startedAtMs);
  const ref = useRef<HTMLSpanElement>(null);
  // The tempo the scheduled audio was started with: read once when playback starts, so a tempo change
  // mid-play cannot move the line away from the audio.
  const tempoRef = useRef(tempo);
  const pxRef = useRef(pxPerQuarter);
  const originRef = useRef(origin);
  const widthRef = useRef(timelineWidth);
  useEffect(() => {
    tempoRef.current = tempo;
    pxRef.current = pxPerQuarter;
    originRef.current = origin;
    widthRef.current = timelineWidth;
  });
  useEffect(() => {
    const element = ref.current;
    if (!element || startedAt === undefined) {
      return undefined;
    }
    const fixedTempo = tempoRef.current;
    const sub = subscribeFrame((time) => {
      const quarters = playheadQuarters(time, startedAt, fixedTempo);
      if (quarters === null) {
        element.style.visibility = 'hidden';
      } else {
        const x = quarters * pxRef.current - originRef.current;
        if (x < 0 || x > widthRef.current) {
          element.style.visibility = 'hidden';
        } else {
          element.style.visibility = 'visible';
          element.style.transform = `translateX(${x}px)`;
        }
      }
    });
    return () => {
      sub.terminate();
      element.style.visibility = 'hidden';
    };
  }, [startedAt]);

  useEffect(() => {
    const element = ref.current;
    if (!element || startedAt !== undefined) {
      return;
    }
    if (!isPlaying && playheadQuartersValue <= 0) {
      element.style.visibility = 'hidden';
      return;
    }
    const x = playheadQuartersValue * pxPerQuarter - origin;
    if (x < 0 || x > timelineWidth) {
      element.style.visibility = 'hidden';
    } else {
      element.style.visibility = 'visible';
      element.style.transform = `translateX(${x}px)`;
    }
  }, [startedAt, isPlaying, playheadQuartersValue, pxPerQuarter, origin, timelineWidth]);

  return (
    <span ref={ref} data-testid="arranger-playhead" className={classes.playhead} aria-hidden>
      <span className={classes.playheadCap} />
    </span>
  );
}
