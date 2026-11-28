import { useState } from 'react';
import { act, fireEvent, render, screen } from '@test-utils';
import { defaultPianoRollView, type PianoRollViewState } from './model';
import { PianoRoll, type PianoRollProps } from './PianoRoll';

type Callback = (entries: unknown[]) => void;
const observers: Array<{ callback: Callback; targets: Element[] }> = [];

class FakeResizeObserver {
  private readonly record: { callback: Callback; targets: Element[] };
  constructor(callback: Callback) {
    this.record = { callback, targets: [] };
    observers.push(this.record);
  }
  observe(target: Element) {
    this.record.targets.push(target);
  }
  unobserve() {}
  disconnect() {
    observers.splice(observers.indexOf(this.record), 1);
  }
}

const VIEW_WIDTH = 500;
const VIEW_HEIGHT = 300;
const LEFT = 72;
const TOP = 40;
const RULER_H = 32;
const rowY = (midi: number, pps = 22) => (127 - midi) * pps + pps / 2;

const sampleNotes = [
  { id: 'a', start: 2, duration: 2, pitchMidicents: 6000, label: 'C4', velocity: 0.8 },
  { id: 'b', start: 6, duration: 1, pitchMidicents: 6400, label: 'E4', velocity: 0.8 },
];

function measure() {
  const scroller = document.querySelector('[data-detached]') as HTMLElement;
  act(() => {
    observers.forEach(({ callback, targets }) =>
      callback(
        targets.map((target) => ({
          target,
          contentRect:
            target === scroller
              ? { width: VIEW_WIDTH, height: VIEW_HEIGHT }
              : { width: VIEW_WIDTH + 72, height: 400 },
        }))
      )
    );
  });
  if (scroller) {
    scroller.getBoundingClientRect = () =>
      ({
        left: LEFT,
        top: TOP,
        right: LEFT + VIEW_WIDTH,
        bottom: TOP + VIEW_HEIGHT,
      }) as DOMRect;
    Object.defineProperty(scroller, 'clientWidth', { value: VIEW_WIDTH, configurable: true });
    Object.defineProperty(scroller, 'clientHeight', { value: VIEW_HEIGHT, configurable: true });
  }
  const roll = screen.getByRole('group', { name: /Piano roll/ });
  roll.getBoundingClientRect = () =>
    ({
      left: LEFT,
      top: TOP + RULER_H,
      right: LEFT + VIEW_WIDTH,
      bottom: TOP + VIEW_HEIGHT,
    }) as DOMRect;
}

function Harness(props: Partial<PianoRollProps> & { start?: Partial<PianoRollViewState> }) {
  const { start, ...rest } = props;
  const [view, setView] = useState<PianoRollViewState>({
    ...defaultPianoRollView,
    framed: true,
    ...start,
  });
  const [selectedIds, setSelectedIds] = useState<string[]>(props.selectedIds ?? ['a']);
  return (
    <>
      <PianoRoll
        notes={sampleNotes}
        duration={24}
        gridLines={[]}
        gridUnit={1}
        view={view}
        onViewChange={setView}
        selectedIds={selectedIds}
        onSelectionChange={setSelectedIds}
        tools={[
          { id: 'pointer', label: 'Pointer', shortcut: '1' },
          { id: 'time', label: 'Time', shortcut: '2' },
          { id: 'pencil', label: 'Pencil', shortcut: '3' },
        ]}
        activeTool={props.activeTool ?? 'pointer'}
        fill
        wheelZoom
        detachedScroll
        showToolbar={false}
        {...rest}
      />
      <output data-testid="view">{JSON.stringify(view)}</output>
      <output data-testid="sel">{JSON.stringify(selectedIds)}</output>
    </>
  );
}

const readView = () => JSON.parse(screen.getByTestId('view').textContent!) as PianoRollViewState;
const readSel = () => JSON.parse(screen.getByTestId('sel').textContent!) as string[];

function open(props: Parameters<typeof Harness>[0] = {}) {
  const rendered = render(<Harness {...props} />);
  measure();
  return rendered;
}

