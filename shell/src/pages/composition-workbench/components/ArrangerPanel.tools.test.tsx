import { fireEvent, render, screen } from '@test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { transportStore } from '../audio/transportStore';
import { CompositionSettingsProvider } from '../compositionSettings';
import { DeskProvider } from '../desk';
import { seedDesk } from '../deskTestUtils';
import { resetHistory } from '../history';
import { PIXELS_PER_QUARTER } from '../scene/arrangerGeometry';
import { readSceneSession, writeSceneSession } from '../scene/sceneSession';
import { collectionBlock, objectBlock, sceneBlock, trackBlock } from '../scene/sceneTestHelpers';
import { ArrangerPanel } from './ArrangerPanel';
import { OpenDataBlockContext } from './OpenDataBlockContext';
import { mockEngineState } from './sceneEngineMock';

vi.mock('../audio/AudioEngineProvider', async () => {
  const { mockEngine } = await import('./sceneEngineMock');
  return { useAudioEngine: () => mockEngine };
});

const px = (quarters: number) => quarters * PIXELS_PER_QUARTER;
const GUTTER = 14 * 16;
const block = (name: string) => screen.getByRole('button', { name: `Block ${name}` });
const cellOf = (id: string) =>
  document.querySelector(`[data-lane="${id}"] [role="gridcell"]`) as HTMLElement;
const startOf = () => transportStore.getSnapshot().playStartQuarters;
const tool = (name: string) => screen.getByRole('radio', { name });
const scroller = () => screen.getByRole('grid', { name: 'Scene timeline' });

const opened = vi.fn();

async function renderArranger() {
  await seedDesk([
    sceneBlock('scene-1', 'root'),
    collectionBlock('root', ['tm', 'te']),
    trackBlock('tm', false, 'Main'),
    trackBlock('te', false, 'Empty lane'),
    objectBlock(
      'a',
      { start: 4, duration: 4, trackRef: { id: 'tm' }, primaryDataRef: { id: 'da' } },
      'A'
    ),
    objectBlock(
      'b',
      { start: 12, duration: 4, trackRef: { id: 'tm' }, primaryDataRef: { id: 'db' } },
      'B'
    ),
  ]);
  writeSceneSession({ activeSceneId: 'scene-1', selectedId: null });
  render(
    <CompositionSettingsProvider>
      <DeskProvider>
        <OpenDataBlockContext.Provider value={opened}>
          <button type="button">Elsewhere</button>
          <ArrangerPanel />
        </OpenDataBlockContext.Provider>
      </DeskProvider>
    </CompositionSettingsProvider>
  );
  await screen.findByRole('button', { name: 'Block A' });
  scroller().getBoundingClientRect = () =>
    ({ left: 0, top: 0, right: 1200, bottom: 400, width: 1200, height: 400 }) as DOMRect;
  Object.defineProperty(scroller(), 'clientWidth', { value: 1200, configurable: true });
}

const press = (el: HTMLElement, quarters: number) =>
  fireEvent.pointerDown(el, {
    button: 0,
    clientX: GUTTER + px(quarters),
    clientY: 10,
    pointerId: 1,
  });
const click = (el: HTMLElement, quarters: number) =>
  fireEvent.click(el, { button: 0, clientX: GUTTER + px(quarters), clientY: 10 });

beforeEach(() => {
  localStorage.clear();
  resetHistory();
  mockEngineState.reset();
  transportStore.reset();
  opened.mockClear();
});

