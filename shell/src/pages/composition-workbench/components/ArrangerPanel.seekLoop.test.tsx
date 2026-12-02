import { fireEvent, render, screen, waitFor } from '@test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SAVED_TRANSPORT_POSITION_KEY } from '../audio/savedTransportPosition';
import { transportStore } from '../audio/transportStore';
import { CompositionSettingsProvider } from '../compositionSettings';
import { DeskProvider } from '../desk';
import { seedDesk } from '../deskTestUtils';
import { resetHistory } from '../history';
import { PIXELS_PER_QUARTER } from '../scene/arrangerGeometry';
import { ScenePlaybackHost } from '../scene/ScenePlaybackHost';
import { writeSceneSession } from '../scene/sceneSession';
import {
  claveBlock,
  collectionBlock,
  objectBlock,
  sceneBlock,
  trackBlock,
} from '../scene/sceneTestHelpers';
import { ArrangerPanel } from './ArrangerPanel';
import { mockEngineState } from './sceneEngineMock';
import { TransportBar } from './TransportBar';

vi.mock('../audio/AudioEngineProvider', async () => {
  const { mockEngine } = await import('./sceneEngineMock');
  return { useAudioEngine: () => mockEngine };
});

async function renderArrangerOnly() {
  await seedDesk([
    claveBlock(),
    sceneBlock('scene-1', 'root'),
    collectionBlock('root', ['t1']),
    trackBlock('t1', false, 'Track 1'),
    objectBlock(
      'lead',
      { start: 0, duration: 8, primaryDataRef: { id: 'clave' }, trackRef: { id: 't1' } },
      'Lead'
    ),
  ]);
  writeSceneSession({ activeSceneId: 'scene-1', selectedId: null });
  render(
    <CompositionSettingsProvider>
      <DeskProvider>
        <TransportBar selectedInstanceId={null} />
        <ScenePlaybackHost />
        <ArrangerPanel />
      </DeskProvider>
    </CompositionSettingsProvider>
  );
  await screen.findByRole('button', { name: 'Block Lead' }, { timeout: 5000 });
}

beforeEach(() => {
  localStorage.clear();
  resetHistory();
  mockEngineState.reset();
  transportStore.reset();
});

