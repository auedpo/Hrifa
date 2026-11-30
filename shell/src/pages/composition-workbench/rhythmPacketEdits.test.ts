import { describe, expect, it } from 'vitest';
import { packet } from './model';
import { musicalDuration, rationalToNumber } from './musicalTime';
import {
  attacksToRhythmPacket,
  rhythmBlockToNotesBlock,
  rhythmPacketToRoll,
} from './rhythmPacketEdits';
import { defaultEditorModeForPacket, withRhythmVoiceProvenance } from './rhythmRollModel';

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

  it('keeps row order and default pitches stable when adding a hit to lane 3 (no row jumping)', () => {
    const empty = packet('list', 'duration', [], [], {}, { role: 'interOnset' });
    const before = rhythmPacketToRoll(empty, musicalDuration(1));
    expect(before.voices.map((v) => v.id)).toEqual(['voice:1', 'voice:2', 'voice:3', 'voice:4']);
    const lane3Before = before.voiceByRowId.get('voice:3')!;

    const withHitOnLane3 = attacksToRhythmPacket(
      empty,
      [
        {
          id: 'h1',
          startQuarters: 0,
          durationQuarters: 2,
          explicitDuration: true,
          provenance: withRhythmVoiceProvenance([], lane3Before),
        },
      ],
      before.pulseQuarters
    );
    const after = rhythmPacketToRoll(withHitOnLane3, musicalDuration(1));
    expect(after.voices.map((v) => v.id)).toEqual(['voice:1', 'voice:2', 'voice:3', 'voice:4']);
    expect(after.voiceByRowId.get('voice:3')?.defaultMidicents).toBe(lane3Before.defaultMidicents);
    expect(after.entries[0].durationQuarters).toBe(2);
  });

  it('preserves explicit resized duration by emitting a rest before the next attack', () => {
    const base = packet('list', 'duration', [], [], {}, { role: 'interOnset' });
    const updated = attacksToRhythmPacket(
      base,
      [
        { id: 'a1', startQuarters: 0, durationQuarters: 1, explicitDuration: true, provenance: [] },
        { id: 'a2', startQuarters: 3, durationQuarters: 2, explicitDuration: true, provenance: [] },
      ],
      1
    );
    expect(updated.items.map((i) => i.value)).toEqual([1, -2, 2]);
    const view = rhythmPacketToRoll(updated, musicalDuration(1));
    expect(view.entries.map((e) => [e.startQuarters, e.durationQuarters])).toEqual([
      [0, 1],
      [3, 2],
    ]);
  });
  it('round trip packet -> roll -> packet keeps a shortened hit and its rest', () => {
    const p = packet(
      'list',
      'duration',
      [
        { id: 'a', value: 1, provenance: [] },
        { id: 'r1', value: -2, provenance: [] },
        { id: 'b', value: 1, provenance: [] },
      ],
      [],
      {},
      { role: 'interOnset' }
    );
    const view = rhythmPacketToRoll(p, musicalDuration(1));
    const out = attacksToRhythmPacket(p, view.entries, 1);
    expect(out.items.map((i) => i.value)).toEqual([1, -2, 1]);
  });

  it('editing hit B after shortening hit A keeps A rest', () => {
    const base = packet('list', 'duration', [], [], {}, { role: 'interOnset' });
    const first = attacksToRhythmPacket(
      base,
      [
        { id: 'a', startQuarters: 0, durationQuarters: 1, explicitDuration: true, provenance: [] },
        { id: 'b', startQuarters: 3, durationQuarters: 2, explicitDuration: true, provenance: [] },
      ],
      1
    );
    // Same path commitEntries uses: rebuild from the roll view, change only B.
    const entries = rhythmPacketToRoll(first, musicalDuration(1)).entries.map((e) =>
      e.id === 'b' ? { ...e, startQuarters: 4, explicitDuration: true } : e
    );
    const second = attacksToRhythmPacket(first, entries, 1);
    expect(second.items.map((i) => i.value)).toEqual([1, -3, 2]);
  });

  it('round trip keeps an untouched long last hit', () => {
    const p = packet(
      'list',
      'duration',
      [
        { id: 'a', value: 1, provenance: [] },
        { id: 'b', value: 3, provenance: [] },
      ],
      [],
      {},
      { role: 'interOnset' }
    );
    const view = rhythmPacketToRoll(p, musicalDuration(1));
    const out = attacksToRhythmPacket(p, view.entries, 1);
    expect(out.items.map((i) => i.value)).toEqual([1, 3]);
  });

  it('round trip keeps a trailing rest in a cyclic frame (cycle length unchanged)', () => {
    const p = packet(
      'list',
      'duration',
      [
        { id: 'a', value: 1, provenance: [] },
        { id: 'r1', value: -1, provenance: [] },
        { id: 'b', value: 1, provenance: [] },
        { id: 'r2', value: -1, provenance: [] },
      ],
      [],
      {},
      { role: 'interOnset', frame: { topology: 'cyclic', unit: 'pulse', extent: 4, origin: 0 } }
    );
    const out = attacksToRhythmPacket(p, rhythmPacketToRoll(p, musicalDuration(1)).entries, 1);
    expect(out.items.map((i) => i.value)).toEqual([1, -1, 1, -1]);
    expect(out.frame?.extent).toBe(4);
  });

  it('round trip does not grow a cyclic frame when the last hit is tied across the wrap', () => {
    const p = packet(
      'list',
      'duration',
      [
        { id: 'a', value: 1, provenance: [] },
        { id: 'b', value: 1, provenance: [] },
        { id: 'c', value: 2, tie: true, provenance: [] },
      ],
      [],
      {},
      { role: 'interOnset', frame: { topology: 'cyclic', unit: 'pulse', extent: 4, origin: 0 } }
    );
    const out = attacksToRhythmPacket(p, rhythmPacketToRoll(p, musicalDuration(1)).entries, 1);
    const sum = out.items.reduce((acc, i) => acc + Math.abs(Number(i.value)), 0);
    expect(sum).toBe(4);
    expect(out.frame?.extent).toBe(4);
  });

  it('editing hit A after shortening the last hit keeps the last hit short', () => {
    const base = packet('list', 'duration', [], [], {}, { role: 'interOnset' });
    const first = attacksToRhythmPacket(
      base,
      [
        { id: 'a', startQuarters: 0, durationQuarters: 2, explicitDuration: true, provenance: [] },
        { id: 'b', startQuarters: 2, durationQuarters: 1, explicitDuration: true, provenance: [] },
      ],
      1
    );
    const entries = rhythmPacketToRoll(first, musicalDuration(1)).entries.map((e) =>
      e.id === 'a' ? { ...e, durationQuarters: 1, explicitDuration: true } : e
    );
    const second = attacksToRhythmPacket(first, entries, 1);
    expect(second.items.map((i) => i.value)).toEqual([1, -1, 1]);
  });
});
