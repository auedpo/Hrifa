import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import { EditorPalette, shortcutMatch, type EditorTool } from '../../../components/EditorPalette';
import { SAFE_TIMELINE_WIDTH } from '../../../components/PianoRoll/timelineLayout';
import { toolCursorStyle } from '../../../components/PianoRoll/toolCursors';
import { listen } from '../../../lib/core';
import { transportStore } from '../audio/transportStore';
import { NAME_REM } from './arrangerController';
import {
  followStep,
  initialFollow,
  type FollowEvent,
  type FollowMode,
  type FollowState,
} from './arrangerFollow';
import { baseTools } from './notesEditorController';
import rollClasses from '../../../components/PianoRoll/PianoRoll.module.css';

/** The Arranger's tools: the note editor's first two (same labels, digits and icons), one strip per panel. */
export const arrangerTools: EditorTool[] = baseTools.filter(
  (tool) => tool.id === 'pointer' || tool.id === 'time'
);

export type ArrangerToolId = 'pointer' | 'time';

/** The lane area's tool marker and the note editor's cursor art (toolCursors.ts); the CSS reads both. */
export function arrangerToolProps(tool: ArrangerToolId) {
  return { 'data-tool': tool, style: toolCursorStyle };
}

const NO_ACTIONS_CONTEXT = { selectedIds: [] };

/** The vertical strip at the panel's right edge (the note editor's own component). */
export function ArrangerToolStrip({
  tool,
  onTool,
}: {
  tool: ArrangerToolId;
  onTool(tool: ArrangerToolId): void;
}) {
  return (
    <EditorPalette
      tools={arrangerTools}
      activeTool={tool}
      onToolChange={(id) => onTool(id === 'time' ? 'time' : 'pointer')}
      context={NO_ACTIONS_CONTEXT}
    />
  );
}

/**
 * The tool a key selects. Like the note editor, this runs from the panel's own key handler, so only
 * the panel that has focus (the one last clicked in) takes the digit; a text field never does.
 */
export function arrangerToolForKey(event: KeyboardEvent<HTMLElement>): ArrangerToolId | undefined {
  const target = event.target;
  if (
    target instanceof HTMLElement &&
    (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
  ) {
    return undefined;
  }
  const id = shortcutMatch(arrangerTools, event)?.id;
  if (id === 'time' || id === 'pointer') {
    return id;
  }
  return undefined;
}

export interface ArrangerRange {
  start: number;
  end: number;
}

/**
 * Time Selection drawing: a drag on the lanes (not on the ruler) with the Time tool makes a range, in
 * quarters, snapped like a lane click. It only shows; nothing acts on it yet. A press with no
 * movement clears it.
 */
export function useArrangerTimeSelection(
  tool: ArrangerToolId,
  snappedQuartersAt: (clientX: number, shiftKey: boolean) => number
) {
  const [range, setRange] = useState<ArrangerRange | null>(null);
  const anchorRef = useRef<number | null>(null);
  const liveRef = useRef<ArrangerRange | null>(null);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    if (!dragging) {
      return undefined;
    }
    const stop = listen(window, 'pointerup', () => {
      anchorRef.current = null;
      setDragging(false);
      const done = liveRef.current;
      const drawn = done !== null && done.end > done.start;
      setRange(drawn ? done : null);
      if (drawn) {
        // The marker always goes to the left edge of a time selection.
        transportStore.requestPlayStart(done.start);
      }
    });
    return () => stop.terminate();
  }, [dragging]);

  return {
    range,
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      const target = event.target;
      if (
        tool !== 'time' ||
        event.button !== 0 ||
        !(target instanceof Element) ||
        target.closest('[role="gridcell"], [role="button"]') === null ||
        target.closest('[data-lane], [data-master-row]') === null
      ) {
        return;
      }
      anchorRef.current = snappedQuartersAt(event.clientX, event.shiftKey);
      liveRef.current = { start: anchorRef.current, end: anchorRef.current };
      setRange(liveRef.current);
      setDragging(true);
    },
    onPointerMove: (event: PointerEvent<HTMLElement>) => {
      const anchor = anchorRef.current;
      if (anchor === null) {
        return;
      }
      const here = snappedQuartersAt(event.clientX, event.shiftKey);
      liveRef.current = { start: Math.min(anchor, here), end: Math.max(anchor, here) };
      setRange(liveRef.current);
    },
  };
}

