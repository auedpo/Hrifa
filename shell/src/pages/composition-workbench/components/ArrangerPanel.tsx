import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type WheelEvent,
} from 'react';
import { Menu, Popover, Text } from '@mantine/core';
import { gridWindow } from '../../../components/PianoRoll/grid';
import {
  adaptiveBands,
  formatGridLevel,
  gridDensity,
  gridLevel,
} from '../../../components/PianoRoll/gridDensity';
import { HorizontalScrollbar } from '../../../components/PianoRoll/HorizontalScrollbar';
import { clampScrollLeft, scrollRange } from '../../../components/PianoRoll/scrollSync';
import { layerSpan, timelineLayout } from '../../../components/PianoRoll/timelineLayout';
import { Button, MuteButton, SoloButton } from '../../../ui';
import { useAudioEngine } from '../audio/AudioEngineProvider';
import { useCompositionSettings } from '../compositionSettings';
import { EnsureDataBlockOps } from '../dataBlockOps';
import { newDataBlockId } from '../desk';
import { compareRational, rationalToNumber, subtractRational, type Rational } from '../musicalTime';
import { applyDrop, dropLanding, laneAtY } from '../scene/arrangerDrop';
import {
  DRAG_THRESHOLD_PX,
  PIXELS_PER_QUARTER,
  beatStep,
  clampArrangerZoom,
  dragCancel,
  dragLive,
  dragMove,
  dragOutcome,
  dragRelease,
  dragStart,
  dragStep,
  playheadQuarters,
  quartersToPx,
  sceneLengthQuarters,
  sharedEdgeOutcome,
  type DragKind,
  type DragState,
} from '../scene/arrangerGeometry';
import { arrangerEntries, touchingPairs } from '../scene/arrangerLanes';
import {
  PREVIEW_HEIGHT,
  groupEventsByObject,
  previewRects,
  rectsToPath,
  toPreviewNotes,
} from '../scene/arrangerPreview';
import {
  childTicks,
  connectorPath,
  laneBoxes,
  linkedIds,
  relationLinks,
  selectedLinks,
  subLaneBottom,
  subLaneTop,
} from '../scene/arrangerRelations';
import {
  duplicateObject,
  duplicateObjectLinked,
  resizeSharedEdge,
  setGainDb,
  setMute,
  setSolo,
  setTimeSpan,
  type SceneOpResult,
} from '../scene/sceneOps';
import { ROW_HEIGHT_MAX_REM, ROW_HEIGHT_MIN_REM, rowHeightRem } from '../scene/sceneSession';
import {
  TRACK_COLORS,
  chainPlacement,
  objectChain,
  objectDataOf,
  type ObjectData,
  type ObjectMapping,
} from '../scene/sceneTypes';
import { sharedDataOf } from '../scene/sharedData';
import { reorderMemberInScene, setTrackColor } from '../scene/trackOps';
import { useSceneAudioSync } from '../scene/useSceneAudioSync';
import {
  useSceneEvaluation,
  useScenePlayback,
  useScenePreviewEvaluation,
} from '../scene/useScenePlayback';
import { isValidMeter, parseMeter } from '../transport';
import { useSceneEditor } from './ScenePanels';
import { VuGainPill } from './VuGainPill';
import classes from './ArrangerPanel.module.css';

/**
 * The Arranger (workbench O2b, Tracks in TK2, W-82). A thin band per Collection (name, fold, mute) with
 * its Tracks indented below; ONE lane per Track (empty ones too); the objects on a Track are the blocks on
 * its lane, and objects that overlap in time (a parent and its children, or anything the human drops on
 * another) draw on automatic sub-lanes that appear only when needed. It follows Bitwig's Arranger Timeline for dragging and snapping (drag a block to move it
 * freely, drag an edge to resize, snap to the beat grid, Shift turns snapping off). It reads and writes
 * through the same editor as the Outliner and Properties (`useSceneEditor`): a drag shows from local
 * state and is ONE commit on release.
 */

/** The name column's width in rem (the CSS uses the same). */
const NAME_REM = 14;

/** The gap above and below a block inside its sub-lane, in rem (the same value the CSS had). */
const BLOCK_GAP_REM = 0.15;

/** The height of a Collection band in rem. */
const BAND_REM = 1.5;

/** Sensitivity for vertical ruler drag-zoom (matching PianoRoll). */
const ZOOM_DRAG_SENSITIVITY = 0.008;
const ZOOM_WHEEL_SENSITIVITY = 0.002;
/** Fixed SVG coordinate scale for block previews (viewBox scales vectors on zoom without recomputing paths). */
const PREVIEW_PX_PER_QUARTER = 128;
const WHEEL_ZOOM_COMMIT_MS = 150;

/** One object's placement: world start and duration, plus the objects from itself up its parents. */
interface PlacedRowObject {
  key: string;
  world: Rational;
  relative: Rational;
  duration: Rational;
  offset: Rational;
  mapping: ObjectMapping;
  chain: { id: string; data: ObjectData }[];
}

/** A block's pixel box. */
interface Geometry {
  left: number;
  width: number;
}

/** A body drag's vertical part: where it began, where the pointer is, and the lane under it. */
interface MoveExtra {
  startY: number;
  y: number;
  over: string | null;
}

/** A drag of the edge two touching blocks share. */
interface SharedDrag {
  leftId: string;
  rightId: string;
  edge: Rational;
  leftStart: Rational;
  rightEnd: Rational;
  startX: number;
  deltaPx: number;
  shift: boolean;
  moved: boolean;
}

function newEnv() {
  return { newId: newDataBlockId, now: new Date().toISOString() };
}

export function ArrangerPanel() {
  return (
    <EnsureDataBlockOps>
      <ArrangerBody />
    </EnsureDataBlockOps>
  );
}

