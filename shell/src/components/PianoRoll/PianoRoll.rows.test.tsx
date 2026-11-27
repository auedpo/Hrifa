import { useState } from 'react';
import { act, fireEvent, render, screen } from '@test-utils';
import { monzoPitch, pitchToMidicents } from '../../lib/pitch-output/pitch';
import { defaultPianoRollView, type PianoRollViewState } from './model';
import { PianoRoll, type PianoRollProps } from './PianoRoll';
import { createDiscreteRollRows } from './rollRows';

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
const VIEW_HEIGHT = 240;
const GUTTER_W = 104;
const TOP = 40;
const RULER_H = 32;

const tuningRows = createDiscreteRollRows({
  kind: 'tuning',
  gutterWidth: GUTTER_W,
  rows: [
    {
      id: 'ji:2/1',
      label: '2/1',
      sublabel: 'C5',
      tone: 'root',
      emphasized: true,
      marker: 'root',
      pitchMidicents: 7200,
      pitch: monzoPitch({ 2: 1 }),
    },
    {
      id: 'ji:3/2',
      label: '3/2',
      sublabel: 'G4',
      tone: 'subset',
      marker: 'prime-3',
      pitchMidicents: pitchToMidicents(monzoPitch({ 3: 1, 2: -1 })),
      pitch: monzoPitch({ 3: 1, 2: -1 }),
    },
    {
      id: 'ji:5/4',
      label: '5/4',
      sublabel: 'E4',
      tone: 'subset',
      marker: 'prime-5',
      pitchMidicents: pitchToMidicents(monzoPitch({ 5: 1, 2: -2 })),
      pitch: monzoPitch({ 5: 1, 2: -2 }),
    },
    {
      id: 'ji:9/8',
      label: '9/8',
      sublabel: 'D4',
      tone: 'field',
      marker: 'prime-3',
      pitchMidicents: pitchToMidicents(monzoPitch({ 3: 2, 2: -3 })),
      pitch: monzoPitch({ 3: 2, 2: -3 }),
    },
    {
      id: 'ji:1/1',
      label: '1/1',
      sublabel: 'C4',
      tone: 'root',
      emphasized: true,
      marker: 'root',
      pitchMidicents: 6000,
      pitch: monzoPitch({}),
    },
  ],
});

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
              : { width: VIEW_WIDTH + GUTTER_W, height: 320 },
        }))
      )
    );
  });
  const roll = screen.getByRole('group', { name: /Piano roll/ });
  roll.getBoundingClientRect = () =>
    ({
      left: GUTTER_W,
      top: TOP + RULER_H,
      right: GUTTER_W + VIEW_WIDTH,
      bottom: TOP + VIEW_HEIGHT,
    }) as DOMRect;
}

