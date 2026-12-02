import { act } from 'react';
import { fireEvent, render, screen, waitFor, within } from '@test-utils';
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
const GUTTER = 14 * 16;
const block = (name: string) => screen.getByRole('button', { name: `Block ${name}` });
const laneRow = (id: string) => document.querySelector(`[data-lane="${id}"]`) as HTMLElement;
const cellOf = (id: string) => laneRow(id).querySelector('[role="gridcell"]') as HTMLElement;
const masterCell = () =>
  document.querySelector('[data-master-row] [role="gridcell"]') as HTMLElement;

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

const laneClick = (cell: HTMLElement, quarters: number, init: MouseEventInit = {}) => {
  const clientX = GUTTER + px(quarters);
  fireEvent.pointerDown(cell, { button: 0, clientX, clientY: 10, pointerId: 1 });
  fireEvent.click(cell, { button: 0, clientX, clientY: 10, ...init });
};
const startOf = () => transportStore.getSnapshot().playStartQuarters;
const headOf = () => transportStore.getSnapshot().playheadQuarters;

beforeEach(() => {
  localStorage.clear();
  resetHistory();
  mockEngineState.reset();
  transportStore.reset();
});

describe('M11 row 7: a plain click on empty lane space moves the play start', () => {
  it('while stopped it moves play start and playhead, snapped like the ruler; Shift does not snap', async () => {
    await renderArranger();
    laneClick(cellOf('te'), 2.4);
    expect(startOf()).toBeCloseTo(2, 5);
    expect(headOf()).toBe(startOf());
    laneClick(cellOf('te'), 2.4, { shiftKey: true });
    expect(startOf()).toBeCloseTo(2.4, 5);
  });

  it('the Master row lane moves it too', async () => {
    await renderArranger();
    laneClick(masterCell(), 3);
    expect(startOf()).toBeCloseTo(3, 5);
  });

  it('a click on a track header or on a clip does not move it from the lane handler', async () => {
    await renderArranger();
    transportStore.requestSeek(7);
    fireEvent.click(within(laneRow('te')).getByText('Empty lane'));
    expect(startOf()).toBe(7);
  });

  it('a press that moved is not a click', async () => {
    await renderArranger();
    transportStore.requestSeek(7);
    const cell = cellOf('te');
    fireEvent.pointerDown(cell, { button: 0, clientX: 300, clientY: 10, pointerId: 1 });
    fireEvent.click(cell, { button: 0, clientX: 340, clientY: 10 });
    expect(startOf()).toBe(7);
  });

  it('a double-click on empty lane still creates a clip', async () => {
    await renderArranger();
    expect(within(laneRow('te')).queryAllByRole('button', { name: /^Block / })).toHaveLength(0);
    fireEvent.doubleClick(cellOf('te'), { clientX: GUTTER + px(2) });
    await waitFor(() =>
      expect(within(laneRow('te')).getAllByRole('button', { name: /^Block / })).toHaveLength(1)
    );
  });
});

describe('M11 row 9: while playing, only the marker moves', () => {
  it('a lane click leaves the playhead; the next stop returns to the new play start', async () => {
    await renderArranger();
    act(() => {
      transportStore.setPlaying(true);
      transportStore.setPlayheadQuartersSilent(5);
    });
    laneClick(cellOf('te'), 2);
    expect(startOf()).toBeCloseTo(2, 5);
    expect(headOf()).toBe(5);
    expect(transportStore.getSnapshot().playing).toBe(true);
    act(() => transportStore.requestStop());
    expect(headOf()).toBeCloseTo(2, 5);
  });
});

describe('M11 row 8: the play start follows the selected clip', () => {
  const press = (target: HTMLElement, x: number) =>
    fireEvent.pointerDown(target, { button: 0, clientX: x, clientY: 20, pointerId: 1 });
  const release = (target: HTMLElement, x: number) => {
    fireEvent.pointerMove(target, { clientX: x, clientY: 20, pointerId: 1 });
    fireEvent.pointerUp(target, { button: 0, clientX: x, clientY: 20, pointerId: 1 });
  };

  it('selecting a clip moves it to the clip start', async () => {
    await renderArranger();
    press(block('B'), 100);
    fireEvent.pointerUp(block('B'), { button: 0, clientX: 100, clientY: 20, pointerId: 1 });
    await waitFor(() => expect(startOf()).toBe(12));
  });

  it('a move committed on release moves it to the new start', async () => {
    await renderArranger();
    press(block('A'), 100);
    await waitFor(() => expect(startOf()).toBe(4));
    release(block('A'), 100 + 30);
    await waitFor(() => expect(startOf()).toBe(5));
  });

  it('a left-edge resize that changes the start moves it; a right-edge resize does not', async () => {
    await renderArranger();
    const left = block('B').querySelector('[data-edge="left"]') as HTMLElement;
    press(left, 500);
    await waitFor(() => expect(startOf()).toBe(12));
    release(left, 500 - px(10));
    await waitFor(() => expect(startOf()).toBe(2));

    const right = block('A').querySelector('[data-edge="right"]') as HTMLElement;
    press(right, 500);
    await waitFor(() => expect(startOf()).toBe(4));
    act(() => transportStore.requestSeek(9));
    release(right, 500 + px(2));
    await waitFor(() => expect(block('A').style.width).toBe(`${px(6)}px`));
    expect(startOf()).toBe(9);
  });

  it('"Play start follows selection" off: clips only select; a lane click still moves it (W-146)', async () => {
    await renderArranger();
    act(() => writeSceneSession({ playStartFollowsSelection: false }));
    press(block('B'), 100);
    fireEvent.pointerUp(block('B'), { button: 0, clientX: 100, clientY: 20, pointerId: 1 });
    await waitFor(() => expect(block('B')).toHaveAttribute('aria-pressed', 'true'));
    expect(startOf()).toBe(0);
    // Moving the selected clip does not move it either.
    const leftBefore = block('B').style.left;
    press(block('B'), 100);
    release(block('B'), 100 + 30);
    await waitFor(() => expect(block('B').style.left).not.toBe(leftBefore));
    expect(startOf()).toBe(0);
    // DAW law: a click on the timeline always moves the play start.
    laneClick(cellOf('te'), 3);
    expect(startOf()).toBe(3);
  });

  it('a ruler click wins until the selection or the clip start changes', async () => {
    await renderArranger();
    press(block('A'), 100);
    fireEvent.pointerUp(block('A'), { button: 0, clientX: 100, clientY: 20, pointerId: 1 });
    await waitFor(() => expect(startOf()).toBe(4));
    const ruler = screen.getByTestId('arranger-ruler');
    const clickX = GUTTER + px(2);
    fireEvent.pointerDown(ruler, { button: 0, clientX: clickX, clientY: 12, pointerId: 1 });
    fireEvent.pointerUp(ruler, { button: 0, clientX: clickX, clientY: 12, pointerId: 1 });
    expect(startOf()).toBe(2);
    // An unrelated re-render (a loop toggle) leaves it where the ruler put it.
    act(() => transportStore.toggleLoop());
    expect(startOf()).toBe(2);
  });
});
