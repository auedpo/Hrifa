import { act } from 'react';
import { fireEvent, render, screen } from '@test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { transportStore } from '../audio/transportStore';
import { CompositionSettingsProvider } from '../compositionSettings';
import { DeskProvider } from '../desk';
import { seedDesk } from '../deskTestUtils';
import { resetHistory } from '../history';
import { PIXELS_PER_QUARTER } from '../scene/arrangerGeometry';
import { writeSceneSession } from '../scene/sceneSession';
import { collectionBlock, objectBlock, sceneBlock, trackBlock } from '../scene/sceneTestHelpers';
import { ArrangerPanel } from './ArrangerPanel';
import { mockEngineState } from './sceneEngineMock';

vi.mock('../audio/AudioEngineProvider', async () => {
  const { mockEngine } = await import('./sceneEngineMock');
  return { useAudioEngine: () => mockEngine };
});

const px = (quarters: number) => quarters * PIXELS_PER_QUARTER;

async function renderArranger() {
  await seedDesk([
    sceneBlock('scene-1', 'root'),
    collectionBlock('root', ['tm', 'te']),
    trackBlock('tm', false, 'Main'),
    trackBlock('te', false, 'Empty lane'),
    objectBlock('a', { start: 4, duration: 4, trackRef: { id: 'tm' } }, 'A'),
    objectBlock('b', { start: 12, duration: 4, trackRef: { id: 'tm' } }, 'B'),
  ]);
  writeSceneSession({ activeSceneId: 'scene-1', selectedId: null });
  render(
    <CompositionSettingsProvider>
      <DeskProvider>
        <ArrangerPanel />
      </DeskProvider>
    </CompositionSettingsProvider>
  );
  await screen.findByRole('button', { name: 'Block A' });
  const scroller = screen.getByRole('grid', { name: 'Scene timeline' });
  scroller.getBoundingClientRect = () =>
    ({ left: 0, top: 0, right: 1200, bottom: 400, width: 1200, height: 400 }) as DOMRect;
  Object.defineProperty(scroller, 'clientWidth', { value: 1200, configurable: true });
}

beforeEach(() => {
  localStorage.clear();
  resetHistory();
  mockEngineState.reset();
  transportStore.reset();
});

const marker = () => screen.getByTestId('arranger-play-start');

describe('M2a: markers never draw over the name column', () => {
  it('a play start scrolled behind the headers is hidden, one at the lane edge has its cap cut', async () => {
    await renderArranger();
    const scroller = screen.getByRole('grid', { name: 'Scene timeline' });
    act(() => transportStore.requestPlayStart(8));
    expect(marker().style.visibility).toBe('visible');
    expect(marker().style.transform).toBe(`translate3d(${px(8)}px, 0, 0)`);
    expect(marker().style.clipPath).toBe('none');

    scroller.scrollLeft = px(8);
    fireEvent.scroll(scroller);
    expect(marker().style.visibility).toBe('visible');
    expect(marker().style.clipPath).toBe('inset(0 -10px 0 0px)');

    scroller.scrollLeft = px(8) + 40;
    fireEvent.scroll(scroller);
    expect(marker().style.visibility).toBe('hidden');
  });
});

describe('M2a: Follow playback switch', () => {
  it('is on by default, local to the panel, and toggles', async () => {
    await renderArranger();
    const follow = screen.getByRole('button', { name: 'Follow playback' });
    expect(follow).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(follow);
    expect(follow).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(follow);
    expect(follow).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('M2a: Follow mode picker', () => {
  it('shows the mode, Page by default, and switches to Continuous', async () => {
    await renderArranger();
    const picker = screen.getByRole('button', { name: 'Follow mode' });
    expect(picker).toHaveTextContent('Page');
    fireEvent.click(picker);
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Continuous' }));
    expect(screen.getByRole('button', { name: 'Follow mode' })).toHaveTextContent('Continuous');
  });
});