/** The range band, drawn with the note editor's own band class so the two look the same. */
export function ArrangerTimeBand({
  range,
  px,
  layout,
}: {
  range: ArrangerRange | null;
  px: number;
  layout: { origin: number; width: number };
}) {
  if (range === null || range.end <= range.start) {
    return null;
  }
  const from = Math.max(0, range.start * px - layout.origin);
  const to = Math.min(layout.width, range.end * px - layout.origin);
  if (to <= from) {
    return null;
  }
  return (
    <span
      className={rollClasses.range}
      data-testid="arranger-time-range"
      aria-hidden="true"
      style={{
        left: `calc(${NAME_REM}rem + ${from}px)`,
        width: to - from,
        zIndex: 3,
      }}
    />
  );
}

/**
 * Everything the Arranger panel needs from its tools in one place: the tool (its own state, default
 * Pointer), the Time Selection drawing, the lane-area props (the tool marker, the note editor's cursor
 * art and the drawing handlers), the digit-key handler, the strip and the band.
 */
export function useArrangerTools(
  snappedQuartersAt: (clientX: number, shiftKey: boolean) => number
) {
  const [tool, setTool] = useState<ArrangerToolId>('pointer');
  const timeSel = useArrangerTimeSelection(tool, snappedQuartersAt);
  return {
    tool,
    /** On the scroller: the tool marker and cursor art. */
    scrollerProps: arrangerToolProps(tool),
    contentProps: {
      onPointerDown: timeSel.onPointerDown,
      onPointerMove: timeSel.onPointerMove,
    },
    /** True when the key was a tool digit (and was taken). */
    onKey: (event: KeyboardEvent<HTMLElement>): boolean => {
      const next = arrangerToolForKey(event);
      if (next) {
        event.preventDefault();
        setTool(next);
      }
      return next !== undefined;
    },
    strip: <ArrangerToolStrip tool={tool} onTool={setTool} />,
    band: (px: number, layout: { origin: number; width: number }) => (
      <ArrangerTimeBand range={timeSel.range} px={px} layout={layout} />
    ),
  };
}

/**
 * The Follow playback switch (default on) and its mode (default Page), both local to the panel. While
 * playing, Page flips the view when the playhead leaves the lane; Continuous keeps the playhead at 40%
 * of the lane (state machine: `followStep`). A real user scroll or zoom pauses it for the rest of that
 * play; every Play start, toggle and mode change resumes. Driven by the play position the playhead
 * already reads each frame. A continuous scroll sets the scroller's own `scrollLeft` (the panel's
 * scroll handler keeps its logical position in sync, as for a wheel scroll), so no React state changes
 * per frame; only a windowed timeline (over 4M px) goes through `commit`.
 */
export function useArrangerFollow({
  pxPerQuarter,
  scrollRef,
  visibleWidth,
  maxScroll,
  scrollerRef,
  commit,
}: {
  pxPerQuarter: number;
  scrollRef: { current: number };
  visibleWidth: number;
  maxScroll: number;
  scrollerRef: { current: HTMLElement | null };
  commit: (scrollLeft: number) => void;
}) {
  const [on, setOn] = useState(true);
  const [mode, setModeState] = useState<FollowMode>('page');
  const machine = useRef<FollowState>(initialFollow);
  const live = useRef({ pxPerQuarter, visibleWidth, maxScroll, commit });
  const lastPx = useRef(pxPerQuarter);
  const send = useCallback((event: FollowEvent) => {
    const out = followStep(machine.current, event);
    machine.current = out.state;
    return out.scrollLeft;
  }, []);
  useEffect(() => {
    live.current = { pxPerQuarter, visibleWidth, maxScroll, commit };
    if (lastPx.current !== pxPerQuarter) {
      lastPx.current = pxPerQuarter;
      send({ type: 'userScroll' });
    }
  });
  const onPosition = useCallback(
    (quarters: number | null) => {
      if (quarters === null) {
        return;
      }
      const now = live.current;
      const next = send({
        type: 'frame',
        here: scrollRef.current,
        visibleWidth: now.visibleWidth,
        playheadPx: quarters * now.pxPerQuarter,
        maxScroll: now.maxScroll,
      });
      if (next === null) {
        return;
      }
      const scroller = scrollerRef.current;
      const windowed = now.maxScroll + now.visibleWidth > SAFE_TIMELINE_WIDTH;
      if (machine.current.mode === 'continuous' && scroller && !windowed) {
        scrollRef.current = next;
        scroller.scrollLeft = next;
      } else {
        now.commit(next);
      }
    },
    [scrollRef, scrollerRef, send]
  );
  return {
    on,
    mode,
    onPosition,
    onPlayStart: () => {
      send({ type: 'playStart' });
    },
    onUserScroll: () => {
      send({ type: 'userScroll' });
    },
    toggle: () => {
      send({ type: 'toggle' });
      setOn(machine.current.on);
    },
    setMode: (next: FollowMode) => {
      send({ type: 'mode', mode: next });
      setModeState(next);
    },
  };
}
