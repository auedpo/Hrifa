import { act, fireEvent, render, screen, userEvent, waitFor } from '@test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CompositionSettingsProvider } from '../compositionSettings';
import { dataBlockEditorFor } from '../dataBlockEditors';
import { DATA_BLOCK_SCHEMA_VERSION } from '../dataBlocks/registry';
import { DeskProvider, useDesk } from '../desk';
import { resetHistory, undo } from '../history';
import { packet } from '../model';
import { readNoteEditor } from '../noteEditorChannel';
import { DataBlockOperatorsPanel } from './DataBlockOperatorsPanel';
import { RhythmRollEditor } from './RhythmRollEditor';

vi.mock('../audio/AudioEngineProvider', () => ({
  useAudioEngine: () => ({ play: async () => undefined, subscribe: () => () => undefined }),
}));

let desk: ReturnType<typeof useDesk>;

function Harness() {
  desk = useDesk();
  const block = desk.dataBlocks[0];
  return block ? (
    <>
      <RhythmRollEditor dataBlock={block} />
      <DataBlockOperatorsPanel dataBlock={block} />
    </>
  ) : null;
}

beforeEach(() => {
  localStorage.clear();
  resetHistory();
});

describe('RhythmRollEditor for list | duration rhythm blocks', () => {
  it('opens list | duration blocks with named generator rows, edits inter-onsets, and converts to Notes', async () => {
    render(
      <CompositionSettingsProvider>
        <DeskProvider>
          <Harness />
        </DeskProvider>
      </CompositionSettingsProvider>
    );
    await waitFor(() => expect(desk.loading).toBe(false));
    act(() => {
      desk.addDataBlock({
        schemaVersion: DATA_BLOCK_SCHEMA_VERSION,
        id: 'gen2-block',
        typeId: 'rhythm',
        name: 'Interference · Generator 2',
        createdAt: '2026-11-27T00:00:00Z',
        payload: {
          kind: 'packet',
          packet: packet(
            'list',
            'duration',
            [
              {
                id: 'g2:0',
                value: 2,
                provenance: [
                  {
                    sourceNodeInstance: 'interference',
                    sourceItemIds: ['g2'],
                    transformation: 'interference-generator-row',
                    parameters: { generatorIndex: 1 },
                  },
                ],
              },
              {
                id: 'g2:1',
                value: 3,
                provenance: [
                  {
                    sourceNodeInstance: 'interference',
                    sourceItemIds: ['g2'],
                    transformation: 'interference-generator-row',
                    parameters: { generatorIndex: 1 },
                  },
                ],
              },
            ],
            [],
            {},
            {
              role: 'interOnset',
              frame: { topology: 'cyclic', unit: 'pulse', extent: 5, origin: 0 },
            }
          ),
        },
      });
    });

    expect(dataBlockEditorFor(desk.dataBlocks[0])).toBe(RhythmRollEditor);
    const roll = await screen.findByRole('group', { name: /Rhythm block roll/ });
    expect(document.querySelector('[data-row-id="gen:1"]')).toBeTruthy();
    expect(roll.querySelectorAll('[data-info]')).toHaveLength(2);

    // Draw an extra pulse hit at 1.5 quarters with Pencil tool
    roll.focus();
    fireEvent.keyDown(roll, { key: '3' });
    fireEvent.pointerDown(roll, { clientX: 64 * 1.5, clientY: 11, pointerId: 1 });
    fireEvent.pointerUp(roll, { clientX: 64 * 1.5, clientY: 11, pointerId: 1 });
    // The earlier hit keeps its stored length; the gap before the new hit is a rest (AUDITFIXES-9).
    expect(desk.dataBlocks[0].payload.packet.items.map((i) => i.value)).toEqual([2, 3, -1, 2]);
    expect(desk.dataBlocks[0].payload.packet.items).toHaveLength(4);

    // Convert to Notes creates a Notes block on the desk
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Convert to Notes' }));
    expect(desk.dataBlocks).toHaveLength(2);
    expect(desk.dataBlocks[1].typeId).toBe('notes');
    expect(desk.dataBlocks[1].name).toBe('Interference · Generator 2 (Notes)');

    // Channel publishes RhythmRollEditor selection and Inspector operator acts on the selection
    expect(readNoteEditor('gen2-block')?.selection.ids).toHaveLength(1);
    expect(screen.getByText('Acts on 1 selected attack.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Scale by 2' }));
    expect(desk.dataBlocks[0].payload.packet.items).toHaveLength(4);
  });

  it('starts blank blocks with 1 lane, supports + Lane / - Lane, keeps cross-lane durations intact, and mounts VelocityLane', async () => {
    render(
      <CompositionSettingsProvider>
        <DeskProvider>
          <Harness />
        </DeskProvider>
      </CompositionSettingsProvider>
    );
    await waitFor(() => expect(desk.loading).toBe(false));
    act(() => {
      desk.addDataBlock({
        schemaVersion: DATA_BLOCK_SCHEMA_VERSION,
        id: 'blank-rhythm',
        typeId: 'rhythm',
        name: 'Blank Rhythm',
        createdAt: '2026-11-30T00:00:00Z',
        payload: {
          kind: 'packet',
          packet: packet('list', 'duration', [], [], {}, { role: 'interOnset' }),
        },
      });
    });

    const roll = await screen.findByRole('group', { name: /Rhythm block roll/ });
    expect(document.querySelectorAll('[data-row-id]')).toHaveLength(1);
    expect(document.querySelector('[data-row-id="voice:1"]')).toBeTruthy();

    const user = userEvent.setup();
    const removeButton = screen.getByRole('button', { name: '- Lane' });
    expect(removeButton).toBeDisabled();

    // + Lane adds voice:2, and - Lane becomes enabled to remove an empty lane
    await user.click(screen.getByRole('button', { name: '+ Lane' }));
    expect(document.querySelectorAll('[data-row-id]')).toHaveLength(2);
    expect(document.querySelector('[data-row-id="voice:2"]')).toBeTruthy();
    expect(removeButton).toBeEnabled();

    await user.click(removeButton);
    expect(document.querySelectorAll('[data-row-id]')).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: '+ Lane' }));

    // Draw a 2-quarter hit on lane 1 (0..2q) and an overlapping hit on lane 2 (1..2q): no cross-lane truncation
    roll.focus();
    fireEvent.keyDown(roll, { key: '3' });
    fireEvent.pointerDown(roll, { clientX: 112, clientY: 11, pointerId: 1 });
    fireEvent.pointerMove(roll, { clientX: 240, clientY: 11, pointerId: 1 });
    fireEvent.pointerUp(roll, { clientX: 240, clientY: 11, pointerId: 1 });
    fireEvent.pointerDown(roll, { clientX: 176, clientY: 36, pointerId: 2 });
    fireEvent.pointerUp(roll, { clientX: 176, clientY: 36, pointerId: 2 });

    expect(screen.getAllByTestId('velocity-stem')).toHaveLength(2);
    expect(screen.getAllByTestId('velocity-pin')).toHaveLength(2);
    expect(removeButton).toBeDisabled();

    // Tool menu includes Time, Paint, Knife and excludes pitch-only Chords & Ratio
    await user.click(screen.getByRole('button', { name: /^Tool:/ }));
    expect(screen.getByRole('menuitem', { name: /Time/ })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /Paint/ })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /Knife/ })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: /Chords/ })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: /Ratio/ })).toBeNull();

    // Paint tool (4) paints repeated hits along lane 1
    await user.click(screen.getByRole('menuitem', { name: /Paint/ }));
    const countBeforePaint = roll.querySelectorAll('[data-info]').length;
    fireEvent.pointerDown(roll, { clientX: 300, clientY: 11, pointerId: 3 });
    fireEvent.pointerMove(roll, { clientX: 428, clientY: 11, pointerId: 3 });
    fireEvent.pointerUp(roll, { clientX: 428, clientY: 11, pointerId: 3 });
    expect(roll.querySelectorAll('[data-info]').length).toBeGreaterThan(countBeforePaint);

    // Knife tool (5) splits the 2-quarter lane 1 hit at quarter 1 (clientX = 112 + 64)
    const firstNote = roll.querySelector('[data-info]') as HTMLElement;
    const countBeforeSplit = roll.querySelectorAll('[data-info]').length;
    roll.focus();
    fireEvent.keyDown(roll, { key: '5' });
    fireEvent.pointerDown(firstNote, { clientX: 176, clientY: 11, pointerId: 4 });
    fireEvent.pointerUp(firstNote, { clientX: 176, clientY: 11, pointerId: 4 });
    expect(roll.querySelectorAll('[data-info]').length).toBe(countBeforeSplit + 1);
  });
});

