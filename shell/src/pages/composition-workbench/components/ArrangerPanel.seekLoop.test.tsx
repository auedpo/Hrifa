import { fireEvent, render, screen, waitFor } from '@test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { transportStore } from '../audio/transportStore';
import { CompositionSettingsProvider } from '../compositionSettings';
import { DeskProvider } from '../desk';
import { seedDesk } from '../deskTestUtils';
import { resetHistory } from '../history';
import { PIXELS_PER_QUARTER } from '../scene/arrangerGeometry';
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

    // 9rem * 16px = 144px name gutter; click at 144 + 2 * PIXELS_PER_QUARTER -> quarter 2
    const clickX = 9 * 16 + 2 * PIXELS_PER_QUARTER;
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
    fireEvent.pointerUp(loopBand, {
      button: 0,
      clientX: 6 * PIXELS_PER_QUARTER - 2,
      clientY: 2,
      pointerId: 2,
    });
    expect(transportStore.getSnapshot().loop.endQuarters).toBe(6);

    // Spacebar starts playback from the timeline grid
    fireEvent.keyDown(scroller, { key: ' ', code: 'Space' });
    await waitFor(() => expect(mockEngineState.played).toHaveLength(1));
  });
});