describe('M1 Arranger tool strip', () => {
  it('shows Pointer (on) and Time, and nothing else', async () => {
    await renderArranger();
    expect(screen.getAllByRole('radio')).toHaveLength(2);
    expect(tool('Pointer')).toHaveAttribute('aria-checked', 'true');
    expect(tool('Time')).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(tool('Time'));
    expect(tool('Time')).toHaveAttribute('aria-checked', 'true');
  });

  it('key 2 switches the tool only when the Arranger has the focus', async () => {
    await renderArranger();
    fireEvent.keyDown(screen.getByRole('button', { name: 'Elsewhere' }), { key: '2' });
    expect(tool('Pointer')).toHaveAttribute('aria-checked', 'true');
    fireEvent.keyDown(scroller(), { key: '2' });
    expect(tool('Time')).toHaveAttribute('aria-checked', 'true');
    fireEvent.keyDown(scroller(), { key: '1' });
    expect(tool('Pointer')).toHaveAttribute('aria-checked', 'true');
  });

  it('a Time-tool drag on the lanes draws the range band', async () => {
    await renderArranger();
    fireEvent.keyDown(scroller(), { key: '2' });
    expect(screen.queryByTestId('arranger-time-range')).toBeNull();
    press(cellOf('te'), 2);
    fireEvent.pointerMove(cellOf('te'), { clientX: GUTTER + px(6), clientY: 10, pointerId: 1 });
    const band = screen.getByTestId('arranger-time-range');
    expect(band).toHaveStyle({ width: `${px(4)}px` });
  });

  it('a right-to-left Time drag draws the band and puts the marker at its left edge', async () => {
    await renderArranger();
    fireEvent.keyDown(scroller(), { key: '2' });
    transportStore.requestSeek(9);
    press(cellOf('te'), 6);
    fireEvent.pointerMove(cellOf('te'), { clientX: GUTTER + px(3), clientY: 10, pointerId: 1 });
    expect(startOf()).toBe(9);
    fireEvent.pointerUp(cellOf('te'), { clientX: GUTTER + px(3), clientY: 10, pointerId: 1 });
    expect(screen.getByTestId('arranger-time-range')).toHaveStyle({ width: `${px(3)}px` });
    expect(startOf()).toBeCloseTo(3, 5);
  });

  it('a Time-tool click on empty lane space clears the selection', async () => {
    await renderArranger();
    press(block('A'), 5);
    expect(readSceneSession().selectedId).toBe('a');
    fireEvent.keyDown(scroller(), { key: '2' });
    press(cellOf('te'), 2);
    click(cellOf('te'), 2);
    expect(readSceneSession().selectedId).toBeNull();
  });
});

describe('M1 Pointer tool: single click on a clip', () => {
  it('selects it, opens it, and a click on clip B switches to B', async () => {
    await renderArranger();
    press(block('A'), 5);
    click(block('A'), 5);
    expect(readSceneSession().selectedId).toBe('a');
    expect(opened).toHaveBeenLastCalledWith('da');
    press(block('B'), 13);
    click(block('B'), 13);
    expect(readSceneSession().selectedId).toBe('b');
    expect(opened).toHaveBeenLastCalledWith('db');
    expect(opened).toHaveBeenCalledTimes(2);
  });

  it('moves the marker to the clip start, not to the click', async () => {
    await renderArranger();
    press(block('A'), 6);
    click(block('A'), 6);
    expect(startOf()).toBeCloseTo(4, 5);
  });
});

describe('M1 Time tool: click and drag on a clip', () => {
  it('a click selects it, opens it and puts the marker at the click, not the start', async () => {
    await renderArranger();
    fireEvent.keyDown(scroller(), { key: '2' });
    press(block('A'), 6);
    click(block('A'), 6);
    expect(readSceneSession().selectedId).toBe('a');
    expect(opened).toHaveBeenLastCalledWith('da');
    expect(startOf()).toBeCloseTo(6, 5);
    press(block('B'), 14);
    click(block('B'), 14);
    expect(opened).toHaveBeenLastCalledWith('db');
    expect(startOf()).toBeCloseTo(14, 5);
  });

  it('a drag starting on a clip draws the band and does not select or open it', async () => {
    await renderArranger();
    fireEvent.keyDown(scroller(), { key: '2' });
    press(block('A'), 5);
    fireEvent.pointerMove(block('A'), { clientX: GUTTER + px(7), clientY: 10, pointerId: 1 });
    fireEvent.click(block('A'), { button: 0, clientX: GUTTER + px(7), clientY: 10 });
    expect(screen.getByTestId('arranger-time-range')).toBeInTheDocument();
    expect(readSceneSession().selectedId).toBeNull();
    expect(opened).not.toHaveBeenCalled();
  });

  it('a Time click on the already selected clip leaves no stale skip for later selections', async () => {
    await renderArranger();
    fireEvent.keyDown(scroller(), { key: '2' });
    press(block('A'), 6);
    click(block('A'), 6);
    press(block('A'), 6);
    click(block('A'), 6);
    fireEvent.keyDown(scroller(), { key: '1' });
    press(block('B'), 13);
    click(block('B'), 13);
    expect(startOf()).toBeCloseTo(12, 5);
    press(block('A'), 6);
    click(block('A'), 6);
    expect(startOf()).toBeCloseTo(4, 5);
  });

  it('the lane area carries the Time marker and the note editor cursor, flipping with the tool', async () => {
    await renderArranger();
    const lanes = () => document.querySelector('[data-tool]') as HTMLElement;
    expect(lanes()).toHaveAttribute('data-tool', 'pointer');
    expect(lanes().style.getPropertyValue('--cursor-time')).toContain('data:image/svg+xml');
    fireEvent.keyDown(scroller(), { key: '2' });
    expect(lanes()).toHaveAttribute('data-tool', 'time');
    fireEvent.click(tool('Pointer'));
    expect(lanes()).toHaveAttribute('data-tool', 'pointer');
    fireEvent.click(tool('Time'));
    expect(lanes()).toHaveAttribute('data-tool', 'time');
  });
});
