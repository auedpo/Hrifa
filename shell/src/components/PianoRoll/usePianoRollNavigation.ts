import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { Terminator, listen } from '../../lib/core';
import type { PianoRollNote, PianoRollRange, PianoRollViewState } from './model';
import type { PianoRollProps, PianoRollScrollMetrics } from './PianoRoll';
import { clamp, ZOOM_DRAG_SENSITIVITY, type NavDrag } from './pianoRollController';
import type { RollRows } from './rollRows';
import { clampScrollLeft, recordWritten, scrollRange } from './scrollSync';
import { layerSpan, SAFE_TIMELINE_WIDTH, timelineLayout } from './timelineLayout';

export const RULER_HEIGHT = 2 * 16;

export interface UsePianoRollNavigationArgs {
  notes: PianoRollNote[];
  duration: number;
  height: number;
  view: PianoRollViewState;
  onViewChange: (view: PianoRollViewState) => void;
  axis: RollRows;
  gutterWidth: number;
  detachedScroll: boolean;
  fill: boolean;
  wheelZoom: boolean;
  invertZoomDrag: boolean;
  minTimeZoom: number;
  maxTimeZoom: number;
  minPitchZoom: number;
  maxPitchZoom: number;
  snapUnit: number;
  snapTime: (quarters: number, bypass?: boolean) => number;
  loopBand?: PianoRollRange;
  onLoopChange?: (loop: PianoRollRange) => void;
  onSeek?: (quarters: number) => void;
  playhead?: number;
  reveal?: PianoRollProps['reveal'];
}

