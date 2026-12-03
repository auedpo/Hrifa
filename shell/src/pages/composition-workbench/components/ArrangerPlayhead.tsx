import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import { listen, subscribeFrame } from '../../../lib/core';
import { useAudioEngine } from '../audio/AudioEngineProvider';
import { transportStore } from '../audio/transportStore';
import { useCompositionSettingsStore } from '../compositionSettings';
import { playheadQuarters } from '../scene/arrangerGeometry';
import { markerClip } from './arrangerFollow';
import classes from './ArrangerPanel.module.css';

/** Pixels a ruler press must travel to count as a drag (the panel's own click threshold). */
const RULER_DRAG_PX = 4;

/** Keys that move the view by hand. */
const SCROLL_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown', 'Home', 'End']);

/** Shows a marker at layer x unless it is outside the layer or scrolled behind the name column. */
function showMarker(element: HTMLElement, x: number, width: number) {
  element.dataset.x = String(x);
  const scrollLeft = element.closest('[role="grid"]')?.scrollLeft ?? 0;
  const clip = markerClip(x, scrollLeft);
  if (x < 0 || x > width || clip.hidden) {
    element.style.visibility = 'hidden';
    return;
  }
  element.style.visibility = 'visible';
  element.style.transform = `translate3d(${x}px, 0, 0)`;
  element.style.clipPath = clip.clipPath;
}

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
  isPlaying,
  follow,
}: {
  sceneId: string;
  pxPerQuarter: number;
  origin: number;
  timelineWidth: number;
  isPlaying: boolean;
  /** The Follow switch's inputs: the play position each frame (null when stopped), a Play start, a real user scroll. */
  follow?: {
    onPosition: (quarters: number | null) => void;
    onPlayStart: () => void;
    onUserScroll: () => void;
  };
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
  const followRef = useRef(follow);
  useEffect(() => {
    followRef.current = follow;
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
        delete element.dataset.x;
        followRef.current?.onPosition(null);
        return;
      }
      followRef.current?.onPosition(q);
      showMarker(element, q * pxRef.current - originRef.current, widthRef.current);
    };

    if (startedAt !== undefined) {
      const fixedTempo = settingsStore.get().transport.tempo;
      const sub = subscribeFrame((time) => {
        applyQuarters(playheadQuarters(time, startedAt, fixedTempo));
      });
      return () => {
        sub.terminate();
        element.style.visibility = 'hidden';
        delete element.dataset.x;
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

    // Stopped: the moving line is hidden; the play start marker shows the place (fixes-2 M11).
    applyQuarters(null);
    return undefined;
  }, [engine, settingsStore, startedAt, isPlaying, pxPerQuarter, origin, timelineWidth]);

  // The play start marker: always at the play start, playing or not, moved imperatively.
  const startRef = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const element = startRef.current;
    if (!element) {
      return undefined;
    }
    const place = () => {
      const x = transportStore.getSnapshot().playStartQuarters * pxRef.current - originRef.current;
      showMarker(element, x, widthRef.current);
    };
    place();
    const unsub = transportStore.subscribePlayhead(place);
    return () => {
      unsub();
    };
  }, [pxPerQuarter, origin, timelineWidth]);

  // A Play start (stopped to playing, or the clock restarting) resets following; a zoom re-run of the
  // effects above is not one.
  const wasPlaying = useRef(false);
  const lastStart = useRef<number | undefined>(undefined);
  useEffect(() => {
    const playing = startedAt !== undefined || isPlaying;
    if (playing && (!wasPlaying.current || startedAt !== lastStart.current)) {
      followRef.current?.onPlayStart();
    }
    wasPlaying.current = playing;
    lastStart.current = startedAt;
  }, [startedAt, isPlaying]);

  // Real user input that moves the view: wheel, keys, the scrollbar, a ruler drag (never a page flip).
  useEffect(() => {
    const scroller = ref.current?.closest('[role="grid"]');
    if (!scroller) {
      return undefined;
    }
    const moved = () => followRef.current?.onUserScroll();
    // A press on the scrollbar pauses at once; a press on the ruler only once it turns into a drag
    // (a plain click there just moves the play start).
    let rulerPress: { x: number; y: number } | null = null;
    const press = (event: Event) => {
      const target = event.target;
      if (target === scroller) {
        moved();
      } else if (
        event instanceof PointerEvent &&
        target instanceof Element &&
        target.closest('[data-testid="arranger-ruler"]')
      ) {
        rulerPress = { x: event.clientX, y: event.clientY };
      }
    };
    const drag = (event: Event) => {
      if (rulerPress && event instanceof PointerEvent) {
        const travelled = Math.hypot(event.clientX - rulerPress.x, event.clientY - rulerPress.y);
        if (travelled >= RULER_DRAG_PX) {
          rulerPress = null;
          moved();
        }
      }
    };
    const release = () => {
      rulerPress = null;
    };
    const key = (event: Event) => {
      const target = event.target;
      const typing =
        target instanceof HTMLElement &&
        (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));
      if (!typing && event instanceof KeyboardEvent && SCROLL_KEYS.has(event.key)) {
        moved();
      }
    };
    const stops = [
      listen(scroller, 'wheel', moved, { passive: true }),
      listen(scroller, 'keydown', key),
      listen(scroller, 'pointerdown', press),
      listen(scroller, 'pointermove', drag),
      listen(window, 'pointerup', release),
    ];
    return () => {
      for (const stop of stops) {
        stop.terminate();
      }
    };
  }, []);

  // Markers scrolled behind the name column stay hidden or cut at its edge as the view scrolls.
  useEffect(() => {
    const scroller = ref.current?.closest('[role="grid"]');
    if (!scroller) {
      return undefined;
    }
    const redraw = () => {
      for (const element of [startRef.current, ref.current]) {
        if (element?.dataset.x !== undefined) {
          showMarker(element, Number(element.dataset.x), widthRef.current);
        }
      }
    };
    scroller.addEventListener('scroll', redraw, { passive: true });
    return () => scroller.removeEventListener('scroll', redraw);
  }, []);

  return (
    <>
      <span
        ref={startRef}
        data-testid="arranger-play-start"
        className={classes.playStart}
        aria-hidden
      >
        <span className={classes.playheadCap} />
      </span>
      <span ref={ref} data-testid="arranger-playhead" className={classes.playhead} aria-hidden />
    </>
  );
}
