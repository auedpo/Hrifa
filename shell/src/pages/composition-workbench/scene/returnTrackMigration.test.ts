import { describe, expect, it } from 'vitest';
import { validateBlock, type RecordBlock, type StoredDataBlock } from '../dataBlocks/registry';
import { migrateReturnTracks } from './returnTrackMigration';
import { DEFAULT_RETURN_BUSES } from './sceneOps';
import { collectionBlock, sceneBlock, trackBlock } from './sceneTestHelpers';
import {
  collectionDataOf,
  sceneDataOf,
  trackDataOf,
  validateTrackData,
  type ReturnBusData,
} from './sceneTypes';

const byId = (blocks: StoredDataBlock[], id: string) => blocks.find((block) => block.id === id);
const ids = (blocks: StoredDataBlock[]) => blocks.map((block) => block.id);
const members = (blocks: StoredDataBlock[], id: string) =>
  collectionDataOf(byId(blocks, id))?.memberRefs.map((ref) => ref.id);

function sceneWith(id: string, root: string | null, returnBuses?: ReturnBusData[]): RecordBlock {
  const block = sceneBlock(id, root, id, { returnsAsTracks: false });
  const data = block.payload.data as object;
  return {
    ...block,
    payload: { kind: 'record' as const, data: returnBuses ? { ...data, returnBuses } : data },
  };
}

function withSends(block: RecordBlock, targets: string[]): RecordBlock {
  const data = block.payload.data as object;
  return {
    ...block,
    payload: {
      kind: 'record',
      data: {
        ...data,
        sends: targets.map((targetBusId, i) => ({ id: `s${i}`, targetBusId, gainDb: -6 })),
      },
    },
  };
}

const sendTargets = (blocks: StoredDataBlock[], id: string) =>
  (trackDataOf(byId(blocks, id)) ?? collectionDataOf(byId(blocks, id)))?.sends?.map(
    (send) => send.targetBusId
  );

const STORED: ReturnBusData[] = [
  {
    id: 'hall',
    name: 'Hall',
    color: 'violet',
    gainDb: -3,
    pan: 0.25,
    mute: true,
    solo: true,
    inserts: [{ id: 'fx1', type: 'reverb', enabled: true, mix: 1, params: { roomSize: 0.5 } }],
    reverbPreset: 'room',
  },
  { id: 'echo', name: 'Echo', color: 'cyan', gainDb: 1, pan: -0.5 },
];