export function usePianoRollNavigation({
  notes,
  duration,
  height,
  view,
  onViewChange,
  axis,
  gutterWidth,
  detachedScroll,
  fill,
  wheelZoom,
  invertZoomDrag,
  minTimeZoom,
  maxTimeZoom,
  minPitchZoom,
  maxPitchZoom,
  snapUnit,
  snapTime,
  loopBand,
  onLoopChange,
  onSeek,
  playhead,
  reveal,
}: UsePianoRollNavigationArgs) {
  const scroller = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const [viewport, setViewport] = useState({ width: 0, height });
  const [panelHeight, setPanelHeight] = useState(0);
  const [scrollbarWidth, setScrollbarWidth] = useState(0);

  const navDrag = useRef<NavDrag | null>(null);
  const [navMode, setNavMode] = useState<NavDrag['kind'] | null>(null);

  const inset = detachedScroll ? 0 : gutterWidth;
  const safeDuration = Math.max(1, duration);

  function timelineWidthAt(pixelsPerQuarter: number) {
    const quarters =
      fill && viewport.width
        ? Math.max(safeDuration, (viewport.width - inset) / pixelsPerQuarter)
        : safeDuration;
    return Math.max(1, quarters * pixelsPerQuarter);
  }

  const visibleQuarters =
    fill && viewport.width
      ? Math.max(safeDuration, (viewport.width - inset) / view.pixelsPerQuarter)
      : safeDuration;
  const timelineWidth = timelineWidthAt(view.pixelsPerQuarter);

  function clampLeft(scrollLeft: number, pixelsPerQuarter: number) {
    return detachedScroll
      ? clampScrollLeft(scrollLeft, timelineWidthAt(pixelsPerQuarter), viewport.width)
      : Math.max(0, scrollLeft);
  }

  const barRange = scrollRange(timelineWidth, viewport.width);
  const isWindowedTimeline = detachedScroll && timelineWidth > SAFE_TIMELINE_WIDTH;
  const layoutScrollLeft = isWindowedTimeline ? view.scrollLeft : 0;
  const layout = useMemo(
    () => timelineLayout(layoutScrollLeft, viewport.width, detachedScroll ? timelineWidth : 0),
    [layoutScrollLeft, viewport.width, detachedScroll, timelineWidth]
  );
  const contentWidth = layout.windowed ? layout.width : timelineWidth;
  const atX = (x: number) => x - layout.origin;
  const spanOf = (left: number, width = 0) => layerSpan(layout, left, width);
  const quarters = (start: number, end: number) =>
    spanOf(start * view.pixelsPerQuarter, (end - start) * view.pixelsPerQuarter);
  const loopSpan = useMemo(
    () =>
      loopBand && loopBand.end > loopBand.start
        ? layerSpan(
            layout,
            loopBand.start * view.pixelsPerQuarter,
            (loopBand.end - loopBand.start) * view.pixelsPerQuarter
          )
        : null,
    [loopBand, layout, view.pixelsPerQuarter]
  );

  // The latest view, updated synchronously by changeView and on every render, so event handlers that
  // fire faster than React renders (scroll, wheel, pinch bursts) never compute from a stale view.
  const viewRef = useRef(view);
  viewRef.current = view;
  const onViewChangeRef = useRef(onViewChange);
  onViewChangeRef.current = onViewChange;
  const snapTimeRef = useRef(snapTime);
  snapTimeRef.current = snapTime;

  const pitchHeight = axis.rowCount * view.pixelsPerSemitone;
  const playheadX = playhead === undefined ? undefined : playhead * view.pixelsPerQuarter;
  const playheadSpan = useMemo(
    () => (playheadX !== undefined ? layerSpan(layout, playheadX) : null),
    [layout, playheadX]
  );
  const laneMetrics = useMemo<PianoRollScrollMetrics>(
    () => ({
      contentWidth: timelineWidth,
      viewWidth: viewport.width,
      scrollbarWidth,
      panelHeight,
      gutterWidth,
    }),
    [timelineWidth, viewport.width, scrollbarWidth, panelHeight, gutterWidth]
  );

  useEffect(() => {
    const element = scroller.current;
    if (!element) {
      return;
    }
    const observer = new ResizeObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.target === rootRef.current) {
          setPanelHeight(entry.contentRect.height);
        } else {
          setViewport({ width: entry.contentRect.width, height: entry.contentRect.height });
          setScrollbarWidth(Math.max(0, element.offsetWidth - element.clientWidth));
        }
      });
    });
    observer.observe(element);
    if (rootRef.current) {
      observer.observe(rootRef.current);
    }
    return () => observer.disconnect();
  }, []);

  const writtenTops = useRef<number[]>([]);
  const writtenZoom = useRef(view.pixelsPerSemitone);

  useLayoutEffect(() => {
    const element = scroller.current;
    if (!element) {
      return;
    }
    const nativeLeft = view.scrollLeft - layout.origin;
    if (Math.abs(element.scrollLeft - nativeLeft) > 1) {
      element.scrollLeft = nativeLeft;
    }
    if (writtenZoom.current !== view.pixelsPerSemitone) {
      writtenZoom.current = view.pixelsPerSemitone;
      writtenTops.current = [];
    }
    if (Math.abs(element.scrollTop - view.scrollTop) > 1) {
      element.scrollTop = view.scrollTop;
      writtenTops.current = recordWritten(writtenTops.current, view.scrollTop);
    }
  }, [
    view.scrollLeft,
    view.scrollTop,
    view.pixelsPerQuarter,
    view.pixelsPerSemitone,
    layout.origin,
    contentWidth,
  ]);

  function changeView(patch: Partial<PianoRollViewState>) {
    viewRef.current = { ...viewRef.current, ...patch };
    onViewChangeRef.current(viewRef.current);
  }

  useEffect(() => {
    if (detachedScroll && viewport.width && view.scrollLeft > barRange + 1) {
      changeView({ scrollLeft: barRange });
    }
  }, [detachedScroll, viewport.width, barRange, view.scrollLeft]);

  function scrollBy(sideways: number, vertical: number) {
    const patch: Partial<PianoRollViewState> = {};
    const latest = viewRef.current;
    const element = scroller.current;
    if (sideways !== 0) {
      const next = clampLeft(latest.scrollLeft + sideways, latest.pixelsPerQuarter);
      if (Math.abs(next - latest.scrollLeft) > 0.01) {
        patch.scrollLeft = next;
        if (element) {
          const nextOrigin = isWindowedTimeline
            ? timelineLayout(next, viewport.width, timelineWidthAt(latest.pixelsPerQuarter)).origin
            : 0;
          if (nextOrigin === layout.origin) {
            element.scrollLeft = next - layout.origin;
          }
        }
      }
    }
    if (vertical !== 0 && element) {
      const viewHeight = element.clientHeight || viewport.height;
      const longest = viewHeight ? Math.max(0, pitchHeight + RULER_HEIGHT - viewHeight) : Infinity;
      const next = clamp(element.scrollTop + vertical, 0, longest);
      element.scrollTop = next;
      writtenTops.current = recordWritten(writtenTops.current, next);
      if (Math.abs(next - latest.scrollTop) > 0.01) {
        patch.scrollTop = next;
      }
    }
    if (Object.keys(patch).length) {
      changeView({ ...patch, framed: true });
    }
  }

  const revealedToken = useRef<number | null>(null);
  useEffect(() => {
    if (!reveal || revealedToken.current === reveal.token) {
      return;
    }
    const element = scroller.current;
    if (!viewport.width || !viewport.height || !element) {
      return;
    }
    revealedToken.current = reveal.token;
    const rects: Array<{
      start: number;
      duration: number;
      pitchMidicents: number;
      pitchEndMidicents?: number;
    }> =
      'id' in reveal
        ? notes.filter((note) => (note.sourceId ?? note.id) === reveal.id)
        : [
            {
              start: reveal.start,
              duration: Math.max(0, reveal.end - reveal.start),
              pitchMidicents: Math.min(
                reveal.pitchMidicents,
                reveal.pitchEndMidicents ?? reveal.pitchMidicents
              ),
              pitchEndMidicents: Math.max(
                reveal.pitchMidicents,
                reveal.pitchEndMidicents ?? reveal.pitchMidicents
              ),
            },
          ];
    if (!rects.length) {
      return;
    }
    const margin = 8;
    const left = Math.min(...rects.map((note) => note.start)) * view.pixelsPerQuarter;
    const right =
      Math.max(...rects.map((note) => note.start + note.duration)) * view.pixelsPerQuarter;
    let sideways = 0;
    if (left - margin < view.scrollLeft) {
      sideways = left - margin - view.scrollLeft;
    } else if (right + margin > view.scrollLeft + viewport.width) {
      sideways = Math.min(
        right + margin - (view.scrollLeft + viewport.width),
        left - margin - view.scrollLeft
      );
    }
    const rows = rects.flatMap((note) => [
      axis.rowIndexFor({ pitchMidicents: note.pitchMidicents }),
      axis.rowIndexFor({ pitchMidicents: note.pitchEndMidicents ?? note.pitchMidicents }),
    ]);
    const top = Math.min(...rows) * view.pixelsPerSemitone;
    const bottom = (Math.max(...rows) + 1) * view.pixelsPerSemitone;
    const visibleHeight = viewport.height - RULER_HEIGHT;
    let vertical = 0;
    if (top - margin < element.scrollTop) {
      vertical = top - margin - element.scrollTop;
    } else if (bottom + margin > element.scrollTop + visibleHeight) {
      vertical = Math.min(
        bottom + margin - (element.scrollTop + visibleHeight),
        top - margin - element.scrollTop
      );
    }
    if (sideways !== 0 || vertical !== 0) {
      scrollBy(sideways, vertical);
    }
  });

  function fitNotes() {
    if (!notes.length || !viewport.width || !viewport.height) {
      return;
    }
    const rowIndices = notes.map((note) => axis.rowIndexFor(note));
    const minRow = Math.min(...rowIndices);
    const maxRow = Math.max(...rowIndices);
    const pitchSpan = Math.max(5, maxRow - minRow + 3);
    const pixelsPerSemitone = clamp(
      (viewport.height - RULER_HEIGHT - 16) / pitchSpan,
      minPitchZoom,
      maxPitchZoom
    );
    const pixelsPerQuarter = clamp(
      (viewport.width - inset - 24) / safeDuration,
      minTimeZoom,
      maxTimeZoom
    );
    const scrollTop = clamp(
      (minRow - 1.5) * pixelsPerSemitone,
      0,
      Math.max(0, axis.rowCount * pixelsPerSemitone - viewport.height + RULER_HEIGHT)
    );
    changeView({ pixelsPerQuarter, pixelsPerSemitone, scrollLeft: 0, scrollTop, framed: true });
  }

  useEffect(() => {
    if (!view.framed && notes.length && viewport.width) {
      fitNotes();
    }
  });

  function centerPlayhead() {
    if (playheadX === undefined) {
      return;
    }
    changeView({
      scrollLeft: clamp(
        playheadX - (viewport.width - inset) / 2,
        0,
        timelineWidth - viewport.width + inset
      ),
    });
  }

  useEffect(() => {
    const element = scroller.current;
    if (!element || !view.followPlayback || playheadX === undefined) {
      return;
    }
    const visibleStart = detachedScroll ? viewRef.current.scrollLeft : element.scrollLeft;
    const visibleEnd = visibleStart + element.clientWidth - inset;
    if (playheadX < visibleStart || playheadX > visibleEnd - 24) {
      const next = detachedScroll
        ? clampLeft(playheadX, view.pixelsPerQuarter)
        : clamp(playheadX, 0, timelineWidth);
      if (Math.abs(next - visibleStart) > 0.01) {
        changeView({ scrollLeft: next });
      }
    }
  }, [playheadX, timelineWidth, view.followPlayback]);

  function zoomTime(factor: number, anchor?: number) {
    const element = scroller.current;
    const visibleWidth = Math.max(0, (element?.clientWidth || viewport.width) - inset);
    const at = clamp(anchor ?? visibleWidth / 2, 0, visibleWidth);
    const latest = viewRef.current;
    const currentLeft = detachedScroll
      ? latest.scrollLeft
      : (element?.scrollLeft ?? latest.scrollLeft);
    const musicalAnchor = (currentLeft + at) / latest.pixelsPerQuarter;
    const pixelsPerQuarter = clamp(latest.pixelsPerQuarter * factor, minTimeZoom, maxTimeZoom);
    changeView({
      pixelsPerQuarter,
      scrollLeft: clampLeft(musicalAnchor * pixelsPerQuarter - at, pixelsPerQuarter),
      framed: true,
    });
  }

  function zoomPitch(factor: number, anchor?: number) {
    const element = scroller.current;
    const viewHeight = element?.clientHeight || viewport.height;
    const visibleHeight = Math.max(0, viewHeight - RULER_HEIGHT);
    const at = clamp(anchor ?? visibleHeight / 2, 0, visibleHeight);
    const latest = viewRef.current;
    const anchorRow = (latest.scrollTop + at) / latest.pixelsPerSemitone;
    const pixelsPerSemitone = clamp(latest.pixelsPerSemitone * factor, minPitchZoom, maxPitchZoom);
    const longest = viewHeight
      ? Math.max(0, axis.rowCount * pixelsPerSemitone + RULER_HEIGHT - viewHeight)
      : Infinity;
    changeView({
      pixelsPerSemitone,
      scrollTop: clamp(anchorRow * pixelsPerSemitone - at, 0, longest),
      framed: true,
    });
  }

  const wheelHandler = useRef<(event: WheelEvent) => void>(() => undefined);
  wheelHandler.current = (event) => {
    const element = scroller.current;
    if (!wheelZoom || !element) {
      return;
    }
    if (event.ctrlKey || event.metaKey) {
      event.preventDefault();
      if (event.deltaY === 0) {
        return;
      }
      const box = element.getBoundingClientRect();
      const factor = event.deltaY < 0 ? 1.15 : 1 / 1.15;
      if (event.altKey) {
        zoomPitch(factor, Math.max(0, event.clientY - box.top - RULER_HEIGHT));
      } else {
        zoomTime(factor, Math.max(0, event.clientX - box.left - inset));
      }
    } else if (detachedScroll) {
      const target = event.target as Node | null;
      if (target && barRef.current?.contains(target)) {
        return;
      }
      const pixels = (delta: number) => (event.deltaMode === 1 ? delta * 16 : delta);
      const modified = event.shiftKey || event.altKey;
      const sideways = pixels(modified ? event.deltaY || event.deltaX : event.deltaX);
      const vertical = modified ? 0 : pixels(event.deltaY);
      const overKeys = Boolean(target && gutterRef.current?.contains(target));
      const overRoll = Boolean(target && element.contains(target));
      if (sideways !== 0) {
        event.preventDefault();
        scrollBy(sideways, overKeys || overRoll ? vertical : 0);
      } else if (vertical !== 0 && overKeys) {
        event.preventDefault();
        scrollBy(0, vertical);
      }
    } else if (event.shiftKey || event.altKey) {
      event.preventDefault();
      element.scrollLeft += event.deltaY || event.deltaX;
    }
  };

  useEffect(() => {
    const element = detachedScroll ? bodyRef.current : scroller.current;
    if (!element || !wheelZoom) {
      return undefined;
    }
    const sub = listen(element, 'wheel', (event) => wheelHandler.current(event as WheelEvent), {
      passive: false,
    });
    return () => sub.terminate();
  }, [wheelZoom, detachedScroll]);

  function cancelNavDrag() {
    navDrag.current = null;
    setNavMode(null);
  }

  useEffect(() => {
    if (!navMode) {
      return undefined;
    }
    const life = new Terminator();
    life.ownAll(
      listen(window, 'blur', () => cancelNavDrag()),
      listen(window, 'keydown', (event) => {
        if ((event as KeyboardEvent).key === 'Escape') {
          cancelNavDrag();
        }
      })
    );
    return () => life.terminate();
  }, [navMode]);

  function beginPan(event: ReactPointerEvent<HTMLElement>) {
    event.preventDefault();
    event.stopPropagation();
    navDrag.current = { kind: 'pan', lastX: event.clientX, lastY: event.clientY };
    setNavMode('pan');
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }

  function beginRulerZoom(event: ReactPointerEvent<HTMLElement>) {
    event.preventDefault();
    event.stopPropagation();
    const element = scroller.current;
    const box = element?.getBoundingClientRect();
    const visibleWidth = Math.max(0, (element?.clientWidth || viewport.width) - inset);
    const anchorPx = clamp(event.clientX - (box?.left ?? 0) - inset, 0, visibleWidth);
    const latest = viewRef.current;
    const currentLeft = detachedScroll
      ? latest.scrollLeft
      : (element?.scrollLeft ?? latest.scrollLeft);
    navDrag.current = {
      kind: 'zoomX',
      startX: event.clientX,
      startY: event.clientY,
      startZoom: latest.pixelsPerQuarter,
      anchorPx,
      musicalAnchor: (currentLeft + anchorPx) / latest.pixelsPerQuarter,
    };
    setNavMode('zoomX');
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }

  function beginGutterZoom(event: ReactPointerEvent<HTMLElement>) {
    event.preventDefault();
    event.stopPropagation();
    const element = scroller.current;
    const box = element?.getBoundingClientRect();
    const viewHeight = element?.clientHeight || viewport.height;
    const visibleHeight = Math.max(0, viewHeight - RULER_HEIGHT);
    const anchorPx = clamp(event.clientY - (box?.top ?? 0) - RULER_HEIGHT, 0, visibleHeight);
    const latest = viewRef.current;
    const currentTop = detachedScroll ? latest.scrollTop : (element?.scrollTop ?? latest.scrollTop);
    navDrag.current = {
      kind: 'zoomY',
      startX: event.clientX,
      startY: event.clientY,
      startZoom: latest.pixelsPerSemitone,
      anchorPx,
      anchorRow: (currentTop + anchorPx) / latest.pixelsPerSemitone,
    };
    setNavMode('zoomY');
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }

  function beginRulerSeek(event: ReactPointerEvent<HTMLElement>) {
    event.preventDefault();
    event.stopPropagation();
    navDrag.current = {
      kind: 'seek',
      startX: event.clientX,
      startY: event.clientY,
    };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }

  function beginLoopDrag(event: ReactPointerEvent<HTMLElement>, widthPx: number) {
    if (!loopBand || !onLoopChange) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const box = event.currentTarget.getBoundingClientRect();
    const localX = event.clientX - box.left;
    const edgePx = Math.min(8, widthPx / 3);
    const mode: 'start' | 'end' | 'body' =
      localX <= edgePx ? 'start' : localX >= widthPx - edgePx ? 'end' : 'body';
    navDrag.current = {
      kind: 'loop',
      mode,
      startX: event.clientX,
      startLoopStart: loopBand.start,
      startLoopEnd: loopBand.end,
    };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }

  function moveNavDrag(event: ReactPointerEvent<HTMLElement>) {
    const nav = navDrag.current;
    if (!nav) {
      return false;
    }
    if (nav.kind === 'seek') {
      return true;
    }
    if (nav.kind === 'loop') {
      if (!onLoopChange) {
        return true;
      }
      const deltaQ = (event.clientX - nav.startX) / viewRef.current.pixelsPerQuarter;
      const minLen = Math.min(0.25, snapUnit || 0.25);
      if (nav.mode === 'start') {
        const nextStart = Math.max(
          0,
          Math.min(
            nav.startLoopEnd - minLen,
            snapTimeRef.current(nav.startLoopStart + deltaQ, event.shiftKey)
          )
        );
        onLoopChange({ start: nextStart, end: nav.startLoopEnd });
      } else if (nav.mode === 'end') {
        const nextEnd = Math.max(
          nav.startLoopStart + minLen,
          snapTimeRef.current(nav.startLoopEnd + deltaQ, event.shiftKey)
        );
        onLoopChange({ start: nav.startLoopStart, end: nextEnd });
      } else {
        const span = nav.startLoopEnd - nav.startLoopStart;
        const nextStart = Math.max(
          0,
          snapTimeRef.current(nav.startLoopStart + deltaQ, event.shiftKey)
        );
        onLoopChange({ start: nextStart, end: nextStart + span });
      }
      return true;
    }
    if (nav.kind === 'pan') {
      const dx = event.clientX - nav.lastX;
      const dy = event.clientY - nav.lastY;
      nav.lastX = event.clientX;
      nav.lastY = event.clientY;
      scrollBy(-dx, -dy);
      return true;
    }
    if (nav.kind === 'zoomX') {
      const dy = event.clientY - nav.startY;
      const dx = event.clientX - nav.startX;
      const signed = invertZoomDrag ? -dy : dy;
      const pixelsPerQuarter = clamp(
        nav.startZoom * Math.exp(signed * ZOOM_DRAG_SENSITIVITY),
        minTimeZoom,
        maxTimeZoom
      );
      changeView({
        pixelsPerQuarter,
        scrollLeft: clampLeft(
          nav.musicalAnchor * pixelsPerQuarter - (nav.anchorPx + dx),
          pixelsPerQuarter
        ),
        framed: true,
      });
      return true;
    }
    const element = scroller.current;
    const viewHeight = element?.clientHeight || viewport.height;
    const dx = event.clientX - nav.startX;
    const dy = event.clientY - nav.startY;
    const signed = invertZoomDrag ? -dx : dx;
    const pixelsPerSemitone = clamp(
      nav.startZoom * Math.exp(signed * ZOOM_DRAG_SENSITIVITY),
      minPitchZoom,
      maxPitchZoom
    );
    const longest = viewHeight
      ? Math.max(0, axis.rowCount * pixelsPerSemitone + RULER_HEIGHT - viewHeight)
      : Infinity;
    changeView({
      pixelsPerSemitone,
      scrollTop: clamp(nav.anchorRow * pixelsPerSemitone - (nav.anchorPx + dy), 0, longest),
      framed: true,
    });
    return true;
  }

  function endNavDrag(event?: ReactPointerEvent<HTMLElement>) {
    const nav = navDrag.current;
    if (!nav) {
      return false;
    }
    if ((nav.kind === 'zoomX' || nav.kind === 'seek') && onSeek && event) {
      const moved = Math.hypot(event.clientX - nav.startX, event.clientY - nav.startY);
      if (moved < 4) {
        const box = event.currentTarget.getBoundingClientRect();
        const x = event.clientX - box.left + layout.origin;
        const raw = Math.max(0, x / viewRef.current.pixelsPerQuarter);
        onSeek(Math.max(0, snapTimeRef.current(raw, event.shiftKey)));
      }
    }
    cancelNavDrag();
    return true;
  }

  return {
    scroller,
    rootRef,
    bodyRef,
    gutterRef,
    barRef,
    viewport,
    scrollbarWidth,
    navDrag,
    navMode,
    writtenTops,
    viewRef,
    inset,
    visibleQuarters,
    timelineWidthAt,
    timelineWidth,
    clampLeft,
    barRange,
    isWindowedTimeline,
    layout,
    contentWidth,
    atX,
    spanOf,
    quarters,
    loopSpan,
    pitchHeight,
    playheadX,
    playheadSpan,
    laneMetrics,
    changeView,
    fitNotes,
    centerPlayhead,
    zoomTime,
    zoomPitch,
    cancelNavDrag,
    beginPan,
    beginRulerZoom,
    beginGutterZoom,
    beginRulerSeek,
    beginLoopDrag,
    moveNavDrag,
    endNavDrag,
  };
}
