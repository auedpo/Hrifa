import { describe, expect, it } from 'vitest';
import { arrangerLanes } from './arrangerLanes';
import {
  addReturnBus,
  removeReturnBus,
  returnBusesOf,
  setTrackReturn,
  updateReturnBus,
} from './returnTrackOps';
import {
  collectionBlock,
  objectBlock,
  returnTrackBlock,
  sceneBlock,
  trackBlock,
} from './sceneTestHelpers';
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
  const start = () => [
    sceneBlock('s', 'root'),
    collectionBlock('root', ['s:return:reverb', 's:return:delay']),
    returnTrackBlock('s:return:reverb', 'Reverb'),
    returnTrackBlock('s:return:delay', 'Delay'),
  ];

  it('adds, updates, and removes scene return tracks cleanly', () => {
    const blocks = start();
    expect(returnBusesOf(blocks, 's').map((r) => r.id)).toEqual([
      's:return:reverb',
      's:return:delay',
    ]);

    const added = addReturnBus(blocks, env, 's', 'Shimmer');
    expect(added.ok).toBe(true);
    if (!added.ok) {
      return;
    }
    expect(returnBusesOf(added.blocks, 's').map((r) => r.name)).toEqual([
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
    const ret = returnBusesOf(updated.blocks, 's').find((r) => r.id === retId);
    expect(ret?.gainDb).toBe(-4.5);
    expect(ret?.mute).toBe(true);

    const removed = removeReturnBus(updated.blocks, 's', retId);
    expect(removed.ok).toBe(true);
    if (removed.ok) {
      expect(returnBusesOf(removed.blocks, 's').map((r) => r.id)).toEqual([
        's:return:reverb',
        's:return:delay',
      ]);
    }
  });

  it('strips sends on tracks and collections when their target return track is removed', () => {
    const blocks = [
      sceneBlock('s', 'root'),
      collectionBlock('root', ['g', 't1', 'ret-1']),
      collectionBlock('g', [], {
        sends: [{ id: 's-g', targetBusId: 'ret-1', gainDb: -4 }],
      }),
      {
        ...trackBlock('t1', false, 'Lead'),
        payload: {
          kind: 'record' as const,
          data: {
            mute: false,
            sends: [{ id: 's-1', targetBusId: 'ret-1', gainDb: -6 }],
          },
        },
      },
      {
        ...trackBlock('ret-1', false, 'Delay'),
        payload: { kind: 'record' as const, data: { mute: false, isReturn: true, color: 'cyan' } },
      },
    ];

    const removed = removeReturnBus(blocks, 's', 'ret-1');
    expect(removed.ok).toBe(true);
    if (!removed.ok) {
      return;
    }
    const t1 = removed.blocks.find((b) => b.id === 't1');
    const g = removed.blocks.find((b) => b.id === 'g');
    expect((t1?.payload as { data: { sends?: unknown[] } }).data.sends).toBeUndefined();
    expect((g?.payload as { data: { sends?: unknown[] } }).data.sends).toBeUndefined();
  });

  it('turns a root track into a return track and back, but not one inside a group', () => {
    const blocks = [
      sceneBlock('s', 'root'),
      collectionBlock('root', ['t', 'g']),
      collectionBlock('g', ['inner']),
      trackBlock('t'),
      trackBlock('inner'),
    ];
    const on = setTrackReturn(blocks, 't', true);
    expect(on.ok && returnBusesOf(on.blocks, 's').map((r) => r.id)).toEqual(['t']);
    const off = on.ok ? setTrackReturn(on.blocks, 't', false) : on;
    expect(off.ok && returnBusesOf(off.blocks, 's')).toEqual([]);
    const grouped = setTrackReturn(blocks, 'inner', true);
    expect(grouped).toEqual({ ok: false, error: 'Move the track out of its group first.' });
  });
});