describe('migrateReturnTracks', () => {
  it('turns stored returns into return tracks with their fields, at the end of the root', () => {
    const before = [
      sceneWith('s', 'root', STORED),
      collectionBlock('root', ['t1']),
      trackBlock('t1'),
    ];
    const after = migrateReturnTracks(before);
    expect(ids(after)).toEqual(['s', 'root', 's:return:hall', 's:return:echo', 't1']);
    expect(members(after, 'root')).toEqual(['t1', 's:return:hall', 's:return:echo']);
    const hall = byId(after, 's:return:hall');
    expect(hall?.typeId).toBe('track');
    expect(hall?.name).toBe('Hall');
    expect(hall?.createdAt).toBe(before[0]?.createdAt);
    expect(hall?.schemaVersion).toBe(before[0]?.schemaVersion);
    expect(trackDataOf(hall)).toEqual({
      isReturn: true,
      mute: true,
      solo: true,
      color: 'violet',
      gainDb: -3,
      pan: 0.25,
      inserts: STORED[0]?.inserts,
    });
    expect(trackDataOf(byId(after, 's:return:echo'))).toEqual({
      isReturn: true,
      mute: false,
      color: 'cyan',
      gainDb: 1,
      pan: -0.5,
    });
    const scene = sceneDataOf(byId(after, 's'));
    expect(scene?.returnsAsTracks).toBe(true);
    expect((scene as unknown as Record<string, unknown>).returnBuses).toBeUndefined();
  });

  it('makes no tracks from the built-in defaults when no send targets them', () => {
    const after = migrateReturnTracks([
      sceneWith('s', 'root'),
      collectionBlock('root', ['t']),
      trackBlock('t'),
    ]);
    expect(members(after, 'root')).toEqual(['t']);
    expect(sceneDataOf(byId(after, 's'))?.returnsAsTracks).toBe(true);
    expect(migrateReturnTracks(after)).toBe(after);
  });

  it('makes only the built-in return a send targets (Reverb, not Delay)', () => {
    const once = migrateReturnTracks([
      sceneWith('s', 'root'),
      collectionBlock('root', ['t']),
      withSends(trackBlock('t'), ['reverb']),
    ]);
    expect(members(once, 'root')).toEqual(['t', 's:return:reverb']);
    expect(byId(once, 's:return:delay')).toBeUndefined();
    expect(sendTargets(once, 't')).toEqual(['s:return:reverb']);
    expect(migrateReturnTracks(once)).toBe(once);
  });

  it('gives a send to each built-in its Reverb and Delay tracks', () => {
    const after = migrateReturnTracks([
      sceneWith('s', 'root'),
      collectionBlock('root', ['t']),
      withSends(trackBlock('t'), ['reverb', 'delay']),
    ]);
    expect(members(after, 'root')).toEqual(['t', 's:return:reverb', 's:return:delay']);
    const reverb = trackDataOf(byId(after, 's:return:reverb'));
    expect(byId(after, 's:return:reverb')?.name).toBe('Reverb');
    expect(reverb?.inserts).toEqual(DEFAULT_RETURN_BUSES[0]?.inserts);
    expect(reverb?.color).toBe('violet');
    expect(trackDataOf(byId(after, 's:return:delay'))?.inserts).toEqual(
      DEFAULT_RETURN_BUSES[1]?.inserts
    );
  });

  it('keeps two scenes apart: distinct ids, each scene sends to its own', () => {
    const before = [
      sceneWith('a', 'ra'),
      collectionBlock('ra', ['ta']),
      withSends(trackBlock('ta'), ['reverb']),
      sceneWith('b', 'rb'),
      collectionBlock('rb', ['tb']),
      withSends(trackBlock('tb'), ['reverb']),
    ];
    const after = migrateReturnTracks(before);
    expect(byId(after, 'a:return:reverb')).toBeDefined();
    expect(byId(after, 'b:return:reverb')).toBeDefined();
    expect(sendTargets(after, 'ta')).toEqual(['a:return:reverb']);
    expect(sendTargets(after, 'tb')).toEqual(['b:return:reverb']);
  });

  it('repoints sends to each return and leaves a send to an unknown id alone', () => {
    const before = [
      sceneWith('s', 'root', STORED),
      collectionBlock('root', ['g', 't1']),
      collectionBlock('g', ['t2']),
      withSends(trackBlock('t1'), ['hall', 'echo', 'ghost']),
      withSends(trackBlock('t2'), ['echo']),
    ];
    const withGroupSend = before.map((block) =>
      block.id === 'g' ? withSends(block, ['hall']) : block
    );
    const after = migrateReturnTracks(withGroupSend);
    expect(sendTargets(after, 't1')).toEqual(['s:return:hall', 's:return:echo', 'ghost']);
    expect(sendTargets(after, 't2')).toEqual(['s:return:echo']);
    expect(sendTargets(after, 'g')).toEqual(['s:return:hall']);
  });

  it('makes a root collection like createScene when the scene has none', () => {
    const after = migrateReturnTracks([sceneWith('s', null, STORED)]);
    expect(ids(after)).toEqual(['s', 's:root', 's:return:hall', 's:return:echo']);
    expect(sceneDataOf(byId(after, 's'))?.rootCollectionRef).toEqual({ id: 's:root' });
    expect(byId(after, 's:root')?.name).toBe('Scene Collection');
    expect(collectionDataOf(byId(after, 's:root'))).toEqual({
      memberRefs: [{ id: 's:return:hall' }, { id: 's:return:echo' }],
      mute: false,
    });
  });

  it('is idempotent and never brings back deleted return tracks', () => {
    const once = migrateReturnTracks([sceneWith('s', 'root', STORED), collectionBlock('root', [])]);
    expect(migrateReturnTracks(once)).toBe(once);
    const deleted = once
      .filter((block) => block.id !== 's:return:hall')
      .map((block) => (block.id === 'root' ? collectionBlock('root', ['s:return:echo']) : block));
    const again = migrateReturnTracks(deleted);
    expect(again).toBe(deleted);
    expect(byId(again, 's:return:hall')).toBeUndefined();
  });

  it('leaves entries that need nothing as the same objects', () => {
    const plain = trackBlock('t1');
    const after = migrateReturnTracks([plain, sceneWith('s', 'root'), collectionBlock('root', [])]);
    expect(after[0]).toBe(plain);
  });

  it('refuses a non-boolean isReturn', () => {
    expect(validateTrackData({ mute: false, isReturn: true })).toBeNull();
    expect(validateTrackData({ mute: false, isReturn: 'yes' })).toMatch(/boolean/);
  });

  it('produces blocks that pass the scene, collection and track validators', () => {
    const after = migrateReturnTracks([
      sceneWith('a', 'ra', STORED),
      collectionBlock('ra', ['ta']),
      withSends(trackBlock('ta'), ['hall']),
      sceneWith('b', null),
    ]);
    for (const block of after) {
      expect([block.id, validateBlock(block)]).toEqual([block.id, null]);
    }
  });
});
