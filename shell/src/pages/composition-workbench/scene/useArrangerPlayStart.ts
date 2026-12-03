import { useEffect, useMemo, useRef, type MouseEvent, type PointerEvent } from 'react';
import { transportStore } from '../audio/transportStore';
import { rationalToNumber, type Rational } from '../musicalTime';
import { readSceneSession } from './sceneSession';

/** A press that moves this far (px) is a drag, not a click. */
const CLICK_SLOP_PX = 4;

/**
 * The Arranger's play start (fixes-2 M11 rows 7 to 9): a plain click on empty lane space sets it, and it follows the
 * selected clip's world start on a change of the selection or of that clip's start only, so a click in between wins.
 * A move or a left-edge resize that changes the start moves it on release; a right-edge resize does not. While
 * playing it moves the marker only (`requestPlayStart`).
 */
export function useArrangerPlayStart(
  selectedId: string | null,
  placed: ReadonlyMap<string, { world: Rational }>,
  snappedQuartersAt: (clientX: number, shiftKey: boolean) => number,
  /** Called on a plain click on empty lane space (the Time tool uses it to deselect). */
  onEmptyClick?: () => void
) {
  const pressRef = useRef<{ x: number; y: number } | null>(null);
  const skipFollowRef = useRef<string | null>(null);
  const followedRef = useRef<{ id: string | null; start: number | null }>({
    id: selectedId,
    start: null,
  });
  const clipStart = useMemo(() => {
    const item = selectedId === null ? undefined : placed.get(selectedId);
    return item === undefined ? null : rationalToNumber(item.world);
  }, [placed, selectedId]);

  useEffect(() => {
    const previous = followedRef.current;
    followedRef.current = { id: selectedId, start: clipStart };
    if (clipStart === null || (previous.id === selectedId && previous.start === clipStart)) {
      return;
    }
    if (skipFollowRef.current === selectedId) {
      skipFollowRef.current = null;
      return;
    }
    // First sight of a selection restored on mount: the remembered play start stays.
    if (previous.id === selectedId && previous.start === null) {
      return;
    }
    // "Play start follows selection" off (W-146): clips only select. Read here, not subscribed: a flip redraws
    // nothing, and turning it back on moves nothing until the next selection or start change.
    if (!readSceneSession().playStartFollowsSelection) {
      return;
    }
    transportStore.requestPlayStart(clipStart);
  }, [selectedId, clipStart]);

  return {
    onPointerDownCapture: (event: PointerEvent<HTMLElement>) => {
      pressRef.current = { x: event.clientX, y: event.clientY };
    },
    /** Click on a lane cell itself (Master and returns included), not on a clip or a header. */
    onClick: (event: MouseEvent<HTMLElement>) => {
      const target = event.target;
      const cell = target instanceof Element ? target.closest('[role="gridcell"]') : null;
      const press = pressRef.current;
      pressRef.current = null;
      if (!cell || cell !== event.target || event.button !== 0) {
        return;
      }
      if (press && Math.hypot(event.clientX - press.x, event.clientY - press.y) >= CLICK_SLOP_PX) {
        return;
      }
      transportStore.requestPlayStart(snappedQuartersAt(event.clientX, event.shiftKey));
      onEmptyClick?.();
    },
    /**
     * A single click on a clip with the Time tool: the marker goes to the click, not to the clip's start,
     * and the caller then selects the clip (that selection must not pull the marker to the start, so the
     * follow effect skips it once). True for a click (not a drag).
     */
    onBlockClick: (event: MouseEvent<HTMLElement>, id: string): boolean => {
      const press = pressRef.current;
      if (event.button !== 0) {
        return false;
      }
      if (press && Math.hypot(event.clientX - press.x, event.clientY - press.y) >= CLICK_SLOP_PX) {
        return false;
      }
      skipFollowRef.current = id === selectedId ? null : id;
      transportStore.requestPlayStart(snappedQuartersAt(event.clientX, event.shiftKey));
      return true;
    },
  };
}
