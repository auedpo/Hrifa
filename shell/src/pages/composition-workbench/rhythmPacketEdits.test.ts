import { describe, expect, it } from 'vitest';
import { packet } from './model';
import { musicalDuration, rationalToNumber } from './musicalTime';
import {
  attacksToRhythmPacket,
  rhythmBlockToNotesBlock,
  rhythmPacketToRoll,
} from './rhythmPacketEdits';
import { defaultEditorModeForPacket } from './rhythmRollModel';

describe('rhythmPacketEdits (M4 Option A)', () => {
  it('projects list | duration with generator provenance onto named voice rows and commits edits cleanly', () => {
    const gen2 = packet(
      'list',
      'duration',
      [
        {
          id: 'g1:0',
          value: 2,
          provenance: [
            {
              sourceNodeInstance: 'interference',
              sourceItemIds: ['gen1'],
              transformation: 'interference-generator-row',
              parameters: { generatorIndex: 1 },
            },
          ],
        },
        {
          id: 'g1:1',
          value: 3,
          provenance: [
            {
              sourceNodeInstance: 'interference',
              sourceItemIds: ['gen1'],
              transformation: 'interference-generator-row',
              parameters: { generatorIndex: 1 },
            },
          ],
        },
      ],
      [],
      {},
      { role: 'interOnset', frame: { topology: 'cyclic', unit: 'pulse', extent: 5, origin: 0 } }
    );

    const view = rhythmPacketToRoll(gen2, musicalDuration(1, 2));
    expect(view.entries).toHaveLength(2);
    expect(view.entries[0].rowId).toBe('gen:1');
    expect(view.entries[0].startQuarters).toBe(0);
    expect(view.entries[1].startQuarters).toBe(1);
    expect(view.rows.rowCount).toBe(4);

    // Move hit 1 to 1.5 quarters (pulse 3) and add a new hit at 2.0 quarters (pulse 4)
    const updated = attacksToRhythmPacket(
      gen2,
      [
        view.entries[0],
        { ...view.entries[1], startQuarters: 1.5 },
        { id: 'hit:2', startQuarters: 2, provenance: view.entries[0].provenance },
      ],
      view.pulseQuarters
    );
    expect(updated.items.map((item) => item.value)).toEqual([3, 1, 1]);
  });

  it('converts a rhythm block into a Notes block preserving generator provenance and Rhythm default', () => {
    const genBlock = {
      schemaVersion: 2 as const,
      id: 'rb1',
      typeId: 'rhythm',
      name: 'Interference · Generator 2',
      createdAt: '2026-11-27T00:00:00Z',
      payload: {
        kind: 'packet' as const,
        packet: packet(
          'list',
          'duration',
          [
            {
              id: 'i0',
              value: 2,
              provenance: [
                {
                  sourceNodeInstance: 'interference',
                  sourceItemIds: ['gen1'],
                  transformation: 'interference-generator-row',
                  parameters: { generatorIndex: 1 },
                },
              ],
            },
            {
              id: 'i1',
              value: 2,
              provenance: [
                {
                  sourceNodeInstance: 'interference',
                  sourceItemIds: ['gen1'],
                  transformation: 'interference-generator-row',
                  parameters: { generatorIndex: 1 },
                },
              ],
            },
          ],
          [],
          {},
          { role: 'interOnset', frame: { topology: 'cyclic', unit: 'pulse', extent: 4, origin: 0 } }
        ),
      },
    };
    const notesBlock = rhythmBlockToNotesBlock(genBlock, musicalDuration(1), '4/4', {
      id: 'notes-copy',
      name: 'Interference · Generator 2 (Notes)',
      createdAt: '2026-11-27T00:00:00Z',
    });
    expect(notesBlock.typeId).toBe('notes');
    expect(notesBlock.payload.packet.items).toHaveLength(2);
    expect(
      rationalToNumber(
        (
          notesBlock.payload.packet.items[1].value as {
            onset: { quarterNotes: { numerator: number; denominator: number } };
          }
        ).onset.quarterNotes
      )
    ).toBe(2);
    expect(defaultEditorModeForPacket(notesBlock.payload.packet)).toBe('rhythm');
  });
});