describe('RhythmRollEditor shows the block length and loop like the Notes editor', () => {
  async function openRhythm(metadata: Record<string, unknown>) {
    render(
      <CompositionSettingsProvider>
        <DeskProvider>
          <Harness />
        </DeskProvider>
      </CompositionSettingsProvider>
    );
    await waitFor(() => expect(desk.loading).toBe(false));
    act(() => {
      desk.addDataBlock({
        schemaVersion: DATA_BLOCK_SCHEMA_VERSION,
        id: 'len-block',
        typeId: 'rhythm',
        name: 'Four quarters',
        createdAt: '2026-12-03T00:00:00Z',
        payload: {
          kind: 'packet',
          packet: {
            ...packet(
              'list',
              'duration',
              [1, 1, 1, 1].map((value, index) => ({ id: `h:${index}`, value, provenance: [] })),
              [],
              {},
              {
                role: 'interOnset',
                frame: {
                  topology: 'linear',
                  unit: 'quarterNote',
                  extent: 4,
                  musicalExtent: { quarterNotes: { numerator: 4, denominator: 1 } },
                },
              }
            ),
            metadata,
          },
        },
      });
    });
  }

  it('draws the end of the length and the loop band (the shared roll props the Notes editor passes)', async () => {
    await openRhythm({
      rhythmWindow: {
        start: { numerator: 0, denominator: 1 },
        loopOn: true,
        loopStart: { numerator: 1, denominator: 1 },
        loopEnd: { numerator: 3, denominator: 1 },
      },
    });
    expect(await screen.findByTestId('roll-end-line')).toBeInTheDocument();
    const band = screen.getByTestId('roll-loop-band');
    expect(band.style.width).not.toBe('');
  });

  describe('dragging the loop brace', () => {
    const window = (loopStart: number, loopEnd: number) => ({
      rhythmWindow: {
        start: { numerator: 0, denominator: 1 },
        loopOn: true,
        loopStart: { numerator: loopStart, denominator: 1 },
        loopEnd: { numerator: loopEnd, denominator: 1 },
      },
    });
    const stored = () =>
      desk.dataBlocks[0].payload.packet.metadata?.rhythmWindow as {
        loopStart: { numerator: number };
        loopEnd: { numerator: number };
      };
    function drag(fromX: number, toX: number, left: number, width: number) {
      const band = screen.getByTestId('roll-loop-band');
      band.getBoundingClientRect = () =>
        ({ left, top: 0, right: left + width, bottom: 6, width, height: 6 }) as DOMRect;
      fireEvent.pointerDown(band, { button: 0, clientX: fromX, clientY: 3, pointerId: 9 });
      fireEvent.pointerMove(band, {
        button: 0,
        clientX: (fromX + toX) / 2,
        clientY: 3,
        pointerId: 9,
      });
      fireEvent.pointerMove(band, { button: 0, clientX: toX, clientY: 3, pointerId: 9 });
      fireEvent.pointerUp(band, { button: 0, clientX: toX, clientY: 3, pointerId: 9 });
    }
    /** The roll's pixels per quarter, read from the drawn band (1 to 3 quarters). */
    async function pxPerQuarter() {
      const band = await screen.findByTestId('roll-loop-band');
      return parseFloat(band.style.width) / 2;
    }

    it('the end edge writes the rhythm window and one undo restores it', async () => {
      await openRhythm(window(1, 3));
      const px = await pxPerQuarter();
      drag(3 * px - 2, 2 * px - 2, px, 2 * px);
      expect(stored().loopEnd.numerator).toBe(2);
      expect(stored().loopStart.numerator).toBe(1);
      act(() => undo());
      expect(stored().loopEnd.numerator).toBe(3);
    });

    it('the body moves the whole loop and a drag past the block clamps to its length', async () => {
      await openRhythm(window(0, 2));
      const px = await pxPerQuarter();
      drag(px, 2 * px, 0, 2 * px);
      expect(stored().loopStart.numerator).toBe(1);
      expect(stored().loopEnd.numerator).toBe(3);
      const band = screen.getByTestId('roll-loop-band');
      const left = parseFloat(band.style.left);
      drag(left + px, left + 50 * px, left, 2 * px);
      expect(stored().loopStart.numerator).toBe(2);
      expect(stored().loopEnd.numerator).toBe(4);
    });
  });

  it('draws no loop band while Looping is off, but still draws the end of the length', async () => {
    await openRhythm({
      rhythmWindow: {
        start: { numerator: 0, denominator: 1 },
        loopOn: false,
        loopStart: { numerator: 0, denominator: 1 },
        loopEnd: { numerator: 4, denominator: 1 },
      },
    });
    expect(await screen.findByTestId('roll-end-line')).toBeInTheDocument();
    expect(screen.queryByTestId('roll-loop-band')).toBeNull();
  });
});
