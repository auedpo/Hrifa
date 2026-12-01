import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import { subscribeFrame } from '../../../lib/core';
import { useAudioEngine } from '../audio/AudioEngineProvider';
import { transportStore } from '../audio/transportStore';
import { useCompositionSettingsStore } from '../compositionSettings';
import { playheadQuarters } from '../scene/arrangerGeometry';
import classes from './ArrangerPanel.module.css';

/**
 * A line over the rows at the scene's play position, driven imperatively via `subscribeFrame` and
 * `transportStore.getInterpolatedPlayheadQuarters()` (or `engine.clock()` for legacy `play()`).
 * Updates `transform` directly on the DOM node so steady playback triggers zero React renders.
 */
export function ArrangerPlayhead({
  sceneId,
  pxPerQuarter,
  origin,
  timelineWidth,
  playheadQuartersValue,
  isPlaying,
}: {
  sceneId: string;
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
  // The tempo is read when a playing clock starts, never subscribed to: a tempo change redraws no panel.
  const settingsStore = useCompositionSettingsStore();
  const pxRef = useRef(pxPerQuarter);
  const originRef = useRef(origin);
  const widthRef = useRef(timelineWidth);
  useEffect(() => {
    pxRef.current = pxPerQuarter;
    originRef.current = origin;
    widthRef.current = timelineWidth;
  });

  useEffect(() => {
    const element = ref.current;
    if (!element) {
      return undefined;
    }

    const applyQuarters = (q: number | null) => {
      if (q === null) {
        element.style.visibility = 'hidden';
        return;
      }
      const x = q * pxRef.current - originRef.current;
      if (x < 0 || x > widthRef.current) {
        element.style.visibility = 'hidden';
      } else {
        element.style.visibility = 'visible';
        element.style.transform = `translate3d(${x}px, 0, 0)`;
      }
    };

    if (startedAt !== undefined) {
      const fixedTempo = settingsStore.get().transport.tempo;
      const sub = subscribeFrame((time) => {
        applyQuarters(playheadQuarters(time, startedAt, fixedTempo));
      });
      return () => {
        sub.terminate();
        element.style.visibility = 'hidden';
      };
    }

    if (isPlaying) {
      const renderNow = () => {
        const q = transportStore.getInterpolatedPlayheadQuarters(engine.getAudioTime?.());
        applyQuarters(q);
      };
      renderNow();
      const sub = subscribeFrame(renderNow);
      return () => {
        sub.terminate();
      };
    }

    const updateStatic = () => {
      const q = transportStore.getSnapshot().playheadQuarters;
      applyQuarters(q > 0 ? q : playheadQuartersValue > 0 ? playheadQuartersValue : null);
    };
    updateStatic();
    const unsub = transportStore.subscribePlayhead(updateStatic);
    return () => {
      unsub();
    };
  }, [
    engine,
    settingsStore,
    startedAt,
    isPlaying,
    playheadQuartersValue,
    pxPerQuarter,
    origin,
    timelineWidth,
  ]);

  return (
    <span ref={ref} data-testid="arranger-playhead" className={classes.playhead} aria-hidden>
      <span className={classes.playheadCap} />
    </span>
  );
}
