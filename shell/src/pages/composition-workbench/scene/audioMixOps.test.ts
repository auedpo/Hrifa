import { describe, expect, it } from 'vitest';
import { createInsertFxSlot } from '../audio/audioSchema';
import { validateBlock, type StoredDataBlock } from '../dataBlocks/registry';
import { migrateStoredBlocks } from './sceneMigration';
import {
  setBusInserts,
  setBusSends,
  setGainDb,
  setMasterGainDb,
  setMasterMute,
  setPan,
  setSolo,
  setTrackSynthPatch,
  type SceneOpResult,
} from './sceneOps';
import { collectionBlock, sceneBlock, trackBlock } from './sceneTestHelpers';
import { collectionDataOf, sceneDataOf, trackDataOf } from './sceneTypes';

function mixScene(): StoredDataBlock[] {
  return [
    sceneBlock('scene-1', 'root'),
    collectionBlock('root', ['col-a', 't2']),
    collectionBlock('col-a', ['t1']),
    trackBlock('t1', false, 'Track 1'),
    trackBlock('t2', false, 'Track 2'),
  ];
}

function unwrap(result: SceneOpResult): StoredDataBlock[] {
  expect(result.ok).toBe(true);
  return result.ok ? result.blocks : [];
}

describe('M3a scene audio schema, migration & ops', () => {
  it('idempotently migrates legacy linear gain / -Infinity and leaves clean scenes untouched', () => {
    const clean = mixScene();
    expect(migrateStoredBlocks(clean)).toBe(clean);
    clean.forEach((b) => expect(validateBlock(b)).toBeNull());

    const withLegacy = clean.map((block) => {
      if (block.id === 't1' && block.payload.kind === 'record') {
        return {
          ...block,
          payload: { kind: 'record' as const, data: { mute: false, gain: 0.5 } },
        };
      }
      if (block.id === 'scene-1' && block.payload.kind === 'record') {
        return {
          ...block,
          payload: {
            kind: 'record' as const,
            data: { rootCollectionRef: { id: 'root' }, markers: [], masterGainDb: -Infinity },
          },
        };
      }
      return block;
    });

    const migrated = migrateStoredBlocks(withLegacy as StoredDataBlock[]);
    expect(sceneDataOf(migrated[0])?.masterGainDb).toBeNull();
    expect(trackDataOf(migrated[3])?.gainDb).toBeCloseTo(-6.0206, 3);
    migrated.forEach((b) => expect(validateBlock(b)).toBeNull());
    expect(migrateStoredBlocks(migrated)).toBe(migrated);
  });

  it('supports additive and Ctrl/Cmd exclusive solo via setSolo', () => {
    const base = mixScene();
    const b1 = unwrap(setSolo(base, 'scene-1', 't1', true));
    const b2 = unwrap(setSolo(b1, 'scene-1', 't2', true));
    expect(trackDataOf(b2.find((b) => b.id === 't1'))?.solo).toBe(true);
    expect(trackDataOf(b2.find((b) => b.id === 't2'))?.solo).toBe(true);

    // Exclusive solo on col-a clears t1 and t2
    const b3 = unwrap(setSolo(b2, 'scene-1', 'col-a', true, { exclusive: true }));
    expect(collectionDataOf(b3.find((b) => b.id === 'col-a'))?.solo).toBe(true);
    expect(trackDataOf(b3.find((b) => b.id === 't1'))?.solo).toBe(false);
    expect(trackDataOf(b3.find((b) => b.id === 't2'))?.solo).toBe(false);
  });

  it('sets gainDb (-60..+6 and null/-∞), pan, master, synthPatch, inserts, and sends', () => {
    const base = mixScene();
    const b1 = unwrap(setGainDb(base, 't1', -12.5));
    expect(trackDataOf(b1.find((b) => b.id === 't1'))?.gainDb).toBe(-12.5);

    const b2 = unwrap(setGainDb(b1, 't1', null));
    expect(trackDataOf(b2.find((b) => b.id === 't1'))?.gainDb).toBeNull();
    expect(setGainDb(base, 't1', 9).ok).toBe(false);

    const b3 = unwrap(setPan(b2, 'col-a', -0.45));
    expect(collectionDataOf(b3.find((b) => b.id === 'col-a'))?.pan).toBe(-0.45);

    const b4 = unwrap(setMasterGainDb(b3, 'scene-1', 3));
    const b5 = unwrap(setMasterMute(b4, 'scene-1', true));
    expect(sceneDataOf(b5.find((b) => b.id === 'scene-1'))).toMatchObject({
      masterGainDb: 3,
      masterMute: true,
    });

    const b6 = unwrap(
      setTrackSynthPatch(b5, 't1', {
        kind: 'fm',
        harmonicity: 7 / 4,
        modulationIndex: 5,
        carrierType: 'sine',
        modulatorType: 'sine',
        envelope: { attack: 0.01, decay: 0.2, sustain: 0.6, release: 0.4 },
      })
    );
    const b7 = unwrap(setBusInserts(b6, 't1', [createInsertFxSlot('ins-1', 'filter')]));
    const b8 = unwrap(setBusSends(b7, 't1', [{ id: 'snd-1', targetBusId: 'reverb', gainDb: -6 }]));
    b8.forEach((b) => expect(validateBlock(b)).toBeNull());
  });
});
