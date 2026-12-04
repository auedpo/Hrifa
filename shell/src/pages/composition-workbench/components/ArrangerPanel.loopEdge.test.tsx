import { act, fireEvent, render, screen, waitFor } from '@test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CompositionSettingsProvider } from '../compositionSettings';
import { DeskProvider, useDesk } from '../desk';
import { seedDesk, storedAllBlocks } from '../deskTestUtils';
import { resetHistory, undo } from '../history';
import { rationalToNumber } from '../musicalTime';
import { PIXELS_PER_QUARTER } from '../scene/arrangerGeometry';
import { writeSceneSession } from '../scene/sceneSession';
import {
  claveBlock,
  collectionBlock,
  objectBlock,
  sceneBlock,
  trackBlock,
} from '../scene/sceneTestHelpers';
import { objectDataOf } from '../scene/sceneTypes';
import { ArrangerPanel } from './ArrangerPanel';

vi.mock('../audio/AudioEngineProvider', async () => {
  const { mockEngine } = await import('./sceneEngineMock');
  return { useAudioEngine: () => mockEngine };
});

let desk: ReturnType<typeof useDesk>;
function Probe() {
  desk = useDesk();
  return null;
}

const block = (name: string) => screen.getByRole('button', { name: `Block ${name}` });
const edge = (name: string) => block(name).querySelector('[data-edge="right"]') as HTMLElement;
const zone = (name: string, which: 'extend' | 'loop') =>
  edge(name).querySelector(`[data-zone="${which}"]`) as HTMLElement;

async function renderArranger() {
  await seedDesk([
    claveBlock(),
    sceneBlock('scene-1', 'root'),
    collectionBlock('root', ['t1']),
    trackBlock('t1'),
    objectBlock(
      'clip',
      { start: 0, duration: 4, primaryDataRef: { id: 'clave' }, trackRef: { id: 't1' } },
      'Clip'
    ),
    objectBlock('bare', { start: 8, duration: 4, trackRef: { id: 't1' } }, 'Bare'),
  ]);
  writeSceneSession({ activeSceneId: 'scene-1', selectedId: null });
  render(
    <CompositionSettingsProvider>
      <DeskProvider>
        <Probe />
        <ArrangerPanel />
      </DeskProvider>
    </CompositionSettingsProvider>
  );
  await screen.findByRole('button', { name: 'Block Clip' }, { timeout: 5000 });
}

async function durationAndLength() {
  const all = await storedAllBlocks(desk);
  const clip = objectDataOf(all.find((b) => b.id === 'clip'));
  const clave = all.find((b) => b.id === 'clave');
  const frame = clave?.payload.kind === 'packet' ? clave.payload.packet.frame : undefined;
  return {
    duration: rationalToNumber(clip!.timeSpan.duration),
    musical: frame?.musicalExtent ? rationalToNumber(frame.musicalExtent.quarterNotes) : null,
    extent: frame?.extent,
  };
}

function dragEdge(target: HTMLElement, quarters: number) {
  fireEvent.pointerDown(target, { button: 0, clientX: 500, pointerId: 1 });
  fireEvent.pointerMove(target, { clientX: 500 + quarters * PIXELS_PER_QUARTER, pointerId: 1 });
  fireEvent.pointerUp(target, {
    button: 0,
    clientX: 500 + quarters * PIXELS_PER_QUARTER,
    pointerId: 1,
  });
}

describe('clip right edge: top half resizes, bottom half sets the loop length (M5b)', () => {
  beforeEach(() => {
    resetHistory();
  });

  it('has two zones with different cursors only when the object has a loopable primary block', async () => {
    await renderArranger();
    expect(zone('Clip', 'extend')).not.toBeNull();
    expect(zone('Clip', 'loop')).not.toBeNull();
    expect(edge('Bare').querySelector('[data-zone]')).toBeNull();
  });

  it('top half: the clip gets longer, the data block is untouched', async () => {
    await renderArranger();
    const before = await durationAndLength();
    dragEdge(zone('Clip', 'extend'), 8);
    await waitFor(async () => expect((await durationAndLength()).duration).toBe(12));
    const after = await durationAndLength();
    expect(after.musical).toBe(before.musical);
    expect(after.extent).toBe(before.extent);
  });

  it('bottom half: clip and loop length both become the dragged length, one undo step restores both', async () => {
    await renderArranger();
    const before = await durationAndLength();
    dragEdge(zone('Clip', 'loop'), 8);
    await waitFor(async () => expect((await durationAndLength()).duration).toBe(12));
    expect((await durationAndLength()).musical).toBe(12);
    act(() => undo());
    await waitFor(async () => expect(await durationAndLength()).toEqual(before));
  });

  it('an object with no primary data resizes the same from its whole edge', async () => {
    await renderArranger();
    dragEdge(edge('Bare'), 4);
    await waitFor(() => expect(block('Bare').style.width).toBe(`${8 * PIXELS_PER_QUARTER}px`));
  });
});
