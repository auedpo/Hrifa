import { act, fireEvent, render, screen, userEvent, waitFor, within } from '@test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { frameLoop } from '../../../lib/core';
import { transportStore } from '../audio/transportStore';
import { CompositionSettingsProvider } from '../compositionSettings';
import { DeskProvider } from '../desk';
import { seedDesk } from '../deskTestUtils';
import { historyChangeCount, resetHistory, undo } from '../history';
import { PIXELS_PER_QUARTER } from '../scene/arrangerGeometry';
import { ScenePlaybackHost } from '../scene/ScenePlaybackHost';
import { writeSceneSession } from '../scene/sceneSession';
import {
  claveBlock,
  collectionBlock,
  objectBlock,
  returnTrackBlock,
  sceneBlock,
  trackBlock,
} from '../scene/sceneTestHelpers';
import { ArrangerPanel } from './ArrangerPanel';
import { OpenDeviceChainContext } from './OpenDataBlockContext';
import { mockEngine, mockEngineState } from './sceneEngineMock';
import { OutlinerPanel, PropertiesPanel } from './ScenePanels';
import { TransportBar } from './TransportBar';

vi.mock('../audio/AudioEngineProvider', async () => {
  const { mockEngine } = await import('./sceneEngineMock');
  return { useAudioEngine: () => mockEngine };
});

async function renderArranger() {
  await seedDesk([
    claveBlock(),
    sceneBlock('scene-1', 'root'),
    collectionBlock('root', ['t1']),
    trackBlock('t1', false, 'Track 1'),
    objectBlock(
      'lead',
      { start: 4, duration: 4, primaryDataRef: { id: 'clave' }, trackRef: { id: 't1' } },
      'Lead'
    ),
    objectBlock(
      'bass',
      { parentRef: { id: 'lead' }, start: 2, duration: 2, trackRef: { id: 't1' } },
      'Bass'
    ),
    objectBlock(
      'tail',
      { parentRef: { id: 'lead' }, start: 3, duration: 3, trackRef: { id: 't1' } },
      'Tail'
    ),
    objectBlock('echo', { start: 0, duration: 4, mute: true, trackRef: { id: 't1' } }, 'Echo'),
  ]);
  writeSceneSession({ activeSceneId: 'scene-1', selectedId: null });
  render(
    <CompositionSettingsProvider>
      <DeskProvider>
        <OutlinerPanel />
        <ScenePlaybackHost />
        <ArrangerPanel />
        <PropertiesPanel />
        <TransportBar selectedInstanceId={null} />
      </DeskProvider>
    </CompositionSettingsProvider>
  );
  await screen.findByRole('button', { name: 'Block Lead' }, { timeout: 5000 });
}

const block = (name: string) => screen.getByRole('button', { name: `Block ${name}` });
const leftOf = (name: string) => Number.parseFloat(block(name).style.left);
// The header transport holds the only Play and Stop (c616872, AUDITFIXES-6). Playing is
// `aria-pressed` on Play, not a Play/Stop label swap.
const playButton = () => screen.getByRole('button', { name: 'Play' });
const stopButton = () => screen.getByRole('button', { name: 'Stop' });

beforeEach(() => {
  localStorage.clear();
  resetHistory();
  mockEngineState.reset();
  // A pending start or a refusal must never leak from one test into the next.
  transportStore.reset();
});

