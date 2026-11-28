import { describe, expect, it } from 'vitest';
import type { OperatorContext, OperatorParams } from './dataBlockOperators';
import {
  listOperators,
  pitchClassOperators,
  pitchSetOperators,
  rhythmOperators,
  valuesOperators,
} from './dataBlockTransformPacks';
import { packet, type DataItem, type DataPacket } from './model';
import { rational } from './musicalTime';
import type { PitchClassItemValue, PitchItemValue } from './pitch';

let idCounter = 0;
const makeContext = (ids: string[] = []): OperatorContext => ({
  selection: { ids, range: null },
  newId: () => `new-${(idCounter += 1)}`,
});

const item = <T>(id: string, value: T): DataItem<T> => ({
  id,
  value,
  provenance: [],
});

const run = (
  ops: readonly (typeof rhythmOperators)[number][],
  id: string,
  src: DataPacket,
  params: OperatorParams = {},
  selected: string[] = []
) => {
  const op = ops.find((candidate) => candidate.id === id);
  if (!op) {
    throw new Error(`Missing operator ${id}`);
  }
  return op.run(src, makeContext(selected), params);
};

describe('rhythmOperators', () => {
  const base = (): DataPacket => ({
    ...packet('list', 'duration', [item('d1', 1), item('d2', -1), item('d3', 2)]),
    frame: { topology: 'cyclic', unit: 'pulse', extent: 4, origin: 0 },
  });

  it('scales positive/negative durations and whole frame extent', () => {
    const out = run(rhythmOperators, 'scale', base(), { factor: 2 });
    expect(out.ok).toBe(true);
    if (!out.ok) {
      return;
    }
    expect(out.packet.items.map((i) => i.value)).toEqual([2, -2, 4]);
    expect(out.packet.frame?.extent).toBe(8);
  });

  it('reverses and rotates values (including rhythmPattern bits and selected subsets)', () => {
    const rev = run(rhythmOperators, 'reverse-order', base());
    expect(rev.ok && rev.packet.items.map((i) => i.value)).toEqual([2, -1, 1]);

    const rot = run(rhythmOperators, 'rotate-values', base(), { amount: 1 });
    expect(rot.ok && rot.packet.items.map((i) => i.value)).toEqual([2, 1, -1]);

    const pat: DataPacket = packet('list', 'rhythmPattern', [item('p', { bits: [1, 0, 0, 1] })]);
    const patRot = run(rhythmOperators, 'rotate-values', pat, { amount: 1 });
    expect(patRot.ok && (patRot.packet.items[0].value as { bits: number[] }).bits).toEqual([
      1, 1, 0, 0,
    ]);
  });

  it('equalizes non-rest durations and duplicates items with fresh selection ids', () => {
    const eq = run(rhythmOperators, 'equal-duration', base(), { duration: '0.5' });
    expect(eq.ok && eq.packet.items.map((i) => i.value)).toEqual([0.5, -1, 0.5]);

    const dup = run(rhythmOperators, 'duplicate', base(), {}, ['d1']);
    expect(dup.ok).toBe(true);
    if (!dup.ok) {
      return;
    }
    expect(dup.packet.items).toHaveLength(4);
    expect(dup.selection?.ids).toHaveLength(1);
    expect(dup.packet.items[1].value).toBe(1);
  });
});

