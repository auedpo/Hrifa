import { describe, expect, it } from 'vitest';
import type { SendConfig } from '../audio/audioSchema';
import type { StoredDataBlock } from '../dataBlocks/registry';
import { returnBusesOf, returnToggleReason, setTrackReturn } from './returnTrackOps';
import { createScene, moveToCollection, setBusSends } from './sceneOps';
import { collectionBlock, sceneBlock, trackBlock } from './sceneTestHelpers';
import { collectionDataOf, sceneDataOf } from './sceneTypes';
import { moveTrackToCollection } from './trackOps';

const env = (() => {
  let n = 1;
  return { newId: () => `id-${n++}`, now: '2026-12-01T00:00:00Z' };
})();

const send = (targetBusId: string): SendConfig => ({
  id: `s-${targetBusId}`,
  targetBusId,
  gainDb: 0,
});
const withSends = (blocks: StoredDataBlock[], id: string, targets: string[]) => {
  const res = setBusSends(blocks, id, targets.map(send));
  return res;
};

describe('createScene makes no return tracks (M4e)', () => {
  it('makes an empty root and marks the scene as converted', () => {
    const res = createScene([], env);
    expect(res.ok).toBe(true);
    if (!res.ok) {
      return;
    }
    const [sceneId, rootId] = res.created;
    expect(sceneDataOf(res.blocks.find((b) => b.id === sceneId))?.returnsAsTracks).toBe(true);
    expect(collectionDataOf(res.blocks.find((b) => b.id === rootId))?.memberRefs).toEqual([]);
    expect(returnBusesOf(res.blocks, sceneId)).toEqual([]);
  });
});

describe('send targets are checked (M4e)', () => {
  const desk = () => [
    sceneBlock('s', 'root'),
    collectionBlock('root', ['a', 'b', 'g']),
    collectionBlock('g', ['c']),
    trackBlock('a'),
    trackBlock('b'),
    trackBlock('c'),
  ];

  it('accepts a send to another track', () => {
    expect(withSends(desk(), 'a', ['b']).ok).toBe(true);
  });

  it('refuses a send to itself', () => {
    expect(withSends(desk(), 'a', ['a'])).toEqual({
      ok: false,
      error: 'A track cannot send to itself.',
    });
  });

  it('refuses a target that does not exist', () => {
    const res = withSends(desk(), 'a', ['ghost']);
    expect(res.ok).toBe(false);
  });

  it('refuses a loop: A sends to B, then B sends to A', () => {
    const first = withSends(desk(), 'a', ['b']);
    expect(first.ok).toBe(true);
    if (!first.ok) {
      return;
    }
    const res = withSends(first.blocks, 'b', ['a']);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toMatch(/loop/);
    }
  });

  it('refuses a group that sends to a track inside it, but allows a track sending to its own group', () => {
    expect(withSends(desk(), 'g', ['c']).ok).toBe(false);
    expect(withSends(desk(), 'c', ['g']).ok).toBe(true);
  });
});

describe('moves that would loop or silence a return (M4e review)', () => {
  const desk = () => [
    sceneBlock('s', 'root'),
    collectionBlock('root', ['a', 'g']),
    collectionBlock('g', [], { sends: [send('a')] }),
    trackBlock('a'),
  ];
  const error = (res: ReturnType<typeof moveTrackToCollection>) => (res.ok ? null : res.error);

  it('a group that sends to a track refuses to take that track in', () => {
    expect(error(moveTrackToCollection(desk(), 'a', 'g'))).toMatch(/loop/);
    // Moving a group into a group is judged the same way.
    const blocks = [
      sceneBlock('s', 'root'),
      collectionBlock('root', ['g1', 'g2']),
      collectionBlock('g1', [], { sends: [send('g2')] }),
      collectionBlock('g2', []),
    ];
    const res = moveToCollection(blocks, 'g2', 'g1');
    expect(res.ok ? null : res.error).toMatch(/loop/);
  });

  it('a track that sends to a group may still move into another group', () => {
    const blocks = [
      sceneBlock('s', 'root'),
      collectionBlock('root', ['a', 'g', 'h']),
      collectionBlock('g', []),
      collectionBlock('h', []),
      trackBlock('a'),
    ];
    expect(moveTrackToCollection(blocks, 'a', 'h').ok).toBe(true);
  });

  it('refuses to move a return track into a group', () => {
    const ret = {
      ...trackBlock('r'),
      payload: { kind: 'record' as const, data: { mute: false, isReturn: true } },
    };
    const blocks = [
      sceneBlock('s', 'root'),
      collectionBlock('root', ['r', 'g']),
      collectionBlock('g', []),
      ret,
    ];
    expect(error(moveTrackToCollection(blocks, 'r', 'g'))).toBe('Turn off Return first.');
  });

  it('returnToggleReason matches setTrackReturn', () => {
    const blocks = [
      sceneBlock('s', 'root'),
      collectionBlock('root', ['a', 'g']),
      collectionBlock('g', ['b']),
      trackBlock('a'),
      trackBlock('b'),
    ];
    expect(returnToggleReason(blocks, 'a')).toBeNull();
    expect(setTrackReturn(blocks, 'a', true).ok).toBe(true);
    expect(returnToggleReason(blocks, 'b')).toBe('Move the track out of its group first.');
    const res = setTrackReturn(blocks, 'b', true);
    expect(res.ok ? null : res.error).toBe('Move the track out of its group first.');
    expect(returnToggleReason(blocks, 'g')).toBe('Only a track can be a return track.');
  });
});