describe('the Arranger (O2b)', () => {
  it('draws ONE row for the Track with a block per object, a child later by its relative start', async () => {
    await renderArranger();
    // One row per Track (TK2): the Track's name, not one row per object; the root Collection has no band.
    expect(within(screen.getAllByRole('rowheader')[0]).getByText('Track 1')).toBeInTheDocument();
    expect(screen.getAllByRole('rowheader')).toHaveLength(2);
    expect(screen.getAllByRole('row')).toHaveLength(2);
    expect(screen.getAllByRole('row')[0]).toHaveAttribute('aria-level', '1');
    expect(screen.getAllByRole('button', { name: /^Block / })).toHaveLength(4);
    expect(leftOf('Lead')).toBe(4 * PIXELS_PER_QUARTER);
    // Bass: world start = Lead 4 + relative 2.
    expect(leftOf('Bass')).toBe(6 * PIXELS_PER_QUARTER);
    expect(block('Lead').style.width).toBe(`${4 * PIXELS_PER_QUARTER}px`);
  });

  it('marks a muted object block', async () => {
    await renderArranger();
    expect(block('Echo')).toHaveAttribute('data-muted', 'true');
    expect(block('Lead')).toHaveAttribute('data-muted', 'false');
  });

  it('clicking a block selects it and its Outliner row', async () => {
    await renderArranger();
    await userEvent.click(block('Bass'));
    await waitFor(() => expect(block('Bass')).toHaveAttribute('aria-pressed', 'true'));
    expect(screen.getByRole('treeitem', { name: /Bass/ })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByLabelText('Name')).toHaveValue('Bass');
  });

  it('a start change through the shared commit moves the block (and its child)', async () => {
    await renderArranger();
    await userEvent.click(block('Lead'));
    // Start is a scrub box: a click without a drag opens text entry (bar 3, beat 1, tick 1 = 8 quarters).
    const start = await screen.findByRole('spinbutton', { name: 'Start' });
    fireEvent.pointerDown(start, { button: 0, clientX: 10 });
    fireEvent.pointerUp(start, { button: 0, clientX: 10, ctrlKey: true });
    const input = await screen.findByRole('textbox', { name: 'Start' });
    fireEvent.change(input, { target: { value: '3.1.1.00' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(leftOf('Lead')).toBe(8 * PIXELS_PER_QUARTER));
    // The child keeps its relative start, so it follows its parent.
    expect(leftOf('Bass')).toBe(10 * PIXELS_PER_QUARTER);
  });

  it('draws a note preview inside a block with data and none in an empty one', async () => {
    await renderArranger();
    await waitFor(() =>
      expect(within(block('Lead')).getByTestId('arranger-preview')).toBeInTheDocument()
    );
    expect(
      within(block('Lead')).getByTestId('arranger-preview').querySelector('path')
    ).toHaveAttribute('d', expect.stringMatching(/^M/));
    expect(within(block('Echo')).queryByTestId('arranger-preview')).toBeNull();
    expect(within(block('Bass')).queryByTestId('arranger-preview')).toBeNull();
  });

  it('a child past its parent end is drawn at full width, with no cut mark (W-79)', async () => {
    await renderArranger();
    // Tail: world 7 to 10, Lead ends at 8: the whole 3 quarters stay.
    expect(block('Tail').style.width).toBe(`${3 * PIXELS_PER_QUARTER}px`);
    expect(block('Tail').querySelector('[data-cut]')).toBeNull();
  });
});

describe('the playhead and the header transport', () => {
  const frames = new Map<number, FrameRequestCallback>();
  let nextFrame = 0;
  const runFrame = async (time: number) => {
    await waitFor(() => expect(frames.size).toBeGreaterThan(0));
    const due = [...frames.values()];
    frames.clear();
    act(() => due.forEach((callback) => callback(time)));
  };
  const line = () => screen.getByTestId('arranger-playhead');
  const playStart = () => screen.getByTestId('arranger-play-start');

  beforeEach(() => {
    frames.clear();
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      nextFrame += 1;
      frames.set(nextFrame, callback);
      return nextFrame;
    });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  async function playFromHeader() {
    await renderArranger();
    await waitFor(() => expect(playButton()).toBeEnabled());
    await userEvent.click(playButton());
    await waitFor(() => expect(mockEngineState.played).toHaveLength(1));
    // The session is stamped with the scene id, which is what the playhead follows.
    expect(mockEngineState.played[0].plan.sourceId).toBe('scene-1');
    await waitFor(() => expect(playButton()).toHaveAttribute('aria-pressed', 'true'));
  }

  async function expectLineFollowsAndStops() {
    // Before the material starts (the engine clock already includes a count-in) the line is hidden.
    await runFrame(500);
    expect(line().style.visibility).toBe('hidden');
    // 1 s at 120 beats per minute is 2 quarter notes, then 2 s is 4.
    await runFrame(2000);
    expect(line().style.visibility).toBe('visible');
    expect(line().style.transform).toBe(`translate3d(${2 * PIXELS_PER_QUARTER}px, 0, 0)`);
    await runFrame(3000);
    expect(line().style.transform).toBe(`translate3d(${4 * PIXELS_PER_QUARTER}px, 0, 0)`);
    // The play start marker stays where play began while the line moves.
    expect(playStart().style.visibility).toBe('visible');
    expect(playStart().style.transform).toBe('translate3d(0px, 0, 0)');

    await userEvent.click(stopButton());
    await waitFor(() => expect(playButton()).toHaveAttribute('aria-pressed', 'false'));
    expect(mockEngineState.stopped).toBe(1);
    // Stopped, the moving line is hidden and the play start marker shows the place (M11).
    expect(line().style.visibility).toBe('hidden');
    expect(playStart().style.visibility).toBe('visible');
    expect(playStart().style.transform).toBe('translate3d(0px, 0, 0)');
    // A seek while stopped moves the marker at once, also back to bar 1 (human 2026-12-02: the position
    // "should immediately move ... it waits to move until next playback begins").
    act(() => transportStore.requestSeek(3));
    expect(playStart().style.transform).toBe(`translate3d(${3 * PIXELS_PER_QUARTER}px, 0, 0)`);
    expect(line().style.visibility).toBe('hidden');
    act(() => transportStore.requestSeek(0));
    expect(playStart().style.transform).toBe('translate3d(0px, 0, 0)');
    // The playhead's frame subscription has ended. (Raw `frames` may still hold the header
    // tooltip's transition frames, which are not the playhead.)
    expect(frameLoop.size).toBe(0);
  }

  it('the header Play draws the line, which follows the clock and ends on the header Stop', async () => {
    await playFromHeader();
    await expectLineFollowsAndStops();
  });

  it('the header Play stays enabled on a scene with no sound: Space and Play always run the playhead', async () => {
    await seedDesk([
      sceneBlock('scene-1', 'root'),
      collectionBlock('root', ['o']),
      objectBlock('o'),
    ]);
    writeSceneSession({ activeSceneId: 'scene-1', selectedId: null });
    render(
      <CompositionSettingsProvider>
        <DeskProvider>
          <ScenePlaybackHost />
          <ArrangerPanel />
          <TransportBar selectedInstanceId={null} />
        </DeskProvider>
      </CompositionSettingsProvider>
    );
    // The desk loads asynchronously: until the scene is read the reason is "Create or choose a scene",
    // so wait for the settled reason instead of reading it once. The playback host owns the scene playback
    // and publishes the reason; the header Play shows it.
    await waitFor(() =>
      expect(playButton().getAttribute('data-info') ?? '').not.toMatch(/Create or choose a scene/)
    );
    expect(playButton().getAttribute('data-info') ?? '').not.toMatch(/Add an object with data/);
    expect(playButton()).not.toBeDisabled();
  });
});

describe('a click on a block (no dead zone used to move it)', () => {
  async function renderOffGrid() {
    await seedDesk([
      sceneBlock('scene-1', 'root'),
      collectionBlock('root', ['short']),
      objectBlock('short', { start: 0.75, duration: 0.5 }, 'Short'),
    ]);
    writeSceneSession({ activeSceneId: 'scene-1', selectedId: null });
    render(
      <CompositionSettingsProvider>
        <DeskProvider>
          <ArrangerPanel />
        </DeskProvider>
      </CompositionSettingsProvider>
    );
    await screen.findByRole('button', { name: 'Block Short' }, { timeout: 5000 });
  }

  it('selects, writes nothing and keeps an off-grid start and a sub-beat length', async () => {
    await renderOffGrid();
    const target = screen.getByRole('button', { name: 'Block Short' });
    const handle = target.querySelector('span:last-child') as HTMLElement;
    const before = historyChangeCount();
    fireEvent.pointerDown(target, { button: 0, clientX: 100, pointerId: 1 });
    fireEvent.pointerUp(target, { button: 0, clientX: 100, pointerId: 1 });
    fireEvent.pointerDown(handle, { button: 0, clientX: 200, pointerId: 1 });
    fireEvent.pointerUp(handle, { button: 0, clientX: 200, pointerId: 1 });
    await waitFor(() => expect(target).toHaveAttribute('aria-pressed', 'true'));
    expect(historyChangeCount()).toBe(before);
    expect(target.style.left).toBe(`${0.75 * PIXELS_PER_QUARTER}px`);
    expect(target.style.width).toBe(`${0.5 * PIXELS_PER_QUARTER}px`);
  });

  it('a pointercancel after moving throws the drag away', async () => {
    await renderOffGrid();
    const target = screen.getByRole('button', { name: 'Block Short' });
    const before = historyChangeCount();
    fireEvent.pointerDown(target, { button: 0, clientX: 100, pointerId: 1 });
    fireEvent.pointerMove(target, { clientX: 100 + PIXELS_PER_QUARTER, pointerId: 1 });
    expect(target.style.left).not.toBe(`${0.75 * PIXELS_PER_QUARTER}px`);
    fireEvent.pointerCancel(target, { pointerId: 1 });
    expect(target.style.left).toBe(`${0.75 * PIXELS_PER_QUARTER}px`);
    expect(historyChangeCount()).toBe(before);
  });

  it('a real drag commits once on release', async () => {
    await renderOffGrid();
    const target = screen.getByRole('button', { name: 'Block Short' });
    const before = historyChangeCount();
    fireEvent.pointerDown(target, { button: 0, clientX: 100, pointerId: 1 });
    fireEvent.pointerMove(target, { clientX: 100 + PIXELS_PER_QUARTER, pointerId: 1 });
    fireEvent.pointerUp(target, { button: 0, clientX: 100 + PIXELS_PER_QUARTER, pointerId: 1 });
    // World 0.75 + 1 snaps to 2; one undo step brings it back.
    await waitFor(() => expect(target.style.left).toBe(`${2 * PIXELS_PER_QUARTER}px`));
    expect(historyChangeCount()).toBeGreaterThan(before);
    act(() => undo());
    await waitFor(() => expect(target.style.left).toBe(`${0.75 * PIXELS_PER_QUARTER}px`));
  });
});

describe('Play while the engine is still starting', () => {
  const outlinerLine = () => screen.getAllByRole('status')[0];
  const expectNotPlaying = () => expect(playButton()).toHaveAttribute('aria-pressed', 'false');

  beforeEach(() => {
    mockEngineState.hold = true;
  });
  afterEach(() => {
    // Leave no pending start or live session in the shared controller store.
    mockEngineState.hold = false;
    act(() => mockEngineState.resolvePending());
    act(() => mockEngine.stopSource('scene-1'));
  });

  async function startPending() {
    await renderArranger();
    await waitFor(() => expect(playButton()).toBeEnabled());
    await userEvent.click(playButton());
    await waitFor(() => expect(mockEngineState.played).toHaveLength(1));
    // The start is pending: no session exists yet.
    expect(mockEngineState.live()).toEqual([]);
  }

  // The header Stop also cancels a start still loading (human 2026-11-30: "Stop cancels").
  it('Stop during the wait cancels the start: nothing sounds when it resolves', async () => {
    await startPending();
    await userEvent.click(stopButton());
    act(() => mockEngineState.resolvePending());
    await waitFor(() => expect(mockEngineState.stopped).toBe(1));
    expect(mockEngineState.live()).toEqual([]);
    expect(mockEngineState.played).toHaveLength(1);
    expectNotPlaying();
  });

  it('Stop then Play again leaves exactly one live session when both starts resolve', async () => {
    await startPending();
    await userEvent.click(stopButton());
    await userEvent.click(playButton());
    await waitFor(() => expect(mockEngineState.played).toHaveLength(2));
    act(() => mockEngineState.resolvePending());
    await waitFor(() => expect(mockEngineState.live()).toEqual(['scene-1']));
    await waitFor(() => expect(playButton()).toHaveAttribute('aria-pressed', 'true'));
  });

  // Skipped (human 2026-11-30: "Backlog it"; BACKLOG "Scene playback messages are shown nowhere"):
  // since AUDITFIXES-6 the Outliner status line shows only op errors and warnings, and
  // `useScenePlayback`'s `status` ("Playing the scene.", "Preview complete.", start errors) is
  // rendered nowhere. Unskip with the place the workbench arc picks for them.
  it.skip("the Outliner's status line follows the engine, not the control that started", async () => {
    await startPending();
    expect(outlinerLine()).toHaveTextContent('Playing the scene.');
    act(() => mockEngineState.resolvePending());
    await waitFor(() => expect(mockEngineState.live()).toEqual(['scene-1']));
    await userEvent.click(stopButton());
    await waitFor(() => expect(outlinerLine()).toHaveTextContent(/^$/));
  });

  it('the header Play clears when the engine ends the session without a completion callback', async () => {
    await startPending();
    act(() => mockEngineState.resolvePending());
    await waitFor(() => expect(mockEngineState.live()).toEqual(['scene-1']));
    await waitFor(() => expect(playButton()).toHaveAttribute('aria-pressed', 'true'));
    act(() => mockEngine.stopSource('scene-1'));
    await waitFor(() => expectNotPlaying());
  });

  it('changing the active scene stops the old scene', async () => {
    await seedDesk([
      claveBlock(),
      sceneBlock('scene-1', 'root'),
      collectionBlock('root', ['lead']),
      objectBlock('lead', { start: 0, duration: 4, primaryDataRef: { id: 'clave' } }, 'Lead'),
      sceneBlock('scene-2', 'root2'),
      collectionBlock('root2', []),
    ]);
    writeSceneSession({ activeSceneId: 'scene-1', selectedId: null });
    render(
      <CompositionSettingsProvider>
        <DeskProvider>
          <OutlinerPanel />
          <ScenePlaybackHost />
          <ArrangerPanel />
          <TransportBar selectedInstanceId={null} />
        </DeskProvider>
      </CompositionSettingsProvider>
    );
    await waitFor(() => expect(playButton()).toBeEnabled());
    mockEngineState.hold = false;
    await userEvent.click(playButton());
    await waitFor(() => expect(mockEngineState.live()).toEqual(['scene-1']));
    act(() => writeSceneSession({ activeSceneId: 'scene-2', selectedId: null }));
    await waitFor(() => expect(mockEngineState.live()).toEqual([]));
    expectNotPlaying();
  });
});

describe('edge strips and row height (O2d)', () => {
  async function renderTwo() {
    await seedDesk([
      claveBlock(),
      sceneBlock('scene-1', 'root'),
      collectionBlock('root', ['t1', 'second']),
      collectionBlock('second', ['t2']),
      trackBlock('t1'),
      trackBlock('t2'),
      objectBlock(
        'loop',
        { start: 4, duration: 8, primaryDataRef: { id: 'clave' }, trackRef: { id: 't1' } },
        'Loop'
      ),
      objectBlock(
        'shot',
        {
          start: 20,
          duration: 8,
          mapping: 'one-shot',
          primaryDataRef: { id: 'clave' },
          trackRef: { id: 't2' },
        },
        'Shot'
      ),
    ]);
    writeSceneSession({ activeSceneId: 'scene-1', selectedId: null });
    render(
      <CompositionSettingsProvider>
        <DeskProvider>
          <ArrangerPanel />
        </DeskProvider>
      </CompositionSettingsProvider>
    );
    await screen.findByRole('button', { name: 'Block Loop' }, { timeout: 5000 });
  }
  const edge = (name: string, side: 'left' | 'right') =>
    block(name).querySelector(`[data-edge="${side}"]`) as HTMLElement;

  it('both edges are grab strips with the length wording; a Loop says it extends the loop and spans the full height', async () => {
    await renderTwo();
    expect(edge('Loop', 'left').getAttribute('data-info')).toMatch(/^Drag to extend the loop/);
    expect(edge('Loop', 'right').getAttribute('data-info')).toMatch(/^Drag to extend the loop/);
    expect(edge('Shot', 'left').getAttribute('data-info')).toMatch(/^Drag to change the length/);
    expect(edge('Loop', 'left').className).toMatch(/edgeFull/);
    expect(edge('Shot', 'left').className).not.toMatch(/edgeFull/);
    expect(edge('Shot', 'right').className).not.toMatch(/edgeFull/);
  });

  it('dragging the left edge out on a Loop commits once: start and length move, the right end stays', async () => {
    await renderTwo();
    const before = historyChangeCount();
    const strip = edge('Loop', 'left');
    fireEvent.pointerDown(strip, { button: 0, clientX: 500, pointerId: 1 });
    fireEvent.pointerMove(strip, { clientX: 500 - PIXELS_PER_QUARTER, pointerId: 1 });
    // Live, from local state only.
    expect(leftOf('Loop')).toBe(3 * PIXELS_PER_QUARTER);
    expect(block('Loop').style.width).toBe(`${9 * PIXELS_PER_QUARTER}px`);
    fireEvent.pointerUp(strip, { button: 0, clientX: 500 - PIXELS_PER_QUARTER, pointerId: 1 });
    await waitFor(() => expect(historyChangeCount()).toBeGreaterThan(before));
    expect(leftOf('Loop')).toBe(3 * PIXELS_PER_QUARTER);
    act(() => undo());
    await waitFor(() => expect(leftOf('Loop')).toBe(4 * PIXELS_PER_QUARTER));
  });

  it('the default Track row is 2.5rem tall; dragging the bottom grip keeps a per-Track height in the session, not in history', async () => {
    await renderTwo();
    // The rows are: Track t1, the band of the Collection "second" (1.5rem), Track t2.
    const rows = Array.from(document.querySelectorAll<HTMLElement>('[data-lane]'));
    expect(rows).toHaveLength(2);
    expect(rows[0].style.height).toBe('2.5rem');
    const before = historyChangeCount();
    const grip = screen.getAllByTestId('arranger-row-grip')[0];
    fireEvent.pointerDown(grip, { button: 0, clientY: 100, pointerId: 1 });
    fireEvent.pointerMove(grip, { clientY: 132, pointerId: 1 });
    expect(rows[0].style.height).toBe('4.5rem');
    fireEvent.pointerUp(grip, { button: 0, clientY: 132, pointerId: 1 });
    expect(rows[0].style.height).toBe('4.5rem');
    expect(rows[1].style.height).toBe('2.5rem');
    expect(historyChangeCount()).toBe(before);
    expect(JSON.parse(localStorage.getItem('hrifa.scene-session.v1') ?? '{}').rowHeights).toEqual({
      t1: 4.5,
    });
  });

  it('a row height stays within its limits', async () => {
    await renderTwo();
    const row = screen.getAllByRole('row')[0];
    const grip = screen.getAllByTestId('arranger-row-grip')[0];
    fireEvent.pointerDown(grip, { button: 0, clientY: 100, pointerId: 1 });
    fireEvent.pointerMove(grip, { clientY: -500, pointerId: 1 });
    expect(row.style.height).toBe('1.5rem');
    fireEvent.pointerMove(grip, { clientY: 900, pointerId: 1 });
    expect(row.style.height).toBe('8rem');
    fireEvent.pointerCancel(grip, { pointerId: 1 });
    expect(row.style.height).toBe('2.5rem');
  });
});

describe('two objects of one collection (W-77)', () => {
  it('a drop onto its neighbor on one Track overlaps it where it lands, and the Track draws a second sub-row', async () => {
    await seedDesk([
      claveBlock(),
      sceneBlock('scene-1', 'root'),
      collectionBlock('root', ['t1']),
      trackBlock('t1'),
      objectBlock(
        'a',
        { primaryDataRef: { id: 'clave' }, start: 4, duration: 4, trackRef: { id: 't1' } },
        'A'
      ),
      objectBlock(
        'b',
        { primaryDataRef: { id: 'clave' }, start: 12, duration: 8, trackRef: { id: 't1' } },
        'B'
      ),
    ]);
    writeSceneSession({ activeSceneId: 'scene-1', selectedId: null });
    render(
      <CompositionSettingsProvider>
        <DeskProvider>
          <OutlinerPanel />
          <ArrangerPanel />
          <PropertiesPanel />
        </DeskProvider>
      </CompositionSettingsProvider>
    );
    // The desk loads asynchronously (IndexedDB); wait as long as renderArranger() does.
    const first = await screen.findByRole('button', { name: 'Block A' }, { timeout: 5000 });
    const second = screen.getByRole('button', { name: 'Block B' });
    // Both objects share the Track's one row.
    expect(screen.getAllByRole('row')).toHaveLength(2);
    expect(Number.parseFloat(first.style.left)).toBe(4 * PIXELS_PER_QUARTER);
    expect(Number.parseFloat(second.style.left)).toBe(12 * PIXELS_PER_QUARTER);
    // Dropping B at 7 overlaps A (4 to 8): overlap is allowed, so it lands at 7 and A stays.
    fireEvent.pointerDown(second, { button: 0, clientX: 1000, pointerId: 1 });
    fireEvent.pointerMove(second, { clientX: 1000 - 5 * PIXELS_PER_QUARTER, pointerId: 1 });
    fireEvent.pointerUp(second, { clientX: 1000 - 5 * PIXELS_PER_QUARTER, pointerId: 1 });
    await waitFor(() => expect(Number.parseFloat(second.style.left)).toBe(7 * PIXELS_PER_QUARTER));
    expect(Number.parseFloat(first.style.left)).toBe(4 * PIXELS_PER_QUARTER);
    expect(document.querySelector('[data-lane="t1"]')).toHaveAttribute('data-sublanes', '2');
  });
});

describe('track colors & timeline zoom (Arranger polish)', () => {
  it('opens the track color swatch popover and persists the chosen color', async () => {
    await renderArranger();
    const colorBar = screen.getByTestId('track-color-t1');
    expect(colorBar).toHaveAttribute('data-color', 'blue');
    await userEvent.click(colorBar);
    const cyan = await screen.findByRole('button', { name: 'cyan' });
    await userEvent.click(cyan);
    await waitFor(() =>
      expect(screen.getByTestId('track-color-t1')).toHaveAttribute('data-color', 'cyan')
    );
    expect(block('Lead')).toHaveAttribute('data-colored', 'true');
    // Pick a stepped brown swatch from the 11x3 Radix-style palette.
    await userEvent.click(screen.getByTestId('track-color-t1'));
    const brownDeep = await screen.findByRole('button', { name: 'brown deep' });
    await userEvent.click(brownDeep);
    await waitFor(() =>
      expect(screen.getByTestId('track-color-t1')).toHaveAttribute('data-color', 'brown:deep')
    );
  });

  it('drags vertically on the ruler to zoom the timeline and double-clicks to reset', async () => {
    await renderArranger();
    const ruler = screen.getByTestId('arranger-ruler');
    const initialLeft = leftOf('Lead');
    fireEvent.pointerDown(ruler, { button: 0, clientX: 200, clientY: 100, pointerId: 1 });
    fireEvent.pointerMove(ruler, { clientX: 200, clientY: 180, pointerId: 1 });
    fireEvent.pointerUp(ruler, { button: 0, clientX: 200, clientY: 180, pointerId: 1 });
    await waitFor(() => expect(leftOf('Lead')).toBeGreaterThan(initialLeft));
    expect(screen.getByTestId('arranger-zoom').textContent).not.toBe('100%');
    fireEvent.doubleClick(ruler);
    await waitFor(() => expect(leftOf('Lead')).toBe(initialLeft));
    expect(screen.getByTestId('arranger-zoom').textContent).toBe('100%');
  });

  it('supports deep Bitwig zoom down to 1/32768 and pans horizontally during 2D ruler drag', async () => {
    await renderArranger();
    const ruler = screen.getByTestId('arranger-ruler');
    const scroller = screen.getByRole('grid', { name: 'Scene timeline' });
    Object.defineProperty(scroller, 'clientWidth', { value: 600, configurable: true });
    scroller.getBoundingClientRect = () =>
      ({ left: 0, top: 0, right: 600, bottom: 400 }) as DOMRect;
    expect(screen.getByTestId('arranger-grid-unit').textContent).toBe('1/4');

    // Deep vertical drag zoom past 400% down to 1/32768 adaptive grid level.
    fireEvent.pointerDown(ruler, { button: 0, clientX: 300, clientY: 100, pointerId: 2 });
    fireEvent.pointerMove(ruler, { clientX: 240, clientY: 1200, pointerId: 2 });
    fireEvent.pointerUp(ruler, { button: 0, clientX: 240, clientY: 1200, pointerId: 2 });
    await waitFor(() =>
      expect(screen.getByTestId('arranger-grid-unit').textContent).toBe('1/32768')
    );
    expect(scroller.scrollLeft).toBeGreaterThan(0);

    fireEvent.doubleClick(ruler);
    await waitFor(() => expect(screen.getByTestId('arranger-zoom').textContent).toBe('100%'));
  });
});

describe('the Master row (M4f)', () => {
  it('is the last row, below a return track; Mute writes masterMute and a click selects the master', async () => {
    await seedDesk([
      sceneBlock('scene-1', 'root'),
      collectionBlock('root', ['t1', 'ret']),
      trackBlock('t1', false, 'Track 1'),
      returnTrackBlock('ret', 'Reverb'),
    ]);
    writeSceneSession({ activeSceneId: 'scene-1', selectedId: null });
    render(
      <CompositionSettingsProvider>
        <DeskProvider>
          <ScenePlaybackHost />
          <ArrangerPanel />
          <PropertiesPanel />
        </DeskProvider>
      </CompositionSettingsProvider>
    );
    const rows = await screen.findAllByRole('row');
    const last = rows[rows.length - 1];
    expect(last.hasAttribute('data-master-row')).toBe(true);
    expect(rows[rows.length - 2].getAttribute('data-lane')).toBe('ret');
    expect(within(last).getByText('Master')).toBeTruthy();
    const mute = within(last).getByRole('button', { name: 'Mute Master' });
    expect(mute.getAttribute('aria-pressed')).toBe('false');
    await userEvent.click(mute);
    await waitFor(() =>
      expect(
        within(screen.getAllByRole('row').at(-1) as HTMLElement)
          .getByRole('button', { name: 'Unmute Master' })
          .getAttribute('aria-pressed')
      ).toBe('true')
    );
    await userEvent.click(within(last).getByText('Master'));
    await waitFor(() =>
      expect(screen.getAllByRole('row').at(-1)?.getAttribute('aria-selected')).toBe('true')
    );
    // The row shows the master gain with the same pill as a track row; Properties shows Master Output.
    expect(within(last).getByRole('slider', { name: 'Gain Master' })).toBeTruthy();
    expect(screen.getByLabelText('Master Gain dB')).toBeTruthy();
  });

  it('a double-click on the Master name selects it and opens the device chain', async () => {
    await seedDesk([
      sceneBlock('scene-1', 'root'),
      collectionBlock('root', ['t1']),
      trackBlock('t1', false, 'Track 1'),
    ]);
    writeSceneSession({ activeSceneId: 'scene-1', selectedId: null });
    const openChain = vi.fn();
    render(
      <CompositionSettingsProvider>
        <DeskProvider>
          <OpenDeviceChainContext.Provider value={openChain}>
            <ScenePlaybackHost />
            <ArrangerPanel />
          </OpenDeviceChainContext.Provider>
        </DeskProvider>
      </CompositionSettingsProvider>
    );
    const rows = await screen.findAllByRole('row');
    const last = rows[rows.length - 1];
    await userEvent.dblClick(within(last).getByText('Master'));
    await waitFor(() =>
      expect(screen.getAllByRole('row').at(-1)?.getAttribute('aria-selected')).toBe('true')
    );
    expect(openChain).toHaveBeenCalledTimes(1);
  });

  async function renderBottom(blocks: Parameters<typeof seedDesk>[0]) {
    await seedDesk(blocks);
    writeSceneSession({ activeSceneId: 'scene-1', selectedId: null });
    render(
      <CompositionSettingsProvider>
        <DeskProvider>
          <ScenePlaybackHost />
          <ArrangerPanel />
        </DeskProvider>
      </CompositionSettingsProvider>
    );
  }

  it('pins the return tracks and Master in a bottom section, after every ordinary row', async () => {
    await renderBottom([
      sceneBlock('scene-1', 'root'),
      collectionBlock('root', ['ret', 't1', 't2']),
      returnTrackBlock('ret', 'Reverb'),
      trackBlock('t1', false, 'Track 1'),
      trackBlock('t2', false, 'Track 2'),
    ]);
    const bottom = await waitFor(() => {
      const el = document.querySelector<HTMLElement>('[data-role="arranger-bottom"]');
      expect(el).not.toBeNull();
      return el as HTMLElement;
    });
    const rows = screen.getAllByRole('row');
    const inside = within(bottom).getAllByRole('row');
    expect(inside).toHaveLength(2);
    expect(inside[0].getAttribute('data-lane')).toBe('ret');
    expect(inside[1].hasAttribute('data-master-row')).toBe(true);
    expect(rows.slice(-2)).toEqual(inside);
    expect(rows.slice(0, -2).map((row) => row.getAttribute('data-lane'))).toEqual(['t1', 't2']);
  });

  it('an empty scene still shows the Master row and the empty message', async () => {
    await renderBottom([sceneBlock('scene-1', 'root'), collectionBlock('root', [])]);
    await screen.findByRole('button', { name: 'Mute Master' });
    expect(screen.getByText('Nothing in this scene yet.')).toBeTruthy();
    expect(document.querySelector('[data-role="arranger-bottom"]')).not.toBeNull();
  });

  it('a clip dragged onto a return-track row lands on that track', async () => {
    await renderBottom([
      claveBlock(),
      sceneBlock('scene-1', 'root'),
      collectionBlock('root', ['t1', 'ret']),
      trackBlock('t1', false, 'Track 1'),
      returnTrackBlock('ret', 'Reverb'),
      objectBlock(
        'lead',
        { start: 4, duration: 4, primaryDataRef: { id: 'clave' }, trackRef: { id: 't1' } },
        'Lead'
      ),
    ]);
    const lead = await screen.findByRole('button', { name: 'Block Lead' });
    const rowOf = (id: string) => document.querySelector<HTMLElement>(`[data-lane="${id}"]`);
    const rect = (top: number) => () =>
      ({ top, bottom: top + 40, left: 0, right: 900, width: 900, height: 40 }) as DOMRect;
    (rowOf('t1') as HTMLElement).getBoundingClientRect = rect(0);
    (rowOf('ret') as HTMLElement).getBoundingClientRect = rect(100);
    fireEvent.pointerDown(lead, { button: 0, clientX: 300, clientY: 20, pointerId: 1 });
    fireEvent.pointerMove(lead, { clientX: 300, clientY: 120, pointerId: 1 });
    fireEvent.pointerUp(lead, { button: 0, clientX: 300, clientY: 120, pointerId: 1 });
    await waitFor(() =>
      expect(
        within(rowOf('ret') as HTMLElement).getByRole('button', { name: 'Block Lead' })
      ).toBeTruthy()
    );
  });
});