function Harness(props: Partial<PianoRollProps> & { start?: Partial<PianoRollViewState> }) {
  const { start, ...rest } = props;
  const [view, setView] = useState<PianoRollViewState>({
    ...defaultPianoRollView,
    framed: true,
    pixelsPerSemitone: 24,
    ...start,
  });
  const [selectedIds, setSelectedIds] = useState<string[]>(props.selectedIds ?? ['n1']);
  return (
    <>
      <PianoRoll
        notes={
          props.notes ?? [
            {
              id: 'n1',
              start: 1,
              duration: 1,
              pitchMidicents: 6000,
              pitch: monzoPitch({}),
              rowId: 'ji:1/1',
              label: '1/1',
            },
          ]
        }
        duration={16}
        gridLines={[]}
        gridUnit={1}
        view={view}
        onViewChange={setView}
        selectedIds={selectedIds}
        onSelectionChange={setSelectedIds}
        tools={[
          { id: 'pointer', label: 'Pointer', shortcut: '1' },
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
    </>
  );
}

beforeEach(() => {
  observers.length = 0;
  vi.stubGlobal('ResizeObserver', FakeResizeObserver);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('PianoRoll opt-in RollRows', () => {
  it('renders custom tuning rows, propagates gutterWidth to lane, emits exact Pitch on draw, and reports deltaRows on move', () => {
    const onAddNote = vi.fn();
    const onMoveNotes = vi.fn();
    const seenGutterWidths: number[] = [];

    const { rerender } = render(
      <Harness
        rows={tuningRows}
        onAddNote={onAddNote}
        onMoveNotes={onMoveNotes}
        lane={(metrics) => {
          seenGutterWidths.push(metrics.gutterWidth);
          return <div data-testid="lane" />;
        }}
        ghostNotes={[
          {
            pitchMidicents: 6700,
            start: 4,
            duration: 1,
            variant: 'hover',
            label: 'off-grid',
          },
        ]}
      />
    );
    measure();

    expect(seenGutterWidths[seenGutterWidths.length - 1]).toBe(GUTTER_W);
    expect(document.querySelectorAll('[data-row-id]')).toHaveLength(5);
    expect(document.querySelector('[data-row-id="ji:5/4"]')?.textContent).toContain('5/4');
    expect(document.querySelector('[data-row-id="ji:5/4"]')?.textContent).toContain('E4');

    // Off-grid ghost sits proportionally between row 1 (3/2 ~ 6701.955) and row 2 (5/4 ~ 6386.314).
    const ghostEl = document.querySelector('[data-ghost-overlay="hover"]') as HTMLElement;
    expect(parseFloat(ghostEl.style.top)).toBeGreaterThan(24);
    expect(parseFloat(ghostEl.style.top)).toBeLessThan(30);

    // Move note 'n1' (row 4: 1/1) up 2 rows -> lands on row 2 (5/4).
    const roll = screen.getByRole('group', { name: /Piano roll/ });
    const noteEl = screen.getByTitle(/^1\/1/);
    fireEvent.pointerDown(noteEl, {
      button: 0,
      clientX: GUTTER_W + 96,
      clientY: TOP + RULER_H + 4 * 24 + 12,
      pointerId: 1,
    });
    fireEvent.pointerMove(roll, {
      clientX: GUTTER_W + 96,
      clientY: TOP + RULER_H + 2 * 24 + 12,
      pointerId: 1,
    });
    fireEvent.pointerUp(roll, {
      clientX: GUTTER_W + 96,
      clientY: TOP + RULER_H + 2 * 24 + 12,
      pointerId: 1,
    });
    expect(onMoveNotes).toHaveBeenCalledWith(['n1'], {
      start: 0,
      pitchMidicents: pitchToMidicents(monzoPitch({ 5: 1, 2: -2 })) - 6000,
      deltaRows: 2,
    });

    // Pencil entry on row 1 (3/2) emits exact monzo Pitch + rowId.
    rerender(
      <Harness
        rows={tuningRows}
        activeTool="pencil"
        onAddNote={onAddNote}
        onMoveNotes={onMoveNotes}
      />
    );
    fireEvent.pointerDown(roll, {
      button: 0,
      clientX: GUTTER_W + 2 * 64 + 10,
      clientY: TOP + RULER_H + 1 * 24 + 12,
      pointerId: 2,
    });
    fireEvent.pointerUp(roll, {
      button: 0,
      clientX: GUTTER_W + 2 * 64 + 10,
      clientY: TOP + RULER_H + 1 * 24 + 12,
      pointerId: 2,
    });
    expect(onAddNote).toHaveBeenCalledWith({
      start: 2,
      duration: 1,
      pitchMidicents: pitchToMidicents(monzoPitch({ 3: 1, 2: -1 })),
      pitch: monzoPitch({ 3: 1, 2: -1 }),
      rowId: 'ji:3/2',
      velocity: 0.8,
    });
  });

  it('supports named voice rows for rhythm roll mode', () => {
    const onAddNote = vi.fn();
    const rhythmRows = createDiscreteRollRows({
      kind: 'rhythm',
      gutterWidth: 112,
      rows: [
        { id: 'voice:hat', label: 'Hat', tone: 'voice', marker: 'none', pitchMidicents: 6700 },
        { id: 'voice:kick', label: 'Kick', tone: 'voice', marker: 'root', pitchMidicents: 6000 },
      ],
    });
    render(<Harness rows={rhythmRows} activeTool="pencil" notes={[]} onAddNote={onAddNote} />);
    measure();
    expect(document.querySelectorAll('[data-row-id]')).toHaveLength(2);
    expect(document.querySelector('[data-row-id="voice:hat"]')?.textContent).toBe('Hat');

    const roll = screen.getByRole('group', { name: /Piano roll/ });
    fireEvent.pointerDown(roll, {
      button: 0,
      clientX: 112 + 64 + 8,
      clientY: TOP + RULER_H + 1 * 24 + 10,
      pointerId: 1,
    });
    fireEvent.pointerUp(roll, {
      button: 0,
      clientX: 112 + 64 + 8,
      clientY: TOP + RULER_H + 1 * 24 + 10,
      pointerId: 1,
    });
    expect(onAddNote).toHaveBeenCalledWith({
      start: 1,
      duration: 1,
      pitchMidicents: 6000,
      rowId: 'voice:kick',
      velocity: 0.8,
    });
  });

  it('keeps default 12-EDO DOM and callback payloads identical when rows is omitted (W-11)', () => {
    const onAddNote = vi.fn();
    const onMoveNotes = vi.fn();
    render(
      <Harness
        notes={[{ id: 'c4', start: 1, duration: 1, pitchMidicents: 6000, label: 'C4' }]}
        selectedIds={['c4']}
        onAddNote={onAddNote}
        onMoveNotes={onMoveNotes}
      />
    );
    measure();
    expect(document.querySelectorAll('[data-midi]')).toHaveLength(128);
    expect(document.querySelector('[data-row-id]')).toBeNull();

    const roll = screen.getByRole('group', { name: /Piano roll/ });
    const noteEl = screen.getByTitle(/^C4/);
    fireEvent.pointerDown(noteEl, {
      button: 0,
      clientX: 72 + 96,
      clientY: TOP + RULER_H + (127 - 60) * 24 + 12,
      pointerId: 1,
    });
    fireEvent.pointerMove(roll, {
      clientX: 72 + 96,
      clientY: TOP + RULER_H + (127 - 62) * 24 + 12,
      pointerId: 1,
    });
    fireEvent.pointerUp(roll, {
      clientX: 72 + 96,
      clientY: TOP + RULER_H + (127 - 62) * 24 + 12,
      pointerId: 1,
    });
    expect(onMoveNotes).toHaveBeenCalledWith(['c4'], { start: 0, pitchMidicents: 200 });
  });
});