beforeEach(() => {
  observers.length = 0;
  vi.stubGlobal('ResizeObserver', FakeResizeObserver);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('PianoRoll fluidNavigation: middle-mouse 2D pan', () => {
  it('pans both X and Y on middle-drag over roll, ruler, and key-gutter without changing selection', () => {
    open({ fluidNavigation: true, start: { scrollLeft: 200, scrollTop: 300 } });
    const roll = screen.getByRole('group', { name: /Piano roll/ });
    const ruler = screen.getByTestId('roll-ruler');
    const gutterKeys = document
      .querySelector('[data-fluid]')!
      .parentElement!.querySelector('[class*="gutterKeys"]') as HTMLElement;

    // Suppresses browser autoscroll mousedown/auxclick.
    expect(fireEvent.mouseDown(roll, { button: 1 })).toBe(false);
    expect(
      fireEvent(roll, new MouseEvent('auxclick', { bubbles: true, cancelable: true, button: 1 }))
    ).toBe(false);

    // Drag right+down by (40, 50) -> pans scrollLeft by -40, scrollTop by -50.
    fireEvent.pointerDown(roll, { button: 1, clientX: 200, clientY: 150, pointerId: 1 });
    fireEvent.pointerMove(roll, { clientX: 240, clientY: 200, pointerId: 1 });
    fireEvent.pointerUp(roll, { clientX: 240, clientY: 200, pointerId: 1 });
    expect(readView().scrollLeft).toBe(160);
    expect(readView().scrollTop).toBe(250);
    expect(readSel()).toEqual(['a']);

    // Middle-drag on ruler.
    fireEvent.pointerDown(ruler, { button: 1, clientX: 200, clientY: 50, pointerId: 2 });
    fireEvent.pointerMove(ruler, { clientX: 170, clientY: 30, pointerId: 2 });
    fireEvent.pointerUp(ruler, { clientX: 170, clientY: 30, pointerId: 2 });
    expect(readView().scrollLeft).toBe(190);
    expect(readView().scrollTop).toBe(270);

    // Middle-drag on key-gutter.
    fireEvent.pointerDown(gutterKeys, { button: 1, clientX: 40, clientY: 150, pointerId: 3 });
    fireEvent.pointerMove(gutterKeys, { clientX: 20, clientY: 120, pointerId: 3 });
    fireEvent.pointerUp(gutterKeys, { clientX: 20, clientY: 120, pointerId: 3 });
    expect(readView().scrollLeft).toBe(210);
    expect(readView().scrollTop).toBe(300);
  });
});

describe('PianoRoll fluidNavigation: ruler X-zoom & gutter Y-zoom drags', () => {
  it('zooms X around click X on vertical ruler drag, and respects invertZoomDrag', () => {
    const anchorX = 160;
    const { unmount } = open({
      fluidNavigation: true,
      start: { scrollLeft: 200, pixelsPerQuarter: 64 },
    });
    const ruler = screen.getByTestId('roll-ruler');
    const timeBefore = (200 + anchorX) / 64;

    fireEvent.pointerDown(ruler, {
      button: 0,
      clientX: LEFT + anchorX,
      clientY: TOP + 12,
      pointerId: 1,
    });
    // Default: drag down zooms X in.
    fireEvent.pointerMove(ruler, { clientX: LEFT + anchorX, clientY: TOP + 82, pointerId: 1 });
    const zoomedIn = readView();
    expect(zoomedIn.pixelsPerQuarter).toBeGreaterThan(64);
    expect((zoomedIn.scrollLeft + anchorX) / zoomedIn.pixelsPerQuarter).toBeCloseTo(timeBefore, 4);

    // Returning to startY yields zero drift.
    fireEvent.pointerMove(ruler, { clientX: LEFT + anchorX, clientY: TOP + 12, pointerId: 1 });
    const back = readView();
    expect(back.pixelsPerQuarter).toBeCloseTo(64, 6);
    expect(back.scrollLeft).toBeCloseTo(200, 4);
    // Horizontal drag on the ruler pans the timeline while dragging vertically zooms.
    fireEvent.pointerMove(ruler, { clientX: LEFT + anchorX + 50, clientY: TOP + 12, pointerId: 1 });
    expect(readView().scrollLeft).toBeCloseTo(150, 4);
    fireEvent.pointerUp(ruler, { clientX: LEFT + anchorX + 50, clientY: TOP + 12, pointerId: 1 });
    unmount();

    // Inverted: drag down zooms out, drag up zooms in.
    open({
      fluidNavigation: { invertZoomDrag: true },
      start: { scrollLeft: 200, pixelsPerQuarter: 64 },
    });
    const invRuler = screen.getByTestId('roll-ruler');
    fireEvent.pointerDown(invRuler, {
      button: 0,
      clientX: LEFT + anchorX,
      clientY: TOP + 100,
      pointerId: 2,
    });
    fireEvent.pointerMove(invRuler, { clientX: LEFT + anchorX, clientY: TOP + 160, pointerId: 2 });
    expect(readView().pixelsPerQuarter).toBeLessThan(64);
    fireEvent.pointerMove(invRuler, { clientX: LEFT + anchorX, clientY: TOP + 40, pointerId: 2 });
    expect(readView().pixelsPerQuarter).toBeGreaterThan(64);
    fireEvent.pointerUp(invRuler, { pointerId: 2 });
  });

  it('zooms Y around click Y on horizontal gutter drag up to pitchZoomRange max and ignores while pickPitch is active', () => {
    const anchorY = 120;
    const { unmount } = open({
      fluidNavigation: true,
      pitchZoomRange: { min: 12, max: 96 },
      start: { scrollTop: 600, pixelsPerSemitone: 22 },
    });
    const gutterKeys = document.querySelector('[class*="gutterKeys"]') as HTMLElement;
    const pitchBefore = 127 - (600 + anchorY) / 22;

    fireEvent.pointerDown(gutterKeys, {
      button: 0,
      clientX: 40,
      clientY: TOP + RULER_H + anchorY,
      pointerId: 1,
    });
    // Default: drag right zooms Y in (beyond old 36 cap, up to 96).
    fireEvent.pointerMove(gutterKeys, {
      clientX: 240,
      clientY: TOP + RULER_H + anchorY,
      pointerId: 1,
    });
    // Dragging diagonally up/down while holding left button on gutter also scrolls vertically.
    fireEvent.pointerMove(gutterKeys, {
      clientX: 240,
      clientY: TOP + RULER_H + anchorY + 60,
      pointerId: 1,
    });
    const zoomedAndScrolled = readView();
    expect(zoomedAndScrolled.pixelsPerSemitone).toBeGreaterThan(36);
    expect(zoomedAndScrolled.pixelsPerSemitone).toBeLessThanOrEqual(96);
    expect(
      127 - (zoomedAndScrolled.scrollTop + anchorY + 60) / zoomedAndScrolled.pixelsPerSemitone
    ).toBeCloseTo(pitchBefore, 4);
    fireEvent.pointerUp(gutterKeys, { pointerId: 1 });
    unmount();

    // Inverted Y-zoom drag.
    const inv = open({
      fluidNavigation: { invertZoomDrag: true },
      pitchZoomRange: { min: 12, max: 96 },
      start: { scrollTop: 600, pixelsPerSemitone: 40 },
    });
    const invGutterKeys = document.querySelector('[class*="gutterKeys"]') as HTMLElement;
    fireEvent.pointerDown(invGutterKeys, {
      button: 0,
      clientX: 100,
      clientY: TOP + RULER_H + anchorY,
      pointerId: 2,
    });
    fireEvent.pointerMove(invGutterKeys, {
      clientX: 50,
      clientY: TOP + RULER_H + anchorY,
      pointerId: 2,
    });
    expect(readView().pixelsPerSemitone).toBeGreaterThan(40);
    fireEvent.pointerUp(invGutterKeys, { pointerId: 2 });

    // While pickPitch is active, primary press on gutter does not zoom.
    const onPick = vi.fn();
    inv.rerender(
      <Harness
        fluidNavigation
        pitchZoomRange={{ min: 12, max: 96 }}
        pickPitch={{ hint: 'Pick a row', onPick }}
      />
    );
    const beforePick = readView().pixelsPerSemitone;
    fireEvent.pointerDown(invGutterKeys, {
      button: 0,
      clientX: 40,
      clientY: TOP + RULER_H + anchorY,
      pointerId: 3,
    });
    fireEvent.pointerMove(invGutterKeys, {
      clientX: 200,
      clientY: TOP + RULER_H + anchorY,
      pointerId: 3,
    });
    expect(readView().pixelsPerSemitone).toBe(beforePick);
    fireEvent.pointerUp(invGutterKeys, { pointerId: 3 });
  });
});

describe('PianoRoll fluidNavigation: live Shift mid-drag snap bypass', () => {
  it('bypasses grid snap mid-drag on move, resize, resizeStart, timeMove, and draw', () => {
    const onMoveNotes = vi.fn();
    const onResizeNotes = vi.fn();
    const onResizeNotesStart = vi.fn();
    const onMoveTimeRange = vi.fn();
    const onAddNote = vi.fn();

    const { rerender } = open({
      fluidNavigation: true,
      selectedIds: ['a'],
      onMoveNotes,
      onResizeNotes,
      onResizeNotesStart,
      onMoveTimeRange,
      onAddNote,
    });
    const roll = screen.getByRole('group', { name: /Piano roll/ });
    const noteA = screen.getByTitle(/^C4/);

    // 1. Move: start unsnapped? Press Shift mid-drag, verify live commit is fractional (32 px = 0.5 qn).
    fireEvent.pointerDown(noteA, {
      button: 0,
      clientX: LEFT + 2 * 64 + 32,
      clientY: TOP + RULER_H + rowY(60),
      pointerId: 1,
    });
    fireEvent.pointerMove(roll, {
      clientX: LEFT + 2 * 64 + 32 + 32,
      clientY: TOP + RULER_H + rowY(60),
      pointerId: 1,
    });
    fireEvent.keyDown(window, { key: 'Shift', shiftKey: true });
    fireEvent.pointerUp(roll, {
      clientX: LEFT + 2 * 64 + 32 + 32,
      clientY: TOP + RULER_H + rowY(60),
      pointerId: 1,
      shiftKey: true,
    });
    expect(onMoveNotes).toHaveBeenLastCalledWith(['a'], { start: 0.5, pitchMidicents: 0 });

    // 2. Resize right edge with Shift held.
    fireEvent.pointerDown(noteA, {
      button: 0,
      clientX: LEFT + 4 * 64 - 2,
      clientY: TOP + RULER_H + rowY(60),
      pointerId: 2,
    });
    fireEvent.pointerMove(roll, {
      clientX: LEFT + 4 * 64 - 2 + 16,
      clientY: TOP + RULER_H + rowY(60),
      pointerId: 2,
      shiftKey: true,
    });
    fireEvent.pointerUp(roll, {
      clientX: LEFT + 4 * 64 - 2 + 16,
      clientY: TOP + RULER_H + rowY(60),
      pointerId: 2,
      shiftKey: true,
    });
    expect(onResizeNotes).toHaveBeenLastCalledWith(['a'], 0.25);

    // 3. Resize left edge with Shift held.
    fireEvent.pointerDown(noteA, {
      button: 0,
      clientX: LEFT + 2 * 64 + 2,
      clientY: TOP + RULER_H + rowY(60),
      pointerId: 3,
    });
    fireEvent.pointerMove(roll, {
      clientX: LEFT + 2 * 64 + 2 + 16,
      clientY: TOP + RULER_H + rowY(60),
      pointerId: 3,
      shiftKey: true,
    });
    fireEvent.pointerUp(roll, {
      clientX: LEFT + 2 * 64 + 2 + 16,
      clientY: TOP + RULER_H + rowY(60),
      pointerId: 3,
      shiftKey: true,
    });
    expect(onResizeNotesStart).toHaveBeenLastCalledWith(['a'], 0.25);

    // 4. Time-band move with Shift held.
    rerender(
      <Harness
        fluidNavigation
        selectedRange={{ start: 1, end: 4 }}
        onMoveTimeRange={onMoveTimeRange}
        onAddNote={onAddNote}
      />
    );
    fireEvent.pointerDown(roll, {
      button: 0,
      clientX: LEFT + 2 * 64,
      clientY: TOP + RULER_H + 10,
      pointerId: 4,
    });
    fireEvent.pointerMove(roll, {
      clientX: LEFT + 2 * 64 + 16,
      clientY: TOP + RULER_H + 10,
      pointerId: 4,
      shiftKey: true,
    });
    fireEvent.pointerUp(roll, {
      clientX: LEFT + 2 * 64 + 16,
      clientY: TOP + RULER_H + 10,
      pointerId: 4,
      shiftKey: true,
    });
    expect(onMoveTimeRange).toHaveBeenLastCalledWith({ start: 1, end: 4 }, 0.25);

    // 5. Draw with Pencil + Shift held: fractional start & duration.
    rerender(<Harness fluidNavigation activeTool="pencil" onAddNote={onAddNote} />);
    fireEvent.pointerDown(roll, {
      button: 0,
      clientX: LEFT + 1.25 * 64,
      clientY: TOP + RULER_H + rowY(62),
      pointerId: 5,
      shiftKey: true,
    });
    fireEvent.pointerMove(roll, {
      clientX: LEFT + 1.25 * 64 + 24,
      clientY: TOP + RULER_H + rowY(62),
      pointerId: 5,
      shiftKey: true,
    });
    fireEvent.pointerUp(roll, {
      clientX: LEFT + 1.25 * 64 + 24,
      clientY: TOP + RULER_H + rowY(62),
      pointerId: 5,
      shiftKey: true,
    });
    expect(onAddNote).toHaveBeenLastCalledWith({
      start: 1.25,
      duration: 0.375,
      pitchMidicents: 6200,
      velocity: 0.8,
    });
  });
});

describe('PianoRoll W-11 opt-in isolation', () => {
  it('keeps old behavior unchanged when fluidNavigation and pitchZoomRange are omitted', () => {
    const onMoveNotes = vi.fn();
    open({
      selectedIds: ['a'],
      onMoveNotes,
      start: { scrollLeft: 200, scrollTop: 300, pixelsPerQuarter: 64, pixelsPerSemitone: 30 },
    });
    const roll = screen.getByRole('group', { name: /Piano roll/ });
    const ruler = screen.getByTestId('roll-ruler');
    const gutterKeys = document.querySelector('[class*="gutterKeys"]') as HTMLElement;
    const noteA = screen.getByTitle(/^C4/);

    // Middle-drag does not pan.
    fireEvent.pointerDown(roll, { button: 1, clientX: 200, clientY: 150, pointerId: 1 });
    fireEvent.pointerMove(roll, { clientX: 250, clientY: 200, pointerId: 1 });
    fireEvent.pointerUp(roll, { pointerId: 1 });
    expect(readView().scrollLeft).toBe(200);
    expect(readView().scrollTop).toBe(300);

    // Ruler/gutter drags do not zoom.
    fireEvent.pointerDown(ruler, {
      button: 0,
      clientX: LEFT + 120,
      clientY: TOP + 12,
      pointerId: 2,
    });
    fireEvent.pointerMove(ruler, { clientX: LEFT + 120, clientY: TOP + 92, pointerId: 2 });
    fireEvent.pointerUp(ruler, { pointerId: 2 });
    expect(readView().pixelsPerQuarter).toBe(64);

    fireEvent.pointerDown(gutterKeys, { button: 0, clientX: 40, clientY: TOP + 120, pointerId: 3 });
    fireEvent.pointerMove(gutterKeys, { clientX: 200, clientY: TOP + 120, pointerId: 3 });
    fireEvent.pointerUp(gutterKeys, { pointerId: 3 });
    expect(readView().pixelsPerSemitone).toBe(30);

    // Wheel pitch zoom still caps at 36.
    fireEvent.wheel(roll, { deltaY: -100, ctrlKey: true, altKey: true, clientY: TOP + 100 });
    fireEvent.wheel(roll, { deltaY: -100, ctrlKey: true, altKey: true, clientY: TOP + 100 });
    expect(readView().pixelsPerSemitone).toBe(36);

    // Shift does not bypass snap.
    fireEvent.pointerDown(noteA, {
      button: 0,
      clientX: LEFT + 2 * 64 + 20,
      clientY: TOP + RULER_H + rowY(60, 36),
      pointerId: 4,
      shiftKey: true,
    });
    fireEvent.pointerMove(roll, {
      clientX: LEFT + 2 * 64 + 20 + 24,
      clientY: TOP + RULER_H + rowY(60, 36),
      pointerId: 4,
      shiftKey: true,
    });
    fireEvent.pointerUp(roll, {
      clientX: LEFT + 2 * 64 + 20 + 24,
      clientY: TOP + RULER_H + rowY(60, 36),
      pointerId: 4,
      shiftKey: true,
    });
    expect(onMoveNotes).not.toHaveBeenCalled();
  });

  it('shows the gridGuide subdivision label in the bottom right in both detached and standard modes', () => {
    const { rerender } = render(<Harness gridGuide="1/16" />);
    expect(screen.getByTestId('roll-grid-guide')).toHaveTextContent('1/16');

    rerender(<Harness detachedScroll={false} gridGuide="1/32768" />);
    expect(screen.getByTestId('roll-grid-guide')).toHaveTextContent('1/32768');
  });
});
