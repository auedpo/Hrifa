import { act, fireEvent, render, screen, userEvent, waitFor } from '@test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CompositionSettingsProvider } from '../compositionSettings';
import { dataBlockEditorFor } from '../dataBlockEditors';
import { DATA_BLOCK_SCHEMA_VERSION } from '../dataBlocks/registry';
import { DeskProvider, useDesk } from '../desk';
import { resetHistory } from '../history';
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
});