describe('pitchSetOperators & pitchClassOperators', () => {
  it('transposes and inverts pitch-set items and refuses out-of-range shifts', () => {
    const src = packet('list', 'pitch', [
      item<PitchItemValue>('p1', 6000),
      item<PitchItemValue>('p2', [6400, 6700]),
    ]);
    const tr = run(pitchSetOperators, 'transpose', src, { semitones: 2 });
    expect(tr.ok && tr.packet.items.map((i) => i.value)).toEqual([6200, [6600, 6900]]);

    const inv = run(pitchSetOperators, 'invert', src);
    expect(inv.ok && inv.packet.items.map((i) => i.value)).toEqual([6700, [6300, 6000]]);

    const bad = run(pitchSetOperators, 'transpose', src, { semitones: 100 });
    expect(bad.ok).toBe(false);
  });

  it('transposes and inverts pitch-classes modulo packet EDO (e.g. 19-EDO)', () => {
    const src = packet(
      'list',
      'pitchClass',
      [item<PitchClassItemValue>('c1', 0), item<PitchClassItemValue>('c2', [4, 18])],
      [],
      undefined,
      {
        encoding: 'chromatic-19',
      }
    );
    const tr = run(pitchClassOperators, 'transpose', src, { semitones: 2 });
    expect(tr.ok && tr.packet.items.map((i) => i.value)).toEqual([2, [6, 1]]);

    const inv = run(pitchClassOperators, 'invert', src, { axis: 0 });
    expect(inv.ok && inv.packet.items.map((i) => i.value)).toEqual([0, [15, 1]]);
  });
});

describe('valuesOperators & listOperators', () => {
  it('scales and offsets integer and rational values cleanly', () => {
    const ints = packet('list', 'integer', [item('v1', 2), item('v2', 5)]);
    const off = run(valuesOperators, 'offset', ints, { amount: -1 });
    expect(off.ok && off.packet.items.map((i) => i.value)).toEqual([1, 4]);

    const rats = packet('list', 'rational', [
      item('r1', rational(1, 2)),
      item('r2', rational(3, 4)),
    ]);
    const scaled = run(valuesOperators, 'scale', rats, { factor: '3/2' });
    expect(scaled.ok && scaled.packet.items.map((i) => i.value)).toEqual([
      rational(3, 4),
      rational(9, 8),
    ]);

    // Array items (e.g. Swirling Mists chord rows) scale/offset elementwise and drop stale labels.
    const mist = packet('list', 'integer', [
      { id: 'm1', value: [60, 64, 67], label: '[60 64 67]', provenance: [] },
    ]);
    const shifted = run(valuesOperators, 'offset', mist, { amount: 2 });
    expect(shifted.ok && shifted.packet.items[0].value).toEqual([62, 66, 69]);
    expect(shifted.ok && shifted.packet.items[0].label).toBeUndefined();
  });

  it('reverses, rotates, and duplicates generic lists', () => {
    const list = packet('list', 'symbol', [item('s1', 'a'), item('s2', 'b'), item('s3', 'c')]);
    const rev = run(listOperators, 'reverse-order', list);
    expect(rev.ok && rev.packet.items.map((i) => i.value)).toEqual(['c', 'b', 'a']);
    const rot = run(listOperators, 'rotate-values', list, { amount: -1 });
    expect(rot.ok && rot.packet.items.map((i) => i.value)).toEqual(['b', 'c', 'a']);
    const singleRefused = run(listOperators, 'reverse-order', list, {}, ['s1']);
    expect(singleRefused.ok).toBe(false);

    // Within-rows mode reverses/rotates the nested array inside each row instead of swapping rows.
    const nested = packet('bank', 'integer', [
      { id: 'b1', value: [2, 1, 4], label: '2 1 4', provenance: [] },
      { id: 'b2', value: [5, 6], provenance: [] },
    ]);
    const withinRev = run(listOperators, 'reverse-order', nested, { scope: 'within' }, ['b1']);
    expect(withinRev.ok && withinRev.packet.items[0].value).toEqual([4, 1, 2]);
    expect(withinRev.ok && withinRev.packet.items[0].label).toBeUndefined();
    expect(withinRev.ok && withinRev.packet.items[1].value).toEqual([5, 6]);

    const withinRot = run(listOperators, 'rotate-values', nested, { scope: 'within', amount: 1 }, [
      'b1',
    ]);
    expect(withinRot.ok && withinRot.packet.items[0].value).toEqual([4, 2, 1]);
  });
});
