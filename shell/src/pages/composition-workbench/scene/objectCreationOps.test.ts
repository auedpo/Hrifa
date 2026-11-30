import { describe, expect, it } from 'vitest';
import { NOTES_TYPE_ID } from '../dataBlocks/types/notes';
import { RHYTHM_TYPE_ID } from '../dataBlocks/types/rhythm';
import { rational } from '../musicalTime';
import { snappedStartFromLaneEvent } from './arrangerCreation';
import {
  addPopulatedObject,
  createAndLinkDataBlock,
  dropDataBlockOnTrack,
} from './objectCreationOps';
import {
  claveBlock,
  collectionBlock,
  objectBlock,
  sceneBlock,
  trackBlock,
} from './sceneTestHelpers';
import { objectDataOf } from './sceneTypes';

function makeEnv() {
  let n = 0;
  return {
    newId: () => `gen-${(n += 1)}`,
    now: '2026-11-29T00:00:00Z',
  };
}

describe('M3: One-step Object + Data-block creation ops', () => {
  it('addPopulatedObject creates an Object + linked Notes block in one atomic result', () => {
    const base = [sceneBlock('s1', 'root'), collectionBlock('root', ['t1']), trackBlock('t1')];
    const res = addPopulatedObject(base, makeEnv(), 's1', 't1', NOTES_TYPE_ID, {
      start: rational(4),
      duration: rational(8),
      timeSignature: '4/4',
    });
    expect(res.ok).toBe(true);
    if (!res.ok) {
      return;
    }
    expect(res.created).toHaveLength(2);
    const [objId, dataId] = res.created;
    const obj = objectDataOf(res.blocks.find((b) => b.id === objId));
    const data = res.blocks.find((b) => b.id === dataId);
    expect(obj?.trackRef?.id).toBe('t1');
    expect(obj?.primaryDataRef?.id).toBe(dataId);
    expect(obj?.timeSpan.start).toEqual(rational(4));
    expect(obj?.timeSpan.duration).toEqual(rational(8));
    expect(data?.typeId).toBe(NOTES_TYPE_ID);
  });

  it('addPopulatedObject also supports Rhythm blocks', () => {
    const base = [sceneBlock('s1', 'root'), collectionBlock('root', ['t1']), trackBlock('t1')];
    const res = addPopulatedObject(base, makeEnv(), 's1', 't1', RHYTHM_TYPE_ID);
    expect(res.ok).toBe(true);
    if (!res.ok) {
      return;
    }
    const [objId, dataId] = res.created;
    expect(objectDataOf(res.blocks.find((b) => b.id === objId))?.primaryDataRef?.id).toBe(dataId);
    expect(res.blocks.find((b) => b.id === dataId)?.typeId).toBe(RHYTHM_TYPE_ID);
  });

  it('createAndLinkDataBlock populates an Empty object in one atomic step', () => {
    const base = [
      sceneBlock('s1', 'root'),
      collectionBlock('root', ['t1']),
      trackBlock('t1'),
      objectBlock('o1', { start: 0, duration: 4, primaryDataRef: null, trackRef: { id: 't1' } }),
    ];
    const res = createAndLinkDataBlock(base, makeEnv(), 'o1', NOTES_TYPE_ID, {
      duration: rational(8),
    });
    expect(res.ok).toBe(true);
    if (!res.ok) {
      return;
    }
    const [dataId] = res.created;
    const obj = objectDataOf(res.blocks.find((b) => b.id === 'o1'));
    expect(obj?.primaryDataRef?.id).toBe(dataId);
    expect(obj?.timeSpan.duration).toEqual(rational(8));
  });

  it('dropDataBlockOnTrack places a linked Object at snapped start (auto-fitting unless fitDuration: false)', () => {
    const base = [
      claveBlock(),
      sceneBlock('s1', 'root'),
      collectionBlock('root', ['t1']),
      trackBlock('t1'),
    ];
    const dropped = dropDataBlockOnTrack(base, makeEnv(), 's1', 't1', 'clave', rational(8));
    expect(dropped.ok).toBe(true);
    if (!dropped.ok) {
      return;
    }
    const obj = objectDataOf(dropped.blocks.find((b) => b.id === dropped.created[0]));
    expect(obj?.trackRef?.id).toBe('t1');
    expect(obj?.primaryDataRef?.id).toBe('clave');
    expect(obj?.timeSpan.start).toEqual(rational(8));

    const droppedNoFit = dropDataBlockOnTrack(base, makeEnv(), 's1', 't1', 'clave', rational(4), {
      fitDuration: false,
    });
    expect(droppedNoFit.ok).toBe(true);
    if (droppedNoFit.ok) {
      const objNoFit = objectDataOf(
        droppedNoFit.blocks.find((b) => b.id === droppedNoFit.created[0])
      );
      expect(objNoFit?.timeSpan.duration).toEqual(rational(4));
    }
  });

  it('snappedStartFromLaneEvent floors pointer position to the active snap step', () => {
    expect(snappedStartFromLaneEvent(155, 100, 0, 20, 1)).toEqual(rational(2));
    expect(snappedStartFromLaneEvent(90, 100, 0, 20, 4)).toEqual(rational(0));
  });
});