describe('Arranger ruler seek, loop region, and Spacebar play/pause', () => {
  it('seeks playhead on ruler click, toggles/drags loop band, and toggles playback on Space', async () => {
    await renderArrangerOnly();
    const ruler = screen.getByTestId('arranger-ruler');
    const scroller = screen.getByRole('grid', { name: 'Scene timeline' });
    scroller.getBoundingClientRect = () =>
      ({ left: 0, top: 0, right: 1200, bottom: 400, width: 1200, height: 400 }) as DOMRect;
    Object.defineProperty(scroller, 'clientWidth', { value: 1200, configurable: true });

    // 14rem * 16px = 224px name gutter; click at 224 + 2 * PIXELS_PER_QUARTER -> quarter 2
    const clickX = 14 * 16 + 2 * PIXELS_PER_QUARTER;
    fireEvent.pointerDown(ruler, { button: 0, clientX: clickX, clientY: 12, pointerId: 1 });
    fireEvent.pointerUp(ruler, { button: 0, clientX: clickX, clientY: 12, pointerId: 1 });
    expect(transportStore.getSnapshot().playheadQuarters).toBe(2);

    // Toggle Loop on and drag the loop band right edge +2 quarters
    const loopBtn = screen.getByRole('button', { name: 'Loop' });
    fireEvent.click(loopBtn);
    expect(transportStore.getSnapshot().loop.enabled).toBe(true);
    const loopBand = screen.getByTestId('arranger-loop-band');
    loopBand.getBoundingClientRect = () =>
      ({
        left: 0,
        top: 0,
        right: 4 * PIXELS_PER_QUARTER,
        bottom: 5,
        width: 4 * PIXELS_PER_QUARTER,
        height: 5,
      }) as DOMRect;
    fireEvent.pointerDown(loopBand, {
      button: 0,
      clientX: 4 * PIXELS_PER_QUARTER - 2,
      clientY: 2,
      pointerId: 2,
    });
    fireEvent.pointerMove(loopBand, {
      button: 0,
      clientX: 6 * PIXELS_PER_QUARTER - 2,
      clientY: 2,
      pointerId: 2,
    });
    // Mid-drag the live loop moved but nothing new was saved; the write comes on release.
    expect(transportStore.getSnapshot().loop.endQuarters).toBe(6);
    expect(JSON.parse(localStorage.getItem(SAVED_TRANSPORT_POSITION_KEY) ?? '{}')).toMatchObject({
      loop: { endQuarters: 4 },
    });
    fireEvent.pointerUp(loopBand, {
      button: 0,
      clientX: 6 * PIXELS_PER_QUARTER - 2,
      clientY: 2,
      pointerId: 2,
    });
    expect(transportStore.getSnapshot().loop.endQuarters).toBe(6);
    expect(JSON.parse(localStorage.getItem(SAVED_TRANSPORT_POSITION_KEY) ?? '{}')).toMatchObject({
      loop: { enabled: true, startQuarters: 0, endQuarters: 6 },
    });

    // Spacebar starts playback from the timeline grid
    fireEvent.keyDown(scroller, { key: ' ', code: 'Space' });
    await waitFor(() => expect(mockEngineState.played).toHaveLength(1));
  });

  it('Spacebar toggles Arranger playback from focused buttons/switches without toggling them, and ScrubNumber, but yields to text inputs', async () => {
    await renderArrangerOnly();
    const muteBtn = screen.getByRole('button', { name: 'Mute Track 1' });
    muteBtn.focus();
    expect(muteBtn).toHaveAttribute('aria-pressed', 'false');

    // Space keydown + keyup on focused Mute button must start playback and prevent default on keyup
    const downEvt = new KeyboardEvent('keydown', {
      key: ' ',
      code: 'Space',
      bubbles: true,
      cancelable: true,
    });
    muteBtn.dispatchEvent(downEvt);
    expect(downEvt.defaultPrevented).toBe(true);
    const upEvt = new KeyboardEvent('keyup', {
      key: ' ',
      code: 'Space',
      bubbles: true,
      cancelable: true,
    });
    muteBtn.dispatchEvent(upEvt);
    expect(upEvt.defaultPrevented).toBe(true);
    await waitFor(() => expect(mockEngineState.played).toHaveLength(1));
    expect(muteBtn).toHaveAttribute('aria-pressed', 'false');
    await waitFor(() => expect(mockEngineState.live().length).toBeGreaterThan(0));

    // Stop playback via Space on a checkbox/switch input
    const switchInput = document.createElement('input');
    switchInput.type = 'checkbox';
    document.body.appendChild(switchInput);
    switchInput.focus();
    const switchDown = new KeyboardEvent('keydown', {
      key: ' ',
      code: 'Space',
      bubbles: true,
      cancelable: true,
    });
    switchInput.dispatchEvent(switchDown);
    expect(switchDown.defaultPrevented).toBe(true);
    switchInput.remove();

    // Text input must NOT be intercepted by Spacebar
    const textInput = document.createElement('input');
    textInput.type = 'text';
    document.body.appendChild(textInput);
    textInput.focus();
    const textDown = new KeyboardEvent('keydown', {
      key: ' ',
      code: 'Space',
      bubbles: true,
      cancelable: true,
    });
    textInput.dispatchEvent(textDown);
    expect(textDown.defaultPrevented).toBe(false);
    textInput.remove();

    // ScrubNumber (role="spinbutton") in TransportBar no longer eats Space: it toggles playback
    const tempoScrub = screen.getByRole('spinbutton', { name: 'Tempo' });
    tempoScrub.focus();
    await waitFor(() => expect(mockEngineState.live()).toHaveLength(0));
    fireEvent.keyDown(tempoScrub, { key: ' ', code: 'Space' });
    await waitFor(() => expect(mockEngineState.live().length).toBeGreaterThan(0));
    expect(screen.queryByRole('textbox', { name: 'Tempo' })).toBeNull();
  });

  it('toggles exclusive solo on click, additive solo on Ctrl+click, and solo-in-front on Alt+click', async () => {
    await seedDesk([
      claveBlock(),
      sceneBlock('scene-1', 'root'),
      collectionBlock('root', ['t1', 't2']),
      trackBlock('t1', false, 'Track 1'),
      trackBlock('t2', false, 'Track 2'),
      objectBlock(
        'o1',
        { start: 0, duration: 4, primaryDataRef: { id: 'clave' }, trackRef: { id: 't1' } },
        'Clip 1'
      ),
      objectBlock(
        'o2',
        { start: 0, duration: 4, primaryDataRef: { id: 'clave' }, trackRef: { id: 't2' } },
        'Clip 2'
      ),
    ]);
    writeSceneSession({ activeSceneId: 'scene-1', selectedId: null });
    render(
      <CompositionSettingsProvider>
        <DeskProvider>
          <ScenePlaybackHost />
          <ArrangerPanel />
        </DeskProvider>
      </CompositionSettingsProvider>
    );
    const solo1 = await screen.findByRole('button', { name: 'Solo Track 1' });
    const solo2 = screen.getByRole('button', { name: 'Solo Track 2' });
    // Single click = exclusive solo
    fireEvent.click(solo1);
    expect(solo1).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(solo2);
    expect(solo1).toHaveAttribute('aria-pressed', 'false');
    expect(solo2).toHaveAttribute('aria-pressed', 'true');
    // Ctrl+click = additive solo
    fireEvent.click(solo1, { ctrlKey: true });
    expect(solo1).toHaveAttribute('aria-pressed', 'true');
    expect(solo2).toHaveAttribute('aria-pressed', 'true');
    // Alt+click = Solo in Front toggle
    fireEvent.click(solo1, { altKey: true });
    expect(solo1).toHaveAttribute('data-solo-in-front', 'true');
  });

  it('reorders tracks via drag-and-drop on Arranger track headers', async () => {
    await seedDesk([
      claveBlock(),
      sceneBlock('scene-1', 'root'),
      collectionBlock('root', ['t1', 't2']),
      trackBlock('t1', false, 'Alpha'),
      trackBlock('t2', false, 'Beta'),
      objectBlock(
        'o1',
        { start: 0, duration: 4, primaryDataRef: { id: 'clave' }, trackRef: { id: 't1' } },
        'Clip A'
      ),
      objectBlock(
        'o2',
        { start: 0, duration: 4, primaryDataRef: { id: 'clave' }, trackRef: { id: 't2' } },
        'Clip B'
      ),
    ]);
    writeSceneSession({ activeSceneId: 'scene-1', selectedId: null });
    render(
      <CompositionSettingsProvider>
        <DeskProvider>
          <ScenePlaybackHost />
          <ArrangerPanel />
        </DeskProvider>
      </CompositionSettingsProvider>
    );

    const alphaHeader = await screen.findByRole('rowheader', { name: /Alpha/i });
    const betaHeader = screen.getByRole('rowheader', { name: /Beta/i });
    expect(screen.getAllByRole('rowheader').map((el) => el.textContent)).toEqual([
      expect.stringContaining('Alpha'),
      expect.stringContaining('Beta'),
      // The Master row is pinned to the bottom edge (W-135, W-136) and never moves in a reorder.
      expect.stringContaining('Master'),
    ]);

    fireEvent.dragStart(betaHeader);
    fireEvent.dragOver(alphaHeader, { clientY: 0 });
    fireEvent.drop(alphaHeader, { clientY: 0 });

    await waitFor(() => {
      const headers = screen.getAllByRole('rowheader');
      expect(headers[0].textContent).toContain('Beta');
      expect(headers[1].textContent).toContain('Alpha');
      expect(headers.at(-1)?.textContent).toContain('Master');
    });
  });
});
