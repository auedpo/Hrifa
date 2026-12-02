import { describe, expect, it } from 'vitest';
import { createInsertFxSlot } from '../audio/audioSchema';
import { readMasterInserts, setMasterInserts, updateMasterInsertsInList } from './masterOps';
import { collectionBlock, sceneBlock } from './sceneTestHelpers';
import { sceneDataOf } from './sceneTypes';

describe('master inserts', () => {
  const blocks = [sceneBlock('s1', 'root'), collectionBlock('root', [])];

  it('is empty by default and stores a chain on the scene', () => {
    expect(readMasterInserts(blocks, 's1')).toEqual([]);
    const slot = createInsertFxSlot('m1', 'delay');
    const result = setMasterInserts(blocks, 's1', [slot]);
    if (!result.ok) {
      throw new Error(result.error);
    }
    const scene = sceneDataOf(result.blocks.find((block) => block.id === 's1'));
    expect(scene?.masterInserts).toEqual([slot]);
    const next = updateMasterInsertsInList(result.blocks, 's1', (cur) =>
      cur.map((s) => ({ ...s, enabled: false }))
    );
    expect(next.ok && readMasterInserts(next.blocks, 's1')[0].enabled).toBe(false);
  });

  it('rejects an invalid chain and a missing scene', () => {
    const bad = { ...createInsertFxSlot('m1', 'delay'), type: 'nope' } as never;
    expect(setMasterInserts(blocks, 's1', [bad]).ok).toBe(false);
    expect(setMasterInserts(blocks, 'zzz', []).ok).toBe(false);
  });
});
