import { describe, expect, it } from 'vitest';
import { DynamicVoiceSlotAllocator } from './voiceSlots';

const ids = (n: number) => Array.from({ length: n }, (_, i) => String.fromCharCode(97 + i));

function fill(alloc: DynamicVoiceSlotAllocator, voices: string[], note7: number) {
  return voices.map((id) => alloc.allocate(id, note7));
}

describe('DynamicVoiceSlotAllocator scenarios', () => {
  it('1: two voices on the same note7 get channels 0 and 1, no steal (both modes)', () => {
    for (const exclusiveChannels of [false, true]) {
      const alloc = new DynamicVoiceSlotAllocator({ exclusiveChannels });
      expect(alloc.allocate('a', 60)).toEqual({ channel: 0, note7: 60 });
      expect(alloc.allocate('b', 60)).toEqual({ channel: 1, note7: 60 });
    }
  });

  it('2: non-exclusive, different note7 still prefers the emptier channel', () => {
    const alloc = new DynamicVoiceSlotAllocator();
    alloc.allocate('a', 60);
    expect(alloc.allocate('b', 62)).toEqual({ channel: 1, note7: 62 });
  });

  it('3: non-exclusive, 16th voice on 60 steals the oldest', () => {
    const alloc = new DynamicVoiceSlotAllocator();
    fill(alloc, ids(15), 60);
    expect(alloc.allocate('p', 60)).toEqual({ channel: 0, note7: 60, stolenVoiceId: 'a' });
    expect(alloc.slotOf('a')).toBeUndefined();
  });

  it('4: non-exclusive, steals the oldest voice on the same note7, not an older one on 62', () => {
    const alloc = new DynamicVoiceSlotAllocator();
    // Setup: q goes first, so it is the oldest voice overall and sits on ch0.
    // The 15 voices on 60 then fill every channel (ch0 last, since it already holds q).
    expect(alloc.allocate('q', 62)).toEqual({ channel: 0, note7: 62 });
    const voices = ids(15);
    const slots = fill(alloc, voices, 60);
    expect(new Set(slots.map((s) => s.channel)).size).toBe(15);
    expect(alloc.slotOf('o')?.channel).toBe(0);
    const r = alloc.allocate('r', 60);
    expect(r.stolenVoiceId).toBe('a');
    expect(r.channel).toBe(slots[0].channel);
    expect(alloc.slotOf('q')).toEqual({ channel: 0, note7: 62 });
  });

  it('5: exclusive, steals the oldest voice overall and reuses its channel', () => {
    const alloc = new DynamicVoiceSlotAllocator({ exclusiveChannels: true });
    const slots = ids(15).map((id, i) => alloc.allocate(id, 50 + i));
    const p = alloc.allocate('p', 72);
    expect(p).toEqual({ channel: slots[0].channel, note7: 72, stolenVoiceId: 'a' });
  });

  it('6: allocating the same id twice returns its slot, no steal', () => {
    for (const exclusiveChannels of [false, true]) {
      const alloc = new DynamicVoiceSlotAllocator({ exclusiveChannels });
      const first = alloc.allocate('a', 60);
      expect(alloc.allocate('a', 60)).toEqual(first);
      expect(alloc.slotOf('a')).toEqual(first);
    }
  });

  it('7: a released slot can be reused; releasing an unknown id is a no-op', () => {
    for (const exclusiveChannels of [false, true]) {
      const alloc = new DynamicVoiceSlotAllocator({ channels: 1, exclusiveChannels });
      alloc.allocate('a', 60);
      alloc.release('a');
      expect(alloc.allocate('z', 60)).toEqual({ channel: 0, note7: 60 });
      alloc.release('nobody');
      expect(alloc.slotOf('z')).toEqual({ channel: 0, note7: 60 });
    }
  });

  it('8: releasing a stolen id leaves the new voice in the slot', () => {
    for (const exclusiveChannels of [false, true]) {
      const alloc = new DynamicVoiceSlotAllocator({ channels: 2, exclusiveChannels });
      alloc.allocate('a', 60);
      alloc.allocate('b', 60);
      const c = alloc.allocate('c', 60);
      expect(c.stolenVoiceId).toBe('a');
      alloc.release('a');
      expect(alloc.slotOf('c')).toEqual({ channel: c.channel, note7: 60 });
    }
  });

  it('9: note7 outside 0..127 or not an integer throws RangeError', () => {
    const alloc = new DynamicVoiceSlotAllocator();
    for (const bad of [128, -1, 60.5]) {
      expect(() => alloc.allocate('a', bad)).toThrow(RangeError);
    }
    expect(() => new DynamicVoiceSlotAllocator({ channels: 0 })).toThrow(RangeError);
  });
});
