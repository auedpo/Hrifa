import { describe, expect, it } from 'vitest';
import { pitchFromMidicents } from '../../../lib/pitch-output/pitch';
import { commitDataBlockEdit, type PacketBlock } from '../dataBlock';
import '../dataBlockTypes';
import type { DataItem } from '../model';
import { musicalDuration, musicalPosition, rational } from '../musicalTime';
import { readNotesProperties } from '../notesProperties';
import { applyNotesSourceWindow } from '../scene/notesWindow';
import { defaultDurationOfBlock } from '../scene/objectCreationOps';
import { auditionBlock } from './audition';
import { defaultAuditionContext } from './auditionPlans';
import { loopLengthPacket, setLoopLength, type LoopLengthDesk } from './loopLength';
import {
  defaultAuditionSettings,
  getDataBlockType,
  type BlankRequest,
  type StoredDataBlock,
} from './registry';

const request = (length: number): BlankRequest => ({
  id: 'b1',
  createdAt: '2026-12-03T00:00:00Z',
  name: 'block',
  length: rational(length),
});

const note = (id: string, start: number, length: number): DataItem => ({
  id,
  value: {
    onset: musicalPosition(start),
    interOnset: musicalDuration(length),
    duration: musicalDuration(length),
    pitches: [pitchFromMidicents(6000)],
    velocity: 1,
  },
  provenance: [],
});

const notesBlock = (quarters: number, items: DataItem[] = []): PacketBlock => {
  const blank = getDataBlockType('notes')!.createBlank(request(quarters)) as PacketBlock;
  return { ...blank, payload: { kind: 'packet', packet: { ...blank.payload.packet, items } } };
};

const applied = (block: PacketBlock, quarters: number): PacketBlock => {
  const edit = loopLengthPacket(block, rational(quarters));
  if (!edit.ok) {
    throw new Error(edit.error);
  }
  return { ...block, payload: { kind: 'packet', packet: edit.packet } };
};

describe('setLoopLength on Notes', () => {
  it('a 1 bar block with a 3 bar loop grows to 3 bars and the Arranger cycle is 3 bars', () => {
    const next = applied(notesBlock(4, [note('a', 0, 1)]), 12);
    const props = readNotesProperties(next.payload.packet);
    expect(props.length).toEqual(rational(12));
    expect(props.loopEnd).toEqual(rational(12));
    expect(defaultDurationOfBlock(next)).toEqual(rational(12));
  });

  it('a shorter loop trims what plays, nothing is deleted', () => {
    const block = notesBlock(16, [note('a', 0, 1), note('late', 10, 2)]);
    const next = applied(block, 8);
    const stored = next.payload.packet;
    expect(stored.items.map((item) => item.id)).toEqual(['a', 'late']);
    expect(readNotesProperties(stored).length).toEqual(rational(16));
    expect(defaultDurationOfBlock(next)).toEqual(rational(8));
    const windowed = applyNotesSourceWindow(next).block as PacketBlock;
    expect(windowed.payload.packet.items.map((item) => item.id)).toEqual(['a']);
  });

  it('a note crossing the loop end is cut there, and growing the loop again brings notes back', () => {
    const block = notesBlock(16, [note('cross', 7, 3)]);
    const trimmed = applyNotesSourceWindow(applied(block, 8)).block as PacketBlock;
    expect(trimmed.payload.packet.items[0]?.value).toMatchObject({
      duration: { quarterNotes: rational(1) },
    });
    const again = applyNotesSourceWindow(applied(applied(block, 8), 16)).block as PacketBlock;
    expect(again.payload.packet.items).toHaveLength(1);
  });

  it('refuses a zero loop and a block that has no loop', () => {
    expect(loopLengthPacket(notesBlock(4), rational(0)).ok).toBe(false);
    const list = { ...notesBlock(4), typeId: 'list' };
    expect(loopLengthPacket(list, rational(4)).ok).toBe(false);
  });
});

describe('setLoopLength on Rhythm', () => {
  const rhythm = (): PacketBlock => {
    const blank = getDataBlockType('rhythm')!.createBlank(request(4)) as PacketBlock;
    const items: DataItem[] = Array.from({ length: 16 }, () => 1).map((value, index) => ({
      id: `r${index}`,
      value,
      provenance: [],
    }));
    return {
      ...blank,
      payload: { kind: 'packet', packet: { ...blank.payload.packet, items } },
    };
  };

  it('writes its own length and the Arranger cycle follows it', () => {
    const next = applied(rhythm(), 8);
    expect(next.payload.packet.frame?.musicalExtent).toEqual(musicalDuration(8));
    expect(defaultDurationOfBlock(next)).toEqual(rational(8));
    expect(next.payload.packet.items).toHaveLength(16);
  });

  it('a shorter length leaves the items stored and plays only the part inside', () => {
    const next = applied(rhythm(), 2);
    expect(next.payload.packet.items).toHaveLength(16);
    const built = auditionBlock(next, defaultAuditionSettings, undefined, defaultAuditionContext);
    if (!built.ok) {
      throw new Error('no plan');
    }
    expect(built.cycleLength.quarterNotes).toEqual(rational(2));
    expect(built.plan.events.length).toBe(8);
  });
});

describe('setLoopLength op', () => {
  it('commits one edit per call under the loop-length coalesce key', () => {
    let block: StoredDataBlock = notesBlock(4);
    const calls: { key: string | undefined }[] = [];
    const desk: LoopLengthDesk = {
      latestDataBlockById: (id) => (id === 'b1' ? block : undefined),
      commitDataBlockEditById: (_id, next, operation, options) => {
        calls.push({ key: options?.coalesceKey });
        const result = commitDataBlockEdit(block as PacketBlock, next, operation);
        if (!result.ok) {
          return result;
        }
        block = result.dataBlock;
        return { ok: true };
      },
    };
    expect(setLoopLength(desk, 'b1', rational(12))).toBeNull();
    expect(calls).toEqual([{ key: 'b1:loopLength' }]);
    expect(readNotesProperties((block as PacketBlock).payload.packet).length).toEqual(rational(12));
    // The same loop length again is no edit.
    expect(setLoopLength(desk, 'b1', rational(12))).toBeNull();
    expect(calls).toHaveLength(1);
    expect(setLoopLength(desk, 'nope', rational(1))).not.toBeNull();
  });
});