function ArrangerBody() {
  const editor = useSceneEditor();
  const { blocks, scene, rows, writable, session, updateSession } = editor;
  useSceneAudioSync(blocks, scene?.id ?? null);
  const { settings } = useCompositionSettings();
  const meter = settings.transport.meter;
  const [drag, setDrag] = useState<DragState | null>(null);
  const [moveExtra, setMoveExtra] = useState<MoveExtra | null>(null);
  const [shared, setShared] = useState<SharedDrag | null>(null);
  const [message, setMessage] = useState('');
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const [colorTrackId, setColorTrackId] = useState<string | null>(null);
  const headerDragRef = useRef<string | null>(null);
  const [headerDrop, setHeaderDrop] = useState<{
    id: string;
    pos: 'before' | 'after' | 'into';
  } | null>(null);
  const [liveZoom, setLiveZoom] = useState<number | null>(null);
  const [viewportWidth, setViewportWidth] = useState(0);
  const [logicalScrollLeft, setLogicalScrollLeft] = useState(0);
  // A lane-height drag in progress (local until release, then kept in the viewer's session).
  const [rowDrag, setRowDrag] = useState<{
    id: string;
    startY: number;
    startRem: number;
    rem: number;
    count: number;
  } | null>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const zoomDragRef = useRef<{
    startX: number;
    startY: number;
    startZoom: number;
    anchorPx: number;
    musicalAnchor: number;
  } | null>(null);
  const loopDragRef = useRef<{
    mode: 'start' | 'end' | 'body';
    startX: number;
    startStart: number;
    startEnd: number;
  } | null>(null);
  const laneEls = useRef(new Map<string, HTMLElement>());
  const laneRectsRef = useRef<Array<{ id: string; top: number; bottom: number }> | null>(null);
  const wheelZoomCommitRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const liveScrollLeftRef = useRef(0);
  const programmaticScrollRef = useRef(false);
  const pxPerQuarter = liveZoom ?? session.arrangerZoom;
  const latestZoomRef = useRef(pxPerQuarter);
  latestZoomRef.current = pxPerQuarter;

  const [rem, setRem] = useState<number>(() =>
    typeof document !== 'undefined' && typeof getComputedStyle === 'function'
      ? Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
      : 16
  );

  useEffect(() => {
    const readRem = () => {
      const next = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      setRem((current) => (current === next ? current : next));
    };
    readRem();
    globalThis.addEventListener('resize', readRem);
    return () => globalThis.removeEventListener('resize', readRem);
  }, []);

  useEffect(
    () => () => {
      if (wheelZoomCommitRef.current !== null) {
        globalThis.clearTimeout(wheelZoomCommitRef.current);
        wheelZoomCommitRef.current = null;
      }
    },
    []
  );

  useEffect(() => {
    const element = scrollerRef.current;
    if (!element) {
      return undefined;
    }
    const measure = () => setViewportWidth(element.clientWidth);
    measure();
    if (typeof ResizeObserver === 'undefined') {
      return undefined;
    }
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const evaluation = useSceneEvaluation(blocks, scene?.id ?? null);
  const previewEvaluation = useScenePreviewEvaluation(blocks, scene?.id ?? null);
  const playback = useScenePlayback(scene?.id ?? null, evaluation);
  const planQuarters = evaluation ? rationalToNumber(evaluation.plan.duration.quarterNotes) : 0;

  const byId = useMemo(() => new Map(blocks.map((block) => [block.id, block])), [blocks]);
  const step = beatStep(meter);

  /** The bands and lanes, from the COMMITTED placement only (a live drag never changes a lane's size). */
  const entries = useMemo(() => (scene ? arrangerEntries(blocks, scene.id) : []), [blocks, scene]);
  const lanes = useMemo(
    () => entries.flatMap((entry) => (entry.kind === 'track' ? [entry.lane] : [])),
    [entries]
  );
  const collapsed = useMemo(() => new Set(session.collapsedBands), [session.collapsedBands]);
  /** What is drawn: everything except what sits under a folded band. */
  const shownEntries = useMemo(
    () => entries.filter((entry) => !entry.ancestors.some((id) => collapsed.has(id))),
    [entries, collapsed]
  );
  const laneOf = useMemo(() => {
    const out = new Map<string, string>();
    lanes.forEach((lane) => lane.objects.forEach((object) => out.set(object.id, lane.id)));
    return out;
  }, [lanes]);

  /** Each object's placement. */
  const placed = useMemo(() => {
    const out = new Map<string, PlacedRowObject>();
    for (const lane of lanes) {
      for (const object of lane.objects) {
        const data = objectDataOf(byId.get(object.id));
        const chain = data ? objectChain(byId, object.id) : null;
        if (!data || chain === null || chain.length === 0) {
          continue;
        }
        out.set(object.id, {
          key: object.id,
          world: chainPlacement(chain).start,
          relative: data.timeSpan.start,
          duration: data.timeSpan.duration,
          offset: data.contentOffset,
          mapping: data.mapping,
          chain,
        });
      }
    }
    return out;
  }, [lanes, byId]);

  /**
   * Each object's note preview as one SVG path, from the committed placement. It reads the evaluation
   * that includes muted objects (they are drawn ghosted, not left empty), and depends on that and the
   * placement only (a live drag or zoom never recomputes it; SVG viewBox scales vectors smoothly).
   */
  const previews = useMemo(() => {
    const out = new Map<string, string>();
    if (!previewEvaluation) {
      return out;
    }
    const groups = groupEventsByObject(previewEvaluation.plan.events);
    for (const item of placed.values()) {
      const events = groups.get(item.key);
      if (!events || events.length === 0) {
        continue;
      }
      const notes = toPreviewNotes(events, rationalToNumber(item.world));
      const path = rectsToPath(
        previewRects(notes, rationalToNumber(item.duration), PREVIEW_PX_PER_QUARTER)
      );
      if (path !== '') {
        out.set(item.key, path);
      }
    }
    return out;
  }, [previewEvaluation, placed]);

  const touchingByLane = useMemo(() => {
    const out = new Map<string, ReturnType<typeof touchingPairs>>();
    for (const lane of lanes) {
      out.set(lane.id, touchingPairs(lane));
    }
    return out;
  }, [lanes]);

  /** Parent display: every parent to child link between blocks, and the ones the selection touches. */
  const links = useMemo(() => {
    const parentOf = new Map<string, string>();
    for (const item of placed.values()) {
      const parentId = item.chain[0].data.parentRef?.id;
      if (parentId !== undefined) {
        parentOf.set(item.key, parentId);
      }
    }
    return relationLinks(lanes, parentOf);
  }, [lanes, placed]);
  const shownLinks = useMemo(
    () => selectedLinks(links, session.selectedId),
    [links, session.selectedId]
  );
  const tinted = useMemo(() => linkedIds(shownLinks), [shownLinks]);
  /** Shared data (W-79): computed from the primary data refs only, nothing stored. */
  const sharing = useMemo(
    () =>
      sharedDataOf(
        blocks,
        lanes.flatMap((lane) => lane.objects.map((object) => object.id))
      ),
    [blocks, lanes]
  );
  const sharersOfSelected = useMemo(
    () =>
      new Set(session.selectedId === null ? [] : (sharing.get(session.selectedId)?.others ?? [])),
    [sharing, session.selectedId]
  );
  /** The name of each object's primary data-block, for the title bar. */
  const dataNameOf = useMemo(() => {
    const names = new Map<string, string>();
    for (const lane of lanes) {
      for (const object of lane.objects) {
        const dataId = objectDataOf(byId.get(object.id))?.primaryDataRef?.id;
        const name = dataId === undefined ? undefined : byId.get(dataId)?.name;
        if (name !== undefined) {
          names.set(object.id, name);
        }
      }
    }
    return names;
  }, [lanes, byId]);
  const parentNameOf = useMemo(() => {
    const names = new Map<string, string>();
    for (const link of links) {
      const parent = byId.get(link.parentId);
      if (parent) {
        names.set(link.childId, parent.name);
      }
    }
    return names;
  }, [links, byId]);

  // The live result of the drag in progress (local state only: nothing is written until release).
  const live = drag ? dragLive(drag, meter, pxPerQuarter) : null;
  const movedAny =
    drag !== null &&
    drag.kind === 'move' &&
    (drag.moved ||
      (moveExtra !== null && Math.abs(moveExtra.y - moveExtra.startY) >= DRAG_THRESHOLD_PX));
  const freeShiftPx =
    drag && movedAny
      ? Math.max(drag.deltaPx, -quartersToPx(drag.base.worldStart, pxPerQuarter))
      : 0;
  const sharedEdge = shared
    ? sharedEdgeOutcome(
        shared.edge,
        shared.leftStart,
        shared.rightEnd,
        shared.moved ? shared.deltaPx : 0,
        dragStep(meter, shared.shift),
        step,
        pxPerQuarter
      )
    : null;

  /**
   * An object's block: its world start and full width. While a resize is live, the chain is re-placed
   * with the dragged object's live span, so a moved parent carries its children, from local state only. A body drag is FREE:
   * the dragged block and the blocks under it follow the pointer by its exact distance.
   */
  function geometryOf(item: PlacedRowObject): Geometry {
    const base = (() => {
      if (drag && drag.kind === 'move' && movedAny && item.chain.some((l) => l.id === drag.id)) {
        let start = 0;
        for (let index = item.chain.length - 1; index >= 0; index -= 1) {
          const link = item.chain[index];
          start +=
            quartersToPx(link.data.timeSpan.start, pxPerQuarter) +
            (link.id === drag.id ? freeShiftPx : 0);
        }
        const width = quartersToPx(item.chain[0].data.timeSpan.duration, pxPerQuarter);
        return { left: start, width };
      }
      const chain =
        drag && live && drag.kind !== 'move' && item.chain.some((link) => link.id === drag.id)
          ? item.chain.map((link) =>
              link.id === drag.id
                ? {
                    ...link,
                    data: {
                      ...link.data,
                      timeSpan: { start: live.start, duration: live.duration },
                    },
                  }
                : link
            )
          : item.chain;
      const { start } = chainPlacement(chain);
      const { duration } = chain[0].data.timeSpan;
      return {
        left: quartersToPx(start, pxPerQuarter),
        width: quartersToPx(duration, pxPerQuarter),
      };
    })();
    if (shared && sharedEdge) {
      if (item.key === shared.leftId) {
        const width = quartersToPx(subtractRational(sharedEdge, item.world), pxPerQuarter);
        return { ...base, width };
      }
      if (item.key === shared.rightId) {
        const left = quartersToPx(sharedEdge, pxPerQuarter);
        const width = quartersToPx(subtractRational(shared.rightEnd, sharedEdge), pxPerQuarter);
        return { left, width };
      }
    }
    return base;
  }

  const liveEnd = useMemo(() => {
    let maxEnd = 0;
    for (const item of placed.values()) {
      const g = geometryOf(item);
      maxEnd = Math.max(maxEnd, g.left + g.width);
    }
    return maxEnd;
    // `geometryOf` reads `placed`, `pxPerQuarter`, `drag`, `moveExtra`, `shared`, `sharedEdge`, `live`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placed, pxPerQuarter, drag, moveExtra, shared, sharedEdge, live]);
  const lengthQuarters = sceneLengthQuarters(planQuarters, meter);
  const visibleLaneWidth = Math.max(0, viewportWidth - NAME_REM * rem);
  const lanePx = Math.max(
    lengthQuarters * pxPerQuarter,
    liveEnd + 4 * quartersToPx(step, pxPerQuarter),
    visibleLaneWidth
  );
  const clampedScrollLeft = clampScrollLeft(logicalScrollLeft, lanePx, visibleLaneWidth);
  const layout = timelineLayout(clampedScrollLeft, visibleLaneWidth, lanePx);
  const laneQuarters = lanePx / pxPerQuarter;
  const window = useMemo(
    () => gridWindow(clampedScrollLeft, visibleLaneWidth, pxPerQuarter, laneQuarters),
    [clampedScrollLeft, visibleLaneWidth, pxPerQuarter, laneQuarters]
  );
  const parsedMeter = useMemo(() => parseMeter(isValidMeter(meter) ? meter : '4/4'), [meter]);
  const gridLines = useMemo(
    () =>
      gridDensity({
        meter: parsedMeter,
        pixelsPerQuarter: pxPerQuarter,
        from: window.from,
        to: window.to,
        extent: laneQuarters,
        subLabels: true,
      }),
    [parsedMeter, pxPerQuarter, window.from, window.to, laneQuarters]
  );
  const barBands = useMemo(
    () =>
      adaptiveBands({
        meter: parsedMeter,
        pixelsPerQuarter: pxPerQuarter,
        from: window.from,
        to: window.to,
        extent: laneQuarters,
      }),
    [parsedMeter, pxPerQuarter, window.from, window.to, laneQuarters]
  );
  const gridBadge = useMemo(
    () => formatGridLevel(gridLevel(parsedMeter, undefined, pxPerQuarter)),
    [parsedMeter, pxPerQuarter]
  );

  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) {
      return;
    }
    if (!layout.windowed && !programmaticScrollRef.current) {
      return;
    }
    programmaticScrollRef.current = false;
    liveScrollLeftRef.current = clampedScrollLeft;
    const target = clampedScrollLeft - layout.origin;
    if (Math.abs(scroller.scrollLeft - target) > 1) {
      scroller.scrollLeft = target;
    }
  }, [clampedScrollLeft, layout.origin, layout.windowed]);

  function commitProgrammaticScroll(nextScroll: number) {
    programmaticScrollRef.current = true;
    liveScrollLeftRef.current = nextScroll;
    setLogicalScrollLeft(nextScroll);
  }

  function report(result: SceneOpResult) {
    setMessage(result.ok ? '' : result.error);
    return result;
  }

  /**
   * The Track lane under a pointer height (null: off the lanes). A press that has not moved up or down
   * yet stays on its own lane (no layout lookup).
   */
  function overLane(y: number, extra: MoveExtra, from: string | undefined): string | null {
    if (Math.abs(y - extra.startY) < DRAG_THRESHOLD_PX && from !== undefined) {
      return from;
    }
    const rects =
      laneRectsRef.current ??
      [...laneEls.current].map(([id, element]) => {
        const rect = element.getBoundingClientRect();
        return { id, top: rect.top, bottom: rect.bottom };
      });
    return laneAtY(y, rects);
  }

  function begin(
    event: PointerEvent<HTMLElement>,
    rowId: string,
    item: PlacedRowObject,
    kind: DragKind
  ) {
    if (event.button !== 0) {
      return;
    }
    updateSession({ selectedId: rowId });
    setMessage('');
    if (!writable) {
      return;
    }
    event.currentTarget.setPointerCapture?.(event.pointerId);
    laneRectsRef.current =
      kind === 'move'
        ? [...laneEls.current].map(([id, element]) => {
            const rect = element.getBoundingClientRect();
            return { id, top: rect.top, bottom: rect.bottom };
          })
        : null;
    setDrag(
      dragStart(
        item.key,
        kind,
        {
          worldStart: item.world,
          relativeStart: item.relative,
          duration: item.duration,
          contentOffset: item.offset,
          mapping: item.mapping,
        },
        event.clientX,
        event.shiftKey,
        null
      )
    );
    setMoveExtra(
      kind === 'move'
        ? {
            startY: event.clientY,
            y: event.clientY,
            over: laneOf.get(item.key) ?? null,
          }
        : null
    );
  }

  function move(event: PointerEvent<HTMLElement>) {
    if (drag) {
      setDrag(dragMove(drag, event.clientX, event.shiftKey));
      if (moveExtra) {
        const under = overLane(event.clientY, moveExtra, laneOf.get(drag.id));
        setMoveExtra({ ...moveExtra, y: event.clientY, over: under });
      }
    }
  }

  function end(event: PointerEvent<HTMLElement>) {
    if (!drag) {
      return;
    }
    const current = drag;
    const extra = moveExtra;
    const under =
      current.kind === 'move' && extra
        ? overLane(event.clientY, extra, laneOf.get(current.id))
        : null;
    laneRectsRef.current = null;
    setDrag(dragCancel());
    setMoveExtra(null);
    const { id, kind } = current;
    if (!placed.has(id)) {
      return;
    }
    if (kind === 'move') {
      const final = dragMove(current, event.clientX, event.shiftKey);
      const from = laneOf.get(id);
      if (!extra || from === undefined) {
        return;
      }
      const target = under;
      const travelled = final.moved || Math.abs(event.clientY - extra.startY) >= DRAG_THRESHOLD_PX;
      if (!travelled || target === null) {
        // A click, or released off the lanes: nothing is written and the block snaps back.
        return;
      }
      const outcome = dragOutcome(
        'move',
        final.base,
        final.deltaPx,
        dragStep(meter, event.shiftKey),
        step,
        null,
        pxPerQuarter
      );
      if (target === from && compareRational(outcome.start, final.base.relativeStart) === 0) {
        return;
      }
      // Lands where it was dropped (blocks may overlap on a Track); another Track's row moves it onto that
      // Track first, its time unchanged. ONE commit, one undo step.
      report(editor.commit((list) => applyDrop(list, id, from, target, outcome.start)));
      return;
    }
    const commit = dragRelease(current, event.clientX, event.shiftKey, meter, pxPerQuarter);
    if (commit === null) {
      return;
    }
    if (kind === 'resize-left') {
      report(
        editor.commit((list) =>
          setTimeSpan(list, id, {
            start: commit.start,
            duration: commit.duration,
            contentOffset: commit.contentOffset,
          })
        )
      );
    } else {
      report(editor.commit((list) => setTimeSpan(list, id, { duration: commit.duration })));
    }
  }

  function cancel() {
    laneRectsRef.current = null;
    setDrag(dragCancel());
    setMoveExtra(null);
  }

  function beginShared(
    event: PointerEvent<HTMLElement>,
    leftId: string,
    rightId: string,
    leftStart: Rational,
    rightEnd: Rational,
    edge: Rational
  ) {
    event.stopPropagation();
    if (event.button !== 0 || !writable) {
      return;
    }
    event.currentTarget.setPointerCapture?.(event.pointerId);
    setMessage('');
    setShared({
      leftId,
      rightId,
      edge,
      leftStart,
      rightEnd,
      startX: event.clientX,
      deltaPx: 0,
      shift: event.shiftKey,
      moved: false,
    });
  }

  function moveShared(event: PointerEvent<HTMLElement>) {
    if (shared) {
      const deltaPx = event.clientX - shared.startX;
      setShared({
        ...shared,
        deltaPx,
        shift: event.shiftKey,
        moved: shared.moved || Math.abs(deltaPx) >= DRAG_THRESHOLD_PX,
      });
    }
  }

  function endShared(event: PointerEvent<HTMLElement>) {
    if (!shared) {
      return;
    }
    const current = shared;
    setShared(null);
    const deltaPx = event.clientX - current.startX;
    if (!current.moved && Math.abs(deltaPx) < DRAG_THRESHOLD_PX) {
      return;
    }
    const landed = sharedEdgeOutcome(
      current.edge,
      current.leftStart,
      current.rightEnd,
      deltaPx,
      dragStep(meter, event.shiftKey),
      step,
      pxPerQuarter
    );
    if (compareRational(landed, current.edge) === 0) {
      return;
    }
    report(
      editor.commit((list) => resizeSharedEdge(list, current.leftId, current.rightId, landed, step))
    );
  }

  function beginRulerZoom(event: PointerEvent<HTMLElement>) {
    if (event.button !== 0) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const scroller = scrollerRef.current;
    const box = scroller?.getBoundingClientRect();
    const inset = NAME_REM * rem;
    const visibleWidth = Math.max(0, (scroller?.clientWidth || viewportWidth) - inset);
    const anchorPx = Math.min(visibleWidth, Math.max(0, event.clientX - (box?.left ?? 0) - inset));
    const currentScroll = clampScrollLeft(liveScrollLeftRef.current, lanePx, visibleLaneWidth);
    zoomDragRef.current = {
      startX: event.clientX,
      startY: event.clientY,
      startZoom: pxPerQuarter,
      anchorPx,
      musicalAnchor: (currentScroll + anchorPx) / pxPerQuarter,
    };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }

  function moveRulerZoom(event: PointerEvent<HTMLElement>) {
    const active = zoomDragRef.current;
    if (!active) {
      return;
    }
    const next = clampArrangerZoom(
      active.startZoom * Math.exp((event.clientY - active.startY) * ZOOM_DRAG_SENSITIVITY)
    );
    const nextLanePx = Math.max(
      lengthQuarters * next,
      liveEnd + 4 * quartersToPx(step, next),
      visibleLaneWidth
    );
    const targetAnchorPx = active.anchorPx + (event.clientX - active.startX);
    const nextScroll = clampScrollLeft(
      active.musicalAnchor * next - targetAnchorPx,
      nextLanePx,
      visibleLaneWidth
    );
    setLiveZoom(next);
    commitProgrammaticScroll(nextScroll);
  }

  function endRulerZoom(event: PointerEvent<HTMLElement>) {
    const active = zoomDragRef.current;
    if (!active) {
      return;
    }
    const moved = Math.hypot(event.clientX - active.startX, event.clientY - active.startY);
    zoomDragRef.current = null;
    if (moved < 4) {
      const scroller = scrollerRef.current;
      const box = scroller?.getBoundingClientRect();
      const inset = NAME_REM * rem;
      const visibleWidth = Math.max(0, (scroller?.clientWidth || viewportWidth) - inset);
      const clickPx = Math.min(visibleWidth, Math.max(0, event.clientX - (box?.left ?? 0) - inset));
      const currentScroll = clampScrollLeft(liveScrollLeftRef.current, lanePx, visibleLaneWidth);
      const rawQuarters = Math.max(0, (currentScroll + clickPx) / pxPerQuarter);
      const stepQ = rationalToNumber(step);
      const seekQuarters = event.shiftKey ? rawQuarters : Math.round(rawQuarters / stepQ) * stepQ;
      playback.seek(Math.max(0, seekQuarters));
      setLiveZoom(null);
      return;
    }
    const next = clampArrangerZoom(
      active.startZoom * Math.exp((event.clientY - active.startY) * ZOOM_DRAG_SENSITIVITY)
    );
    const nextLanePx = Math.max(
      lengthQuarters * next,
      liveEnd + 4 * quartersToPx(step, next),
      visibleLaneWidth
    );
    const targetAnchorPx = active.anchorPx + (event.clientX - active.startX);
    const nextScroll = clampScrollLeft(
      active.musicalAnchor * next - targetAnchorPx,
      nextLanePx,
      visibleLaneWidth
    );
    if (wheelZoomCommitRef.current !== null) {
      globalThis.clearTimeout(wheelZoomCommitRef.current);
      wheelZoomCommitRef.current = null;
    }
    setLiveZoom(null);
    commitProgrammaticScroll(nextScroll);
    if (next !== session.arrangerZoom) {
      updateSession({ arrangerZoom: next });
    }
  }

  function beginLoopDrag(event: PointerEvent<HTMLElement>, widthPx: number) {
    if (event.button !== 0) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const box = event.currentTarget.getBoundingClientRect();
    const localX = event.clientX - box.left;
    const edgePx = Math.min(8, widthPx / 3);
    const mode: 'start' | 'end' | 'body' =
      localX <= edgePx ? 'start' : localX >= widthPx - edgePx ? 'end' : 'body';
    loopDragRef.current = {
      mode,
      startX: event.clientX,
      startStart: playback.loop.startQuarters,
      startEnd: playback.loop.endQuarters,
    };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }

  function moveLoopDrag(event: PointerEvent<HTMLElement>) {
    const active = loopDragRef.current;
    if (!active) {
      return;
    }
    const deltaQ = (event.clientX - active.startX) / pxPerQuarter;
    const stepQ = rationalToNumber(step);
    const snapQ = (q: number) => (event.shiftKey ? q : Math.round(q / stepQ) * stepQ);
    const minLen = Math.min(0.25, stepQ || 0.25);
    if (active.mode === 'start') {
      const nextStart = Math.max(
        0,
        Math.min(active.startEnd - minLen, snapQ(active.startStart + deltaQ))
      );
      playback.setLoop({ startQuarters: nextStart, endQuarters: active.startEnd });
    } else if (active.mode === 'end') {
      const nextEnd = Math.max(active.startStart + minLen, snapQ(active.startEnd + deltaQ));
      playback.setLoop({ startQuarters: active.startStart, endQuarters: nextEnd });
    } else {
      const span = active.startEnd - active.startStart;
      const nextStart = Math.max(0, snapQ(active.startStart + deltaQ));
      playback.setLoop({ startQuarters: nextStart, endQuarters: nextStart + span });
    }
  }

  function endLoopDrag() {
    loopDragRef.current = null;
  }

  function cancelRulerZoom() {
    if (!zoomDragRef.current) {
      return;
    }
    zoomDragRef.current = null;
    setLiveZoom(null);
  }

  function onScrollerWheel(event: WheelEvent<HTMLDivElement>) {
    if (event.ctrlKey || event.metaKey) {
      event.preventDefault();
      const scroller = scrollerRef.current;
      const box = scroller?.getBoundingClientRect();
      const inset = NAME_REM * rem;
      const visibleWidth = Math.max(0, (scroller?.clientWidth || viewportWidth) - inset);
      const anchorPx = Math.min(
        visibleWidth,
        Math.max(0, event.clientX - (box?.left ?? 0) - inset)
      );
      const currentZoom = latestZoomRef.current;
      const currentScroll = clampScrollLeft(liveScrollLeftRef.current, lanePx, visibleLaneWidth);
      const musicalAnchor = (currentScroll + anchorPx) / currentZoom;
      const next = clampArrangerZoom(
        currentZoom * Math.exp(-event.deltaY * ZOOM_WHEEL_SENSITIVITY)
      );
      const nextLanePx = Math.max(
        lengthQuarters * next,
        liveEnd + 4 * quartersToPx(step, next),
        visibleLaneWidth
      );
      const nextScroll = clampScrollLeft(
        musicalAnchor * next - anchorPx,
        nextLanePx,
        visibleLaneWidth
      );
      latestZoomRef.current = next;
      setLiveZoom(next);
      commitProgrammaticScroll(nextScroll);
      if (wheelZoomCommitRef.current !== null) {
        globalThis.clearTimeout(wheelZoomCommitRef.current);
      }
      wheelZoomCommitRef.current = globalThis.setTimeout(() => {
        wheelZoomCommitRef.current = null;
        setLiveZoom(null);
        updateSession({ arrangerZoom: next });
      }, WHEEL_ZOOM_COMMIT_MS);
      return;
    }
    if (layout.windowed && (event.deltaX !== 0 || event.shiftKey)) {
      const delta = event.deltaX !== 0 ? event.deltaX : event.deltaY;
      commitProgrammaticScroll(
        clampScrollLeft(liveScrollLeftRef.current + delta, lanePx, visibleLaneWidth)
      );
    }
  }

  function beginRow(event: PointerEvent<HTMLElement>, laneId: string, count: number) {
    if (event.button !== 0) {
      return;
    }
    event.stopPropagation();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    const startRem = rowHeightRem(session, laneId);
    setRowDrag({ id: laneId, startY: event.clientY, startRem, rem: startRem, count });
  }

  function moveRow(event: PointerEvent<HTMLElement>) {
    if (rowDrag) {
      // The lane's bottom edge follows the pointer: the change is shared by its sub-lanes.
      const nextRem = rowDrag.startRem + (event.clientY - rowDrag.startY) / rem / rowDrag.count;
      setRowDrag({
        ...rowDrag,
        rem: Math.min(ROW_HEIGHT_MAX_REM, Math.max(ROW_HEIGHT_MIN_REM, nextRem)),
      });
    }
  }

  function endRow() {
    if (rowDrag && rowDrag.rem !== rowDrag.startRem) {
      updateSession({ rowHeights: { ...session.rowHeights, [rowDrag.id]: rowDrag.rem } });
    }
    setRowDrag(null);
  }

  function toggleFold(id: string) {
    updateSession({
      collapsedBands: collapsed.has(id)
        ? session.collapsedBands.filter((entry) => entry !== id)
        : [...session.collapsedBands, id],
    });
  }

  function toggleMute(id: string, mute: boolean) {
    report(editor.commit((list) => setMute(list, id, mute)));
  }

  function toggleSolo(id: string, solo: boolean, exclusive = false) {
    if (!scene) {
      return;
    }
    report(editor.commit((list) => setSolo(list, scene.id, id, solo, { exclusive })));
  }

  function changeGainDb(id: string, gainDb: number | null) {
    report(editor.commit((list) => setGainDb(list, id, gainDb), `${id}:gain`));
  }

  function resolveHeaderDropPos(
    element: HTMLElement,
    clientY: number,
    isCollection: boolean
  ): 'before' | 'after' | 'into' {
    const rect = element.getBoundingClientRect();
    if (rect.height <= 0) {
      return isCollection ? 'into' : 'before';
    }
    const rel = (clientY - rect.top) / rect.height;
    if (isCollection) {
      return rel < 0.28 ? 'before' : rel > 0.72 ? 'after' : 'into';
    }
    return rel < 0.5 ? 'before' : 'after';
  }

  function handleHeaderDrop(targetId: string, pos: 'before' | 'after' | 'into') {
    const draggedId = headerDragRef.current;
    headerDragRef.current = null;
    setHeaderDrop(null);
    if (!writable || !draggedId || draggedId === targetId) {
      return;
    }
    report(editor.commit((list) => reorderMemberInScene(list, draggedId, targetId, pos)));
  }

  function openMenu(event: MouseEvent<HTMLElement>, id: string) {
    event.preventDefault();
    updateSession({ selectedId: id });
    setMenu({ id, x: event.clientX, y: event.clientY });
  }

  function duplicate(id: string, linked: boolean) {
    const result = report(
      editor.commit((list) =>
        linked ? duplicateObjectLinked(list, newEnv(), id) : duplicateObject(list, newEnv(), id)
      )
    );
    if (result.ok && result.created[0]) {
      updateSession({ selectedId: result.created[0] });
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (
      (event.key === ' ' || event.code === 'Space') &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey
    ) {
      const target = event.target as HTMLElement | null;
      if (
        !target ||
        (!target.isContentEditable &&
          !['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(target.tagName))
      ) {
        event.preventDefault();
        void playback.toggle();
        return;
      }
    }
    // Delete removes the selected object through the Outliner's path (children keep their place).
    if (
      event.key === 'Delete' &&
      writable &&
      session.selectedId !== null &&
      placed.has(session.selectedId)
    ) {
      event.preventDefault();
      report(editor.remove(session.selectedId));
    }
  }

  /** A block's live left edge in pixels (it follows a drag), for the ticks and the connectors. */
  const startPx = (id: string) => {
    const item = placed.get(id);
    return item === undefined ? undefined : geometryOf(item).left;
  };
  // The dashed connectors of the selection, in pixels from the lanes' top left (drawn over the lanes).
  const boxes = useMemo(
    () =>
      laneBoxes(
        shownEntries.map((entry) =>
          entry.kind === 'band'
            ? { id: entry.band.id, subLanes: 0, fixedRem: BAND_REM }
            : { id: entry.lane.id, subLanes: entry.lane.subLanes }
        ),
        (laneId) => (rowDrag && rowDrag.id === laneId ? rowDrag.rem : rowHeightRem(session, laneId))
      ),
    [shownEntries, rowDrag, session]
  );
  const connectors = useMemo(
    () =>
      shownLinks.flatMap((link) => {
        const parentBox = boxes.get(link.parentLane);
        const childBox = boxes.get(link.childLane);
        const item = placed.get(link.childId);
        const x = item === undefined ? undefined : geometryOf(item).left;
        const span = x === undefined ? null : layerSpan(layout, x, 0);
        if (!parentBox || !childBox || !span) {
          return [];
        }
        // From the tick at the child's start on the parent's bottom edge to the child's start corner (its top
        // edge when it is below the parent, its bottom edge when above).
        const fromY = subLaneBottom(parentBox, link.parentSubLane);
        const toTop = subLaneTop(childBox, link.childSubLane);
        const toY = toTop >= fromY ? toTop : subLaneBottom(childBox, link.childSubLane);
        return [
          {
            key: `${link.parentId}|${link.childId}`,
            // +0.5: a 1 px stroke is centered on its x, so this puts it on the child's first pixel column.
            d: connectorPath(
              { x: span.left + 0.5, y: fromY * rem },
              { x: span.left + 0.5, y: toY * rem }
            ),
          },
        ];
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      shownLinks,
      boxes,
      placed,
      layout,
      drag,
      moveExtra,
      shared,
      sharedEdge,
      live,
      pxPerQuarter,
      rem,
    ]
  );

  // The faint outline of where a body drag will land on ANOTHER Track, and the lane it is over.
  let landing: { laneId: string; left: number; width: number } | null = null;
  if (drag && drag.kind === 'move' && movedAny && moveExtra?.over) {
    const from = laneOf.get(drag.id);
    if (from !== undefined && moveExtra.over !== from) {
      const outcome = dragOutcome(
        'move',
        drag.base,
        drag.deltaPx,
        dragStep(meter, drag.shift),
        step,
        null,
        pxPerQuarter
      );
      const world = dropLanding(blocks, drag.id, from, moveExtra.over, outcome.start);
      if (world) {
        landing = {
          laneId: moveExtra.over,
          left: quartersToPx(world, pxPerQuarter),
          width: quartersToPx(drag.base.duration, pxPerQuarter),
        };
      }
    }
  }
  const landingSpan = landing ? layerSpan(layout, landing.left, landing.width) : null;
  const targetLane = movedAny ? (moveExtra?.over ?? null) : null;
  const menuObject = menu ? rows.find((row) => row.id === menu.id) : undefined;
  const zoomPercent = Math.round((pxPerQuarter / PIXELS_PER_QUARTER) * 100);

  return (
    <section className={classes.panel} aria-label="Arranger">
      <div className={classes.bar}>
        <Button
          className={classes.play}
          size="xs"
          variant="default"
          disabled={!playback.playing && playback.refusal !== null}
          data-info={
            playback.playing
              ? 'Stop the scene'
              : (playback.refusal ?? 'Play the scene from the playhead')
          }
          onClick={playback.toggle}
        >
          {playback.playing ? '■ Stop' : '▶ Play'}
        </Button>
        <Button
          className={classes.loopButton}
          size="xs"
          variant={playback.loop.enabled ? 'filled' : 'default'}
          aria-pressed={playback.loop.enabled}
          data-info="Toggle transport loop region"
          onClick={playback.toggleLoop}
        >
          Loop
        </Button>
        <span className={classes.status} role="status" title={message}>
          {message}
        </span>
        <button
          type="button"
          className={classes.zoomReadout}
          data-testid="arranger-zoom"
          aria-label="Reset timeline zoom"
          data-info="Drag ruler vertically to zoom, horizontally to pan, or Ctrl+wheel. Click to reset to 100%."
          onClick={() => {
            if (wheelZoomCommitRef.current !== null) {
              globalThis.clearTimeout(wheelZoomCommitRef.current);
              wheelZoomCommitRef.current = null;
            }
            if (scrollerRef.current && !layout.windowed) {
              scrollerRef.current.scrollLeft = 0;
            }
            setLiveZoom(null);
            commitProgrammaticScroll(0);
            updateSession({ arrangerZoom: PIXELS_PER_QUARTER });
          }}
        >
          {zoomPercent}%
        </button>
      </div>
      <div className={classes.viewport}>
        <div
          ref={scrollerRef}
          className={`${classes.scroller} ${layout.windowed ? classes.scrollerWindowed : ''}`}
          role="grid"
          aria-label="Scene timeline"
          tabIndex={0}
          onKeyDown={onKeyDown}
          onWheel={onScrollerWheel}
          onScroll={(event) => {
            if (layout.windowed) {
              return;
            }
            const next = clampScrollLeft(
              event.currentTarget.scrollLeft + layout.origin,
              lanePx,
              visibleLaneWidth
            );
            liveScrollLeftRef.current = next;
            const viewPx = visibleLaneWidth > 0 ? visibleLaneWidth : 1200;
            const stepPx = Math.max(1, viewPx * 0.5);
            const nextBucket = Math.floor(Math.max(0, next) / stepPx);
            const currentBucket = Math.floor(Math.max(0, clampedScrollLeft) / stepPx);
            if (nextBucket !== currentBucket) {
              setLogicalScrollLeft(next);
            }
          }}
        >
          {scene === null ? (
            <Text className={classes.empty}>Choose a scene in the Outliner.</Text>
          ) : entries.length === 0 ? (
            <Text className={classes.empty}>Nothing in this scene yet.</Text>
          ) : (
            <div
              className={classes.content}
              style={{ width: `calc(${NAME_REM}rem + ${layout.width}px)` }}
            >
              <div className={classes.header}>
                <div className={classes.corner} />
                <div
                  className={classes.ruler}
                  data-testid="arranger-ruler"
                  data-info="Drag vertically to zoom, horizontally to pan; double-click to reset"
                  style={{ width: layout.width }}
                  onPointerDown={beginRulerZoom}
                  onPointerMove={moveRulerZoom}
                  onPointerUp={endRulerZoom}
                  onPointerCancel={cancelRulerZoom}
                  onLostPointerCapture={cancelRulerZoom}
                  onDoubleClick={() => {
                    if (wheelZoomCommitRef.current !== null) {
                      globalThis.clearTimeout(wheelZoomCommitRef.current);
                      wheelZoomCommitRef.current = null;
                    }
                    if (scrollerRef.current && !layout.windowed) {
                      scrollerRef.current.scrollLeft = 0;
                    }
                    setLiveZoom(null);
                    commitProgrammaticScroll(0);
                    updateSession({ arrangerZoom: PIXELS_PER_QUARTER });
                  }}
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
                  {playback.loop.enabled &&
                    (() => {
                      const loopSpan = layerSpan(
                        layout,
                        playback.loop.startQuarters * pxPerQuarter,
                        (playback.loop.endQuarters - playback.loop.startQuarters) * pxPerQuarter
                      );
                      if (!loopSpan) {
                        return null;
                      }
                      return (
                        <span
                          className={classes.loopRuler}
                          data-testid="arranger-loop-band"
                          style={{ left: loopSpan.left, width: loopSpan.width }}
                          onPointerDown={(event) => beginLoopDrag(event, loopSpan.width)}
                          onPointerMove={moveLoopDrag}
                          onPointerUp={endLoopDrag}
                          onPointerCancel={endLoopDrag}
                          onLostPointerCapture={endLoopDrag}
                        />
                      );
                    })()}
                </div>
              </div>
              <div
                className={classes.gridLayer}
                data-testid="arranger-grid"
                aria-hidden
                style={{ left: `${NAME_REM}rem`, width: layout.width }}
              >
                {playback.loop.enabled &&
                  (() => {
                    const loopSpan = layerSpan(
                      layout,
                      playback.loop.startQuarters * pxPerQuarter,
                      (playback.loop.endQuarters - playback.loop.startQuarters) * pxPerQuarter
                    );
                    if (!loopSpan) {
                      return null;
                    }
                    return (
                      <span
                        className={classes.loopTint}
                        data-testid="arranger-loop-tint"
                        style={{ left: loopSpan.left, width: loopSpan.width }}
                      />
                    );
                  })()}
                {barBands.map((band) => {
                  const span = layerSpan(
                    layout,
                    band.start * pxPerQuarter,
                    band.width * pxPerQuarter
                  );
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
              {shownEntries.map((entry) => {
                if (entry.kind === 'band') {
                  const { band } = entry;
                  const folded = collapsed.has(band.id);
                  return (
                    <div
                      key={band.id}
                      className={`${classes.row} ${classes.band} ${band.muted ? classes.rowMuted : ''}`}
                      role="row"
                      aria-level={band.depth + 1}
                      aria-selected={band.id === session.selectedId}
                      aria-expanded={!folded}
                      data-band={band.id}
                      style={{ height: `${BAND_REM}rem` }}
                    >
                      <div
                        className={classes.name}
                        role="rowheader"
                        data-drop-pos={headerDrop?.id === band.id ? headerDrop.pos : undefined}
                        draggable={writable}
                        style={{ paddingLeft: `${0.35 + band.depth * 0.9}rem` }}
                        onClick={() => updateSession({ selectedId: band.id })}
                        onDragStart={(event) => {
                          event.dataTransfer?.setData('text/plain', band.id);
                          headerDragRef.current = band.id;
                        }}
                        onDragOver={(event) => {
                          if (
                            !writable ||
                            !headerDragRef.current ||
                            headerDragRef.current === band.id
                          ) {
                            return;
                          }
                          event.preventDefault();
                          const pos = resolveHeaderDropPos(
                            event.currentTarget,
                            event.clientY,
                            true
                          );
                          setHeaderDrop({ id: band.id, pos });
                        }}
                        onDrop={(event) => {
                          event.preventDefault();
                          const pos = resolveHeaderDropPos(
                            event.currentTarget,
                            event.clientY,
                            true
                          );
                          handleHeaderDrop(band.id, pos);
                        }}
                        onDragEnd={() => {
                          headerDragRef.current = null;
                          setHeaderDrop(null);
                        }}
                      >
                        <button
                          type="button"
                          className={classes.nameButton}
                          aria-label={`${folded ? 'Unfold' : 'Fold'} ${band.name}`}
                          data-info={folded ? 'Show its tracks' : 'Hide its tracks'}
                          onClick={(event) => {
                            event.stopPropagation();
                            toggleFold(band.id);
                          }}
                        >
                          {folded ? '▸' : '▾'}
                        </button>
                        <span className={classes.nameText}>{band.name}</span>
                        <SoloButton
                          label={`${band.solo ? 'Unsolo' : 'Solo'} ${band.name}`}
                          pressed={band.solo}
                          inherited={band.inheritedSolo || band.passThroughSolo}
                          info={
                            band.inheritedSolo
                              ? 'Soloed via enclosing collection'
                              : band.passThroughSolo
                                ? 'Passing through a soloed track'
                                : band.solo
                                  ? 'Unsolo this collection (Ctrl/Cmd+click for exclusive)'
                                  : 'Solo this collection (Ctrl/Cmd+click for exclusive)'
                          }
                          disabled={!writable}
                          onToggle={(_next, event) => {
                            const exclusive = event.ctrlKey || event.metaKey;
                            toggleSolo(band.id, exclusive ? true : !band.solo, exclusive);
                          }}
                        />
                        <MuteButton
                          label={`${band.mute ? 'Unmute' : 'Mute'} ${band.name}`}
                          pressed={band.mute}
                          inherited={band.inheritedMute}
                          info={
                            band.inheritedMute
                              ? 'Muted via enclosing collection'
                              : band.mute
                                ? 'Unmute this collection'
                                : 'Mute this collection'
                          }
                          disabled={!writable}
                          onToggle={(next) => toggleMute(band.id, next)}
                        />
                        <VuGainPill
                          busId={band.id}
                          label={band.name}
                          gainDb={band.gainDb}
                          audible={!band.muted}
                          compact
                          disabled={!writable}
                          onChange={(next) => changeGainDb(band.id, next)}
                        />
                      </div>
                      <div
                        className={classes.lane}
                        style={{ width: layout.width }}
                        role="gridcell"
                      />
                    </div>
                  );
                }
                const { lane } = entry;
                const laneSelected = lane.id === session.selectedId;
                const subRem =
                  rowDrag && rowDrag.id === lane.id ? rowDrag.rem : rowHeightRem(session, lane.id);
                const subTop = (sub: number) => `${sub * subRem + BLOCK_GAP_REM}rem`;
                const subHeight = `${subRem - 2 * BLOCK_GAP_REM}rem`;
                const touching = touchingByLane.get(lane.id) ?? [];
                const rightTouched = new Set(touching.map((pair) => pair.leftId));
                const leftTouched = new Set(touching.map((pair) => pair.rightId));
                return (
                  <div
                    key={lane.id}
                    ref={(element) => {
                      if (element) {
                        laneEls.current.set(lane.id, element);
                      } else {
                        laneEls.current.delete(lane.id);
                      }
                    }}
                    className={`${classes.row} ${lane.muted ? classes.rowMuted : ''}`}
                    role="row"
                    aria-level={lane.depth + 1}
                    aria-selected={laneSelected}
                    data-lane={lane.id}
                    data-sublanes={lane.subLanes}
                    style={
                      {
                        height: `${subRem * lane.subLanes}rem`,
                        '--track-color': lane.color ? `var(--mark-${lane.color})` : undefined,
                      } as CSSProperties
                    }
                  >
                    <div
                      className={classes.name}
                      role="rowheader"
                      data-drop-pos={headerDrop?.id === lane.id ? headerDrop.pos : undefined}
                      draggable={writable}
                      style={{ paddingLeft: `${0.55 + lane.depth * 0.9}rem` }}
                      onClick={() => updateSession({ selectedId: lane.id })}
                      onDragStart={(event) => {
                        event.dataTransfer?.setData('text/plain', lane.id);
                        headerDragRef.current = lane.id;
                      }}
                      onDragOver={(event) => {
                        if (
                          !writable ||
                          !headerDragRef.current ||
                          headerDragRef.current === lane.id
                        ) {
                          return;
                        }
                        event.preventDefault();
                        const pos = resolveHeaderDropPos(event.currentTarget, event.clientY, false);
                        setHeaderDrop({ id: lane.id, pos });
                      }}
                      onDrop={(event) => {
                        event.preventDefault();
                        const pos = resolveHeaderDropPos(event.currentTarget, event.clientY, false);
                        handleHeaderDrop(lane.id, pos);
                      }}
                      onDragEnd={() => {
                        headerDragRef.current = null;
                        setHeaderDrop(null);
                      }}
                    >
                      <Popover
                        opened={colorTrackId === lane.id}
                        onChange={(opened) => setColorTrackId(opened ? lane.id : null)}
                        position="right-start"
                        withArrow={false}
                        shadow="sm"
                        withinPortal
                        transitionProps={{ duration: 0 }}
                      >
                        <Popover.Target>
                          <button
                            type="button"
                            className={classes.colorBar}
                            aria-label={`Color for ${lane.name}`}
                            data-testid={`track-color-${lane.id}`}
                            data-color={lane.color ?? 'neutral'}
                            data-info="Click to change track color"
                            disabled={!writable}
                            onClick={(event) => {
                              event.stopPropagation();
                              if (writable) {
                                setColorTrackId((current) =>
                                  current === lane.id ? null : lane.id
                                );
                              }
                            }}
                          />
                        </Popover.Target>
                        <Popover.Dropdown p={6}>
                          {colorTrackId === lane.id && (
                            <div
                              className={classes.colorGrid}
                              role="group"
                              aria-label={`Colors for ${lane.name}`}
                              onClick={(event) => event.stopPropagation()}
                            >
                              {TRACK_COLORS.map((hue) => (
                                <button
                                  key={hue}
                                  type="button"
                                  className={`${classes.colorSwatch} ${
                                    lane.color === hue ? classes.colorSwatchActive : ''
                                  }`}
                                  aria-label={hue}
                                  aria-pressed={lane.color === hue}
                                  style={
                                    { '--swatch-color': `var(--mark-${hue})` } as CSSProperties
                                  }
                                  onClick={() => {
                                    report(
                                      editor.commit((list) => setTrackColor(list, lane.id, hue))
                                    );
                                    setColorTrackId(null);
                                  }}
                                />
                              ))}
                              <button
                                type="button"
                                className={`${classes.colorSwatch} ${classes.colorNeutral} ${
                                  lane.color === null ? classes.colorSwatchActive : ''
                                }`}
                                aria-label="neutral"
                                aria-pressed={lane.color === null}
                                title="Neutral"
                                onClick={() => {
                                  report(
                                    editor.commit((list) => setTrackColor(list, lane.id, null))
                                  );
                                  setColorTrackId(null);
                                }}
                              />
                            </div>
                          )}
                        </Popover.Dropdown>
                      </Popover>
                      <span className={classes.nameText}>{lane.name}</span>
                      <SoloButton
                        label={`${lane.solo ? 'Unsolo' : 'Solo'} ${lane.name}`}
                        pressed={lane.solo}
                        inherited={lane.inheritedSolo}
                        info={
                          lane.inheritedSolo
                            ? 'Soloed via enclosing collection'
                            : lane.solo
                              ? 'Unsolo this track (Ctrl/Cmd+click for exclusive)'
                              : 'Solo this track (Ctrl/Cmd+click for exclusive)'
                        }
                        disabled={!writable}
                        onToggle={(_next, event) => {
                          const exclusive = event.ctrlKey || event.metaKey;
                          toggleSolo(lane.id, exclusive ? true : !lane.solo, exclusive);
                        }}
                      />
                      <MuteButton
                        label={`${lane.mute ? 'Unmute' : 'Mute'} ${lane.name}`}
                        pressed={lane.mute}
                        inherited={lane.inheritedMute}
                        info={
                          lane.inheritedMute
                            ? 'Muted via enclosing collection'
                            : lane.mute
                              ? 'Unmute this track'
                              : 'Mute this track'
                        }
                        disabled={!writable}
                        onToggle={(next) => toggleMute(lane.id, next)}
                      />
                      <VuGainPill
                        busId={lane.id}
                        label={lane.name}
                        gainDb={lane.gainDb}
                        audible={!lane.muted}
                        disabled={!writable}
                        onChange={(next) => changeGainDb(lane.id, next)}
                      />
                    </div>
                    <div className={classes.lane} style={{ width: layout.width }} role="gridcell">
                      {lane.objects.map((object) => {
                        const item = placed.get(object.id);
                        if (item === undefined) {
                          return null;
                        }
                        const geometry = geometryOf(item);
                        const blockSpan = layerSpan(layout, geometry.left, geometry.width);
                        if (!blockSpan) {
                          return null;
                        }
                        const clipOffset = blockSpan.left + layout.origin - geometry.left;
                        const looping = item.mapping === 'loop';
                        const edgeInfo = looping
                          ? 'Drag to extend the loop. Hold Shift to turn snapping off.'
                          : 'Drag to change the length. Hold Shift to turn snapping off.';
                        const path = previews.get(item.key);
                        const selected = object.id === session.selectedId;
                        const dragged =
                          drag !== null && drag.kind === 'move' && drag.id === object.id;
                        const lifted = dragged && movedAny;
                        const followed = parentNameOf.get(object.id);
                        const share = sharing.get(object.id);
                        const dataName = dataNameOf.get(object.id);
                        const shareText =
                          share === undefined
                            ? ''
                            : `Shares ${byId.get(share.dataId)?.name ?? 'its data'} with ${share.others.length} other ${
                                share.others.length === 1 ? 'object' : 'objects'
                              }`;
                        const clipStartQ = clipOffset / pxPerQuarter;
                        const clipDurQ = blockSpan.width / pxPerQuarter;
                        const resizingLeft =
                          drag !== null &&
                          drag.id === item.key &&
                          drag.kind === 'resize-left' &&
                          live;
                        const viewX =
                          clipStartQ * PREVIEW_PX_PER_QUARTER -
                          (resizingLeft
                            ? (rationalToNumber(item.relative) - rationalToNumber(live.start)) *
                              PREVIEW_PX_PER_QUARTER
                            : 0);
                        return (
                          <div
                            key={item.key}
                            className={`${classes.block} ${selected ? classes.blockSelected : ''} ${
                              object.muted ? classes.blockMuted : ''
                            } ${lifted ? classes.blockLifted : ''} ${
                              tinted.has(object.id) || sharersOfSelected.has(object.id)
                                ? classes.blockRelated
                                : ''
                            }`}
                            role="button"
                            aria-label={`Block ${object.name}`}
                            aria-pressed={selected}
                            data-colored={lane.color ? 'true' : undefined}
                            data-muted={object.muted}
                            data-info="Drag to move, also to another track. Drag an edge to change the length. Hold Shift to turn snapping off."
                            style={{
                              left: blockSpan.left,
                              width: blockSpan.width,
                              top: subTop(object.subLane),
                              height: subHeight,
                              transform:
                                lifted && moveExtra
                                  ? `translateY(${moveExtra.y - moveExtra.startY}px)`
                                  : undefined,
                            }}
                            onPointerDown={(event) => begin(event, object.id, item, 'move')}
                            onPointerMove={move}
                            onPointerUp={end}
                            onPointerCancel={cancel}
                            onContextMenu={(event) => openMenu(event, object.id)}
                          >
                            <div className={classes.titleBar} data-testid="arranger-title-bar">
                              <span className={classes.titleText}>
                                {followed !== undefined && (
                                  <span
                                    className={classes.follows}
                                    data-testid="arranger-follows"
                                    data-info={`Follows ${followed}`}
                                    title={`Follows ${followed}`}
                                  >
                                    ↳
                                  </span>
                                )}
                                <span
                                  className={classes.blockName}
                                  data-testid="arranger-block-name"
                                >
                                  {object.name}
                                </span>
                                {dataName !== undefined && (
                                  <span
                                    className={classes.dataName}
                                    data-testid="arranger-data-name"
                                  >
                                    {dataName}
                                  </span>
                                )}
                              </span>
                              {share !== undefined && (
                                <span
                                  className={classes.shares}
                                  data-testid="arranger-shares"
                                  data-info={shareText}
                                  title={shareText}
                                >
                                  <svg
                                    width="10"
                                    height="10"
                                    viewBox="0 0 16 16"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth="1.6"
                                    strokeLinecap="round"
                                    aria-hidden
                                  >
                                    <path d="M6.5 9.5 9.5 6.5M7 4.5 8 3.5a3 3 0 0 1 4.2 4.2L11 8.8M9 11.5 8 12.5a3 3 0 0 1-4.2-4.2L5 7.2" />
                                  </svg>
                                  <span>{share.count}</span>
                                </span>
                              )}
                            </div>
                            {path !== undefined && (
                              <svg
                                className={`${classes.preview} ${object.muted ? classes.previewMuted : ''}`}
                                data-testid="arranger-preview"
                                aria-hidden
                                width={blockSpan.width}
                                height="100%"
                                viewBox={`${viewX} 0 ${Math.max(1, clipDurQ * PREVIEW_PX_PER_QUARTER)} ${PREVIEW_HEIGHT}`}
                                preserveAspectRatio="none"
                              >
                                <path d={path} />
                              </svg>
                            )}
                            {sharersOfSelected.has(object.id) && (
                              <span
                                className={classes.sharedMarker}
                                data-testid="arranger-shared-marker"
                                aria-hidden
                              />
                            )}
                            {childTicks(links, object.id, startPx, geometry.width)
                              .filter(
                                (tick) =>
                                  tick.x >= clipOffset && tick.x <= clipOffset + blockSpan.width
                              )
                              .map((tick) => (
                                <span
                                  key={tick.childId}
                                  className={classes.childTick}
                                  data-testid="arranger-child-tick"
                                  data-info={`Child starts here: ${tick.childName}`}
                                  title={`Child starts here: ${tick.childName}`}
                                  // The block's 1 px border puts its absolute children 1 px right of the
                                  // block's outer left edge: pull the tick back so its line sits on the
                                  // child's first pixel column, where the dashed line also lands.
                                  style={{ left: tick.x - clipOffset - 1 }}
                                />
                              ))}
                            {!leftTouched.has(object.id) && (
                              <span
                                className={`${classes.edge} ${classes.edgeLeft} ${
                                  looping ? classes.edgeFull : ''
                                }`}
                                data-edge="left"
                                data-info={edgeInfo}
                                onPointerDown={(event) => {
                                  event.stopPropagation();
                                  begin(event, object.id, item, 'resize-left');
                                }}
                              />
                            )}
                            {!rightTouched.has(object.id) && (
                              <span
                                className={`${classes.edge} ${classes.edgeRight} ${
                                  looping ? classes.edgeFull : ''
                                }`}
                                data-edge="right"
                                data-info={edgeInfo}
                                onPointerDown={(event) => {
                                  event.stopPropagation();
                                  begin(event, object.id, item, 'resize');
                                }}
                              />
                            )}
                          </div>
                        );
                      })}
                      {touching.map((pair) => {
                        const left = lane.objects.find((object) => object.id === pair.leftId);
                        const right = lane.objects.find((object) => object.id === pair.rightId);
                        const rightItem = placed.get(pair.rightId);
                        if (!left || !right || !rightItem) {
                          return null;
                        }
                        const at = geometryOf(rightItem).left;
                        const edgeSpan = layerSpan(layout, at, 0);
                        if (!edgeSpan) {
                          return null;
                        }
                        return (
                          <span
                            key={`${pair.leftId}|${pair.rightId}`}
                            className={classes.sharedEdge}
                            data-shared-edge={`${pair.leftId}|${pair.rightId}`}
                            data-info="Drag to move the edge between these two blocks. Hold Shift to turn snapping off."
                            style={{
                              left: `calc(${edgeSpan.left}px - 0.325rem)`,
                              top: subTop(left.subLane),
                              height: subHeight,
                            }}
                            onPointerDown={(event) =>
                              beginShared(
                                event,
                                pair.leftId,
                                pair.rightId,
                                left.start,
                                right.end,
                                left.end
                              )
                            }
                            onPointerMove={moveShared}
                            onPointerUp={endShared}
                            onPointerCancel={() => setShared(null)}
                          />
                        );
                      })}
                      {targetLane === lane.id && drag && targetLane !== laneOf.get(drag.id) && (
                        <span
                          className={classes.laneTarget}
                          data-testid="arranger-target-lane"
                          aria-hidden
                        />
                      )}
                      {landing && landingSpan && landing.laneId === lane.id && (
                        <span
                          className={classes.landing}
                          data-testid="arranger-landing"
                          aria-hidden
                          style={{
                            left: landingSpan.left,
                            width: landingSpan.width,
                            top: subTop(0),
                            height: subHeight,
                          }}
                        />
                      )}
                    </div>
                    <span
                      className={classes.rowGrip}
                      data-testid="arranger-row-grip"
                      data-info="Drag to change the height of this track."
                      onPointerDown={(event) => beginRow(event, lane.id, lane.subLanes)}
                      onPointerMove={moveRow}
                      onPointerUp={endRow}
                      onPointerCancel={() => setRowDrag(null)}
                      onClick={(event) => event.stopPropagation()}
                    />
                  </div>
                );
              })}
              {connectors.length > 0 && (
                <svg
                  className={classes.relations}
                  data-testid="arranger-relations"
                  aria-hidden
                  style={{ left: `${NAME_REM}rem`, width: layout.width }}
                >
                  {connectors.map((connector) => (
                    <path key={connector.key} d={connector.d} data-connector={connector.key} />
                  ))}
                </svg>
              )}
              <ArrangerPlayhead
                sceneId={scene.id}
                tempo={settings.transport.tempo}
                pxPerQuarter={pxPerQuarter}
                origin={layout.origin}
                timelineWidth={layout.width}
                playheadQuartersValue={playback.playheadQuarters}
                isPlaying={playback.playing}
              />
            </div>
          )}
        </div>
        <span
          className={classes.gridGuide}
          data-testid="arranger-grid-unit"
          aria-label="Grid subdivision"
        >
          {gridBadge}
        </span>
      </div>
      {layout.windowed && scene !== null && entries.length > 0 && (
        <div className={classes.hscrollWrap}>
          <HorizontalScrollbar
            range={scrollRange(lanePx, visibleLaneWidth)}
            scrollLeft={clampedScrollLeft}
            onScrollLeft={commitProgrammaticScroll}
          />
        </div>
      )}
      <Menu
        opened={menu !== null && menuObject !== undefined}
        onClose={() => setMenu(null)}
        position="bottom-start"
        withinPortal
        transitionProps={{ duration: 0 }}
      >
        <Menu.Target>
          <span
            className={classes.menuAnchor}
            aria-hidden
            style={{ left: menu?.x ?? 0, top: menu?.y ?? 0 }}
          />
        </Menu.Target>
        <Menu.Dropdown>
          <Menu.Item disabled={!writable} onClick={() => menu && duplicate(menu.id, false)}>
            Duplicate Object
          </Menu.Item>
          <Menu.Item disabled={!writable} onClick={() => menu && duplicate(menu.id, true)}>
            Duplicate Linked
          </Menu.Item>
          <Menu.Item
            disabled={!writable}
            onClick={() => {
              if (menu) {
                const { id } = menu;
                const mute = menuObject?.mute ?? false;
                report(editor.commit((list) => setMute(list, id, !mute)));
              }
            }}
          >
            {menuObject?.mute ? 'Unmute' : 'Mute'}
          </Menu.Item>
          <Menu.Divider />
          <Menu.Item
            color="red"
            disabled={!writable}
            onClick={() => menu && report(editor.remove(menu.id))}
          >
            Delete
          </Menu.Item>
        </Menu.Dropdown>
      </Menu>
    </section>
  );
}

/**
 * A line over the rows at the scene's play position, driven by the audio clock of the scene's play
 * session (source id = the scene's block id, started from either Play button). It moves by `transform` from a frame loop that touches only this element,
 * so it costs no layout and re-renders nothing.
 */
function ArrangerPlayhead({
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
    let frame = requestAnimationFrame(function tick(time) {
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
      frame = requestAnimationFrame(tick);
    });
    return () => {
      cancelAnimationFrame(frame);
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
