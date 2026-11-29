import { fireEvent, render, screen, waitFor } from '@test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CompositionSettingsProvider } from '../compositionSettings';
import { DeskProvider } from '../desk';
import { seedDesk } from '../deskTestUtils';
import { resetHistory } from '../history';
import { computeArrangerVerticalWindow } from '../scene/arrangerVirtualization';
import { writeSceneSession } from '../scene/sceneSession';
import { collectionBlock, sceneBlock, trackBlock } from '../scene/sceneTestHelpers';
import { ArrangerPanel } from './ArrangerPanel';
import { mockEngineState } from './sceneEngineMock';

vi.mock('../audio/AudioEngineProvider', async () => {
  const { mockEngine } = await import('./sceneEngineMock');
  return { useAudioEngine: () => mockEngine };
});

describe('M3a: ArrangerPanel vertical track virtualization', () => {
  beforeEach(() => {
    localStorage.clear();
    resetHistory();
    mockEngineState.reset();
  });

  it('computes bounded slices with matching top/bottom spacer heights', () => {
    const heights = Array.from({ length: 40 }, () => 40); // 1600px total
    const top = computeArrangerVerticalWindow(heights, 0, 360, 120);
    expect(top.totalHeightPx).toBe(1600);
    expect(top.start).toBe(0);
    expect(top.end).toBe(12);
    expect(top.topSpacerPx).toBe(0);
    expect(top.bottomSpacerPx).toBe(28 * 40);

    const mid = computeArrangerVerticalWindow(heights, 800, 360, 120);
    expect(mid.start).toBeGreaterThan(10);
    expect(mid.end).toBeLessThan(35);
    expect(mid.topSpacerPx + (mid.end - mid.start) * 40 + mid.bottomSpacerPx).toBe(1600);
  });

  it('culls offscreen track rows on a 40-track Arranger and mounts scrolled rows on scroll', async () => {
    const trackIds = Array.from({ length: 40 }, (_, i) => `t-${i + 1}`);
    await seedDesk([
      sceneBlock('s1', 'root'),
      collectionBlock('root', trackIds),
      ...trackIds.map((id, i) => trackBlock(id, false, `Track ${i + 1}`)),
    ]);
    writeSceneSession({ activeSceneId: 's1', selectedId: 't-1' });

    const origClientHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientHeight');
    const origScrollTop = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollTop');
    let currentScrollTop = 0;

    Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
      configurable: true,
      get: () => 360,
    });
    Object.defineProperty(HTMLElement.prototype, 'scrollTop', {
      configurable: true,
      get: () => currentScrollTop,
      set: (v: number) => {
        currentScrollTop = v;
      },
    });

    try {
      render(
        <CompositionSettingsProvider>
          <DeskProvider>
            <ArrangerPanel />
          </DeskProvider>
        </CompositionSettingsProvider>
      );

      const grid = await screen.findByRole('grid', { name: 'Scene timeline' }, { timeout: 4000 });
      await waitFor(() => expect(grid.querySelectorAll('[data-lane]').length).toBeGreaterThan(0), {
        timeout: 5000,
      });
      const initialLanes = grid.querySelectorAll('[data-lane]');
      expect(initialLanes.length).toBeGreaterThan(4);
      expect(initialLanes.length).toBeLessThan(26);
      expect(grid.querySelector('[data-lane="t-1"]')).not.toBeNull();
      expect(grid.querySelector('[data-lane="t-40"]')).toBeNull();
      expect(grid.querySelector('[data-role="arranger-spacer-bottom"]')).not.toBeNull();

      // Scroll down near the bottom: early rows unmount, later rows mount cleanly
      currentScrollTop = 2000;
      fireEvent.scroll(grid);

      const scrolledLanes = grid.querySelectorAll('[data-lane]');
      expect(scrolledLanes.length).toBeLessThan(26);
      expect(grid.querySelector('[data-lane="t-1"]')).toBeNull();
      expect(grid.querySelector('[data-lane="t-40"]')).not.toBeNull();
      expect(grid.querySelector('[data-role="arranger-spacer-top"]')).not.toBeNull();
    } finally {
      if (origClientHeight) {
        Object.defineProperty(HTMLElement.prototype, 'clientHeight', origClientHeight);
      } else {
        delete (HTMLElement.prototype as unknown as Record<string, unknown>).clientHeight;
      }
      if (origScrollTop) {
        Object.defineProperty(HTMLElement.prototype, 'scrollTop', origScrollTop);
      } else {
        delete (HTMLElement.prototype as unknown as Record<string, unknown>).scrollTop;
      }
    }
  });
});
