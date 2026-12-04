import { act, fireEvent, render, screen, userEvent, waitFor, within } from '@test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RhythmPropertiesPanel } from './components/RhythmPropertiesPanel';
import { CompositionSettingsProvider } from './compositionSettings';
import type { PacketBlock } from './dataBlock';
import { getDataBlockType, type BlankRequest } from './dataBlocks/registry';
import { RHYTHM_WINDOW_KEY } from './dataBlocks/rhythmWindow';
import { DeskProvider, useDesk } from './desk';
import { canUndo, resetHistory, undo } from './history';
import type { DataItem } from './model';
import { musicalDuration, rational } from './musicalTime';

vi.mock('./audio/AudioEngineProvider', () => ({
  useAudioEngine: () => ({
    playing: false,
    play: async () => undefined,
    subscribe: () => () => undefined,
    setTransport: () => undefined,
    stopAll: () => undefined,
  }),
}));

let desk: ReturnType<typeof useDesk>;

function Harness() {
  desk = useDesk();
  const dataBlock = desk.dataBlocks[0];
  return dataBlock ? <RhythmPropertiesPanel key={dataBlock.id} dataBlock={dataBlock} /> : null;
}

const request: BlankRequest = {
  id: 'r1',
  createdAt: '2026-12-03T00:00:00Z',
  name: 'rhythm',
  length: rational(4),
};

/** 4 quarters, one hit per quarter. */
function hits(): PacketBlock {
  const blank = getDataBlockType('rhythm')!.createBlank(request) as PacketBlock;
  const items: DataItem[] = [1, 1, 1, 1].map((value, index) => ({
    id: `h${index}`,
    value,
    provenance: [],
  }));
  return {
    ...blank,
    payload: {
      kind: 'packet',
      packet: {
        ...blank.payload.packet,
        items,
        frame: {
          topology: 'linear',
          unit: 'quarterNote',
          extent: 4,
          musicalExtent: musicalDuration(4),
        },
      },
    },
  };
}

async function open() {
  render(
    <CompositionSettingsProvider>
      <DeskProvider>
        <Harness />
      </DeskProvider>
    </CompositionSettingsProvider>
  );
  await waitFor(() => expect(desk.loading).toBe(false));
  act(() => desk.addDataBlock(hits()));
  await screen.findByRole('group', { name: 'Rhythm properties' });
}

const inLoop = (element: HTMLElement) => element.closest('[aria-label="Loop"]') !== null;
const field = (name: RegExp | string) =>
  screen.getAllByRole('spinbutton', { name }).find((element) => !inLoop(element))!;
const loopField = (name: 'Loop start' | 'Loop length') =>
  within(screen.getByRole('group', { name: 'Loop' })).getByRole('spinbutton', { name });
const looping = () => screen.getByRole('button', { name: 'Looping' });
const shown = (box: HTMLElement) => box.getAttribute('aria-valuetext');
const stored = () => {
  const payload = desk.dataBlocks[0].payload;
  const packet = payload.kind === 'packet' ? payload.packet : null;
  return {
    window: packet?.metadata?.[RHYTHM_WINDOW_KEY] as Record<string, unknown> | undefined,
    quarters: packet?.frame?.musicalExtent?.quarterNotes,
  };
};

async function typeInto(box: HTMLElement, text: string) {
  fireEvent.pointerDown(box, { button: 0, clientX: 10, pointerId: 1, ctrlKey: true });
  fireEvent.pointerUp(box, { button: 0, clientX: 10, pointerId: 1, ctrlKey: true });
  const input = screen.getByRole('textbox', { name: box.getAttribute('aria-label')! });
  await userEvent.clear(input);
  await userEvent.type(input, `${text}{Enter}`);
}

beforeEach(() => {
  localStorage.clear();
  resetHistory();
});

describe('the rhythm properties panel', () => {
  it('shows the same rows as the notes panel, minus the time signature', async () => {
    await open();
    expect(shown(field(/^Length/))).toBe('1.0.0.00');
    expect(shown(field(/^Playback start/))).toBe('1.1.1.00');
    expect(shown(loopField('Loop start'))).toBe('1.1.1.00');
    expect(shown(loopField('Loop length'))).toBe('1.0.0.00');
    expect(looping()).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('textbox', { name: /^Time signature/ })).toBeNull();
  });

  it('Playback start writes the window, in one undo step', async () => {
    await open();
    await typeInto(field(/^Playback start/), '1.2');
    await waitFor(() => expect(stored().window?.start).toEqual(rational(1)));
    expect(canUndo()).toBe(true);
    act(() => undo());
    await waitFor(() => expect(stored().window?.start).not.toEqual(rational(1)));
  });

  it('Looping toggles loopOn', async () => {
    await open();
    await userEvent.click(looping());
    await waitFor(() => expect(stored().window?.loopOn).toBe(false));
    expect(looping()).toHaveAttribute('aria-pressed', 'false');
  });

  it('Loop length writes the loop end, and a longer loop grows the length', async () => {
    await open();
    await typeInto(loopField('Loop length'), '0.2');
    await waitFor(() => expect(stored().window?.loopEnd).toEqual(rational(2)));
    expect(stored().quarters).toEqual(rational(4));
    await typeInto(loopField('Loop length'), '2');
    await waitFor(() => expect(stored().window?.loopEnd).toEqual(rational(8)));
    expect(stored().quarters).toEqual(rational(8));
    act(() => undo());
    await waitFor(() => expect(stored().quarters).toEqual(rational(4)));
  });

  it('Length writes the frame length and keeps the hits', async () => {
    await open();
    await typeInto(field(/^Length/), '0.2');
    await waitFor(() => expect(stored().quarters).toEqual(rational(2)));
    const payload = desk.dataBlocks[0].payload;
    expect(payload.kind === 'packet' && payload.packet.items).toHaveLength(4);
  });
});
