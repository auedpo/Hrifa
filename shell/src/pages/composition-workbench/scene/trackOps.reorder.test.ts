import { describe, expect, it } from 'vitest';
import { arrangerLanes } from './arrangerLanes';
import { addReturnBus, effectiveReturnBuses, removeReturnBus, updateReturnBus } from './sceneOps';
import { collectionBlock, objectBlock, sceneBlock, trackBlock } from './sceneTestHelpers';
import { sceneDataOf } from './sceneTypes';
import { reorderMemberInScene, reorderObjectInScene } from './trackOps';

const env = (() => {
  let n = 1;
  return { newId: () => `id-${n++}`, now: '2026-11-28T00:00:00Z' };
})();

describe('reorderMemberInScene and reorderObjectInScene', () => {
  it('reorders tracks before/after each other and moves tracks between collections without cycles', () => {
    const blocks = [
      sceneBlock('s', 'root'),
      collectionBlock('root', ['grp', 't1', 't2']),
      collectionBlock('grp', ['t3'], {}, 'Group'),
      trackBlock('t1', false, 'Track 1'),
      trackBlock('t2', false, 'Track 2'),
      trackBlock('t3', false, 'Track 3'),
    ];

    // Move t2 before t1 -> grp, t2, t1
    const r1 = reorderMemberInScene(blocks, 't2', 't1', 'before');
    expect(r1.ok).toBe(true);
    if (r1.ok) {
      expect(arrangerLanes(r1.blocks, 's').map((l) => l.id)).toEqual(['t3', 't2', 't1']);
    }

    // Move t1 into grp -> grp has t3, t1
    const r2 = reorderMemberInScene(blocks, 't1', 'grp', 'into');
    expect(r2.ok).toBe(true);
    if (r2.ok) {
      expect(arrangerLanes(r2.blocks, 's').map((l) => [l.id, l.collectionId])).toEqual([
        ['t3', 'grp'],
        ['t1', 'grp'],
        ['t2', 'root'],
      ]);
    }

    // Refuse moving grp into itself
    const cyc = reorderMemberInScene(blocks, 'grp', 't3', 'before');
    expect(cyc.ok).toBe(false);
  });

  it('reorders objects and moves cross-track objects onto target track', () => {
    const blocks = [
      sceneBlock('s', 'root'),
      collectionBlock('root', ['t1', 't2']),
      trackBlock('t1', false, 'T1'),
      trackBlock('t2', false, 'T2'),
      objectBlock('o1', { start: 0, duration: 4, trackRef: { id: 't1' } }, 'O1'),
      objectBlock('o2', { start: 4, duration: 4, trackRef: { id: 't2' } }, 'O2'),
    ];

    const res = reorderObjectInScene(blocks, 'o2', 'o1', 'before');
    expect(res.ok).toBe(true);
    if (res.ok) {
      const idx2 = res.blocks.findIndex((b) => b.id === 'o2');
      const idx1 = res.blocks.findIndex((b) => b.id === 'o1');
      expect(idx2).toBeLessThan(idx1);
    }
  });
});

describe('return bus ops', () => {
  it('adds, updates, and removes scene return buses cleanly', () => {
    const blocks = [sceneBlock('s', 'root'), collectionBlock('root', [])];
    expect(effectiveReturnBuses(sceneDataOf(blocks[0])).map((r) => r.id)).toEqual([
      'reverb',
      'delay',
    ]);

    const added = addReturnBus(blocks, env, 's', 'Shimmer');
    expect(added.ok).toBe(true);
    if (!added.ok) {
      return;
    }
    expect(effectiveReturnBuses(sceneDataOf(added.blocks[0])).map((r) => r.name)).toEqual([
      'Reverb',
      'Delay',
      'Shimmer',
    ]);

    const retId = added.created[0];
    const updated = updateReturnBus(added.blocks, 's', retId, { gainDb: -4.5, mute: true });
    expect(updated.ok).toBe(true);
    if (!updated.ok) {
      return;
    }
    const ret = effectiveReturnBuses(sceneDataOf(updated.blocks[0])).find((r) => r.id === retId)!;
    expect(ret.gainDb).toBe(-4.5);
    expect(ret.mute).toBe(true);

    const removed = removeReturnBus(updated.blocks, 's', retId);
    expect(removed.ok).toBe(true);
    if (removed.ok) {
      expect(effectiveReturnBuses(sceneDataOf(removed.blocks[0])).map((r) => r.id)).toEqual([
        'reverb',
        'delay',
      ]);
    }
  });
});
