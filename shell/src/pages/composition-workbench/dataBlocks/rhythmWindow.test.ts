import { describe, expect, it } from 'vitest';
import type { PacketBlock } from '../dataBlock';
import '../dataBlockTypes';
import type { DataItem } from '../model';
import { musicalDuration, rational } from '../musicalTime';
import { attacksToRhythmPacket, rhythmPacketToRoll } from '../rhythmPacketEdits';
import { defaultDurationOfBlock } from '../scene/objectCreationOps';
import { auditionBlock } from './audition';
import { defaultAuditionContext } from './auditionPlans';
import { loopLengthPacket } from './loopLength';
import { defaultAuditionSettings, getDataBlockType, type BlankRequest } from './registry';
import { RHYTHM_WINDOW_KEY, withRhythmWindow, type RhythmWindowFields } from './rhythmWindow';

const request: BlankRequest = {
  id: 'r1',
  createdAt: '2026-12-03T00:00:00Z',
  name: 'rhythm',
  length: rational(4),
};

/** 4 quarters, one hit per quarter at 0, 1, 2, 3 (the pulse is one quarter). */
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

const windowed = (fields: Partial<RhythmWindowFields>): PacketBlock => {
  const base = hits();
  const zero = rational(0);
  const packet = withRhythmWindow(base.payload.packet, {
    start: zero,
    loopOn: false,
    loopStart: zero,
    loopEnd: rational(4),
    ...fields,
  });
  return { ...base, payload: { kind: 'packet', packet } };
};

function played(block: PacketBlock) {
  const built = auditionBlock(block, defaultAuditionSettings, undefined, defaultAuditionContext);
  if (!built.ok) {
    throw new Error('no plan');
  }
  return {
    ats: built.plan.events.map(
      (event) => event.at.quarterNotes.numerator / event.at.quarterNotes.denominator
    ),
    cycle: built.cycleLength.quarterNotes,
  };
}

describe('rhythm window (the Notes rule)', () => {
  it('no stored window plays whole, as before', () => {
    expect(played(hits())).toEqual({ ats: [0, 1, 2, 3], cycle: rational(4) });
  });

  it('Playback start 1: hits 1,2,3 shifted to 0,1,2, a 3 quarter cycle', () => {
    const block = windowed({ start: rational(1) });
    expect(played(block)).toEqual({ ats: [0, 1, 2], cycle: rational(3) });
    expect(defaultDurationOfBlock(block)).toEqual(rational(3));
  });

  it('Loop on, start 1, length 2: hits 1,2 shifted, a 2 quarter cycle', () => {
    const block = windowed({ loopOn: true, loopStart: rational(1), loopEnd: rational(3) });
    expect(played(block)).toEqual({ ats: [0, 1], cycle: rational(2) });
    expect(defaultDurationOfBlock(block)).toEqual(rational(2));
  });

  it('Length 2 (frame): hits 0,1, a 2 quarter cycle, and the items stay stored', () => {
    const block = windowed({});
    const packet = {
      ...block.payload.packet,
      frame: { ...block.payload.packet.frame!, extent: 2, musicalExtent: musicalDuration(2) },
    };
    const shorter: PacketBlock = { ...block, payload: { kind: 'packet', packet } };
    expect(played(shorter)).toEqual({ ats: [0, 1], cycle: rational(2) });
    expect(shorter.payload.packet.items).toHaveLength(4);
  });

  it('cuts a hit crossing the loop end and widening the window brings hits back', () => {
    const block = windowed({ loopOn: true, loopStart: rational(0), loopEnd: rational(5, 2) });
    const built = auditionBlock(block, defaultAuditionSettings, undefined, defaultAuditionContext);
    if (!built.ok) {
      throw new Error('no plan');
    }
    const last = built.plan.events[built.plan.events.length - 1]!;
    expect(last.at.quarterNotes).toEqual(rational(2));
    expect(
      last.duration.quarterNotes.numerator / last.duration.quarterNotes.denominator
    ).toBeLessThanOrEqual(0.5);
    const wide = windowed({ loopOn: true, loopEnd: rational(4) });
    expect(played(wide).ats).toEqual([0, 1, 2, 3]);
  });

  it('the stored window survives a roll edit', () => {
    const block = windowed({ start: rational(1) });
    const view = rhythmPacketToRoll(block.payload.packet, musicalDuration(1));
    const out = attacksToRhythmPacket(block.payload.packet, view.entries, 1);
    expect(out.metadata?.[RHYTHM_WINDOW_KEY]).toEqual(
      block.payload.packet.metadata?.[RHYTHM_WINDOW_KEY]
    );
  });
});

describe('loopLengthPacket for Rhythm writes the same window fields as Notes', () => {
  const apply = (block: PacketBlock, quarters: number) => {
    const edit = loopLengthPacket(block, rational(quarters));
    if (!edit.ok) {
      throw new Error(edit.error);
    }
    return { ...block, payload: { kind: 'packet', packet: edit.packet } } as PacketBlock;
  };

  it('a longer loop turns the loop on and grows the length to match', () => {
    const next = apply(hits(), 8);
    expect(next.payload.packet.metadata?.[RHYTHM_WINDOW_KEY]).toMatchObject({
      loopOn: true,
      loopStart: rational(0),
      loopEnd: rational(8),
    });
    expect(next.payload.packet.frame?.musicalExtent).toEqual(musicalDuration(8));
    expect(played(next).cycle).toEqual(rational(8));
  });

  it('a shorter loop keeps the length and the items, and plays only the loop', () => {
    const next = apply(hits(), 2);
    expect(next.payload.packet.frame?.musicalExtent).toEqual(musicalDuration(4));
    expect(next.payload.packet.items).toHaveLength(4);
    expect(played(next)).toEqual({ ats: [0, 1], cycle: rational(2) });
  });
});
