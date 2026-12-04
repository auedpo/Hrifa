import { describe, expect, it } from 'vitest';
import { dataBlockUsers, deleteBlockFromProject } from '../dataBlocks/dataBlockRefs';
import { blockRefs, dataBlockTypeOf, repointBlockRef, validateBlock } from '../dataBlocks/registry';
import { rational } from '../musicalTime';
import { collectionBlock, objectBlock, sceneBlock } from './sceneTestHelpers';
import {
  blankObjectData,
  createBlankCollection,
  createBlankObject,
  createBlankScene,
  createBlankTrack,
  isLibraryObject,
  isTrackColor,
  libraryObjectsOf,
  objectDataOf,
  resolvedObjectFields,
  SOURCE_OBJECT_SLOT,
  trackColorCss,
  trackColorInkCss,
  trackColorToken,
  trackDataOf,
  validateAliasLink,
  type CollectionData,
  type ObjectData,
} from './sceneTypes';

describe('the track record type', () => {
  it('is registered as a record type with no channels', () => {
    const def = dataBlockTypeOf({ typeId: 'track' });
    expect([def?.id, def?.label, def?.payload, def?.channels.length]).toEqual([
      'track',
      'Track',
      'record',
      0,
    ]);
  });

  it('createBlank gives a valid, unmuted track with the default subtractive patch', () => {
    const track = createBlankTrack(request);
    expect(validateBlock(track)).toBeNull();
    const data = trackDataOf(track);
    expect(data?.mute).toBe(false);
    expect(data?.synthPatch?.kind).toBe('subtractive');
    expect(blockRefs(track)).toEqual([]);
  });

  it('rejects data without a boolean mute flag', () => {
    const bad = (data: unknown) =>
      validateBlock({ ...createBlankTrack(request), payload: { kind: 'record', data } });
    expect(bad({})).not.toBeNull();
    expect(bad({ mute: 'no' })).not.toBeNull();
    expect(bad(null)).not.toBeNull();
    expect(bad({ mute: true })).toBeNull();
  });

  it('validates optional track colors (11×3 stepped palette, legacy marker hues, or null)', () => {
    const check = (data: unknown) =>
      validateBlock({ ...createBlankTrack(request), payload: { kind: 'record', data } });
    expect(check({ mute: false, color: 'cyan' })).toBeNull();
    expect(check({ mute: false, color: 'brown' })).toBeNull();
    expect(check({ mute: false, color: 'slate' })).toBeNull();
    expect(check({ mute: false, color: 'blue:deep' })).toBeNull();
    expect(check({ mute: false, color: 'brown:soft' })).toBeNull();
    expect(check({ mute: false, color: 'teal' })).toBeNull();
    expect(check({ mute: false, color: null })).toBeNull();
    expect(check({ mute: false, color: 'magenta' })).not.toBeNull();
    expect(check({ mute: false, color: 'blue:studio' })).not.toBeNull();
    expect(check({ mute: false, color: 'teal:deep' })).not.toBeNull();
    expect(check({ mute: false, color: 'blue:deep:extra' })).not.toBeNull();
    expect(check({ mute: false, color: 42 })).not.toBeNull();
  });

  it('builds and resolves stepped and legacy track color tokens and inks', () => {
    expect(trackColorToken('blue', 'studio')).toBe('blue');
    expect(trackColorToken('brown', 'deep')).toBe('brown:deep');
    expect(trackColorToken('slate', 'soft')).toBe('slate:soft');

    expect(trackColorCss('blue')).toBe('var(--track-blue)');
    expect(trackColorCss('brown:deep')).toBe('var(--track-brown-deep)');
    expect(trackColorCss('slate:soft')).toBe('var(--track-slate-soft)');
    expect(trackColorCss('teal')).toBe('var(--mark-teal)');
    expect(trackColorCss(null)).toBeUndefined();

    expect(trackColorInkCss('blue')).toBe('var(--track-blue-ink)');
    expect(trackColorInkCss('brown:deep')).toBe('var(--track-brown-deep-ink)');
    expect(trackColorInkCss('slate:soft')).toBe('var(--track-slate-soft-ink)');
    expect(trackColorInkCss('teal')).toBe('var(--roll-note-colored-text)');
    expect(trackColorInkCss(undefined)).toBeUndefined();

    expect(isTrackColor('brown:deep')).toBe(true);
    expect(isTrackColor('slate:soft')).toBe(true);
    expect(isTrackColor('blue:studio')).toBe(false);
    expect(isTrackColor('teal:deep')).toBe(false);
    expect(isTrackColor('blue:deep:extra')).toBe(false);
  });
});

describe('ObjectData.trackRef', () => {
  const withTrackRef = (trackRef: unknown) => {
    const data: Record<string, unknown> = { ...blankObjectData(), trackRef };
    if (trackRef === undefined) {
      delete data.trackRef;
    }
    return validateBlock({ ...createBlankObject(request), payload: { kind: 'record', data } });
  };

  it('accepts undefined, null and a reference', () => {
    expect(withTrackRef(undefined)).toBeNull();
    expect(withTrackRef(null)).toBeNull();
    expect(withTrackRef({ id: 't' })).toBeNull();
  });

  it('rejects garbage', () => {
    expect(withTrackRef('t')).not.toBeNull();
    expect(withTrackRef({ id: '' })).not.toBeNull();
    expect(withTrackRef({})).not.toBeNull();
    expect(withTrackRef(3)).not.toBeNull();
  });

  it('is null on a blank object', () => {
    expect(blankObjectData().trackRef).toBeNull();
  });
});

const request = { id: 'x', createdAt: '2026-11-24T00:00:00Z', name: 'X', length: rational(4) };
const dataOf = <T>(block: { payload: { kind: string; data?: unknown } }) =>
  (block.payload as { data: T }).data;

describe('a remap onto a member already in the collection', () => {
  it('keeps the first listing, so the collection stays valid', () => {
    const def = dataBlockTypeOf({ typeId: 'collection' });
    if (def?.payload !== 'record' || !def.mapRefs) {
      throw new Error('the collection type must be a record type with mapRefs');
    }
    const next = def.mapRefs(
      { memberRefs: [{ id: 'a' }, { id: 'b' }], mute: false },
      (_slot, ref) => (ref.id === 'a' ? { id: 'b' } : ref)
    );
    expect((next as CollectionData).memberRefs).toEqual([{ id: 'b' }]);
    expect(def.validate(next)).toBeNull();
  });
});

describe('the three record types', () => {
  it('are registered with their families, no channels', () => {
    expect(
      ['scene', 'collection', 'object'].map((id) => {
        const def = dataBlockTypeOf({ typeId: id });
        return [def?.id, def?.family, def?.channels.length, def?.payload];
      })
    ).toEqual([
      ['scene', 'composite', 0, 'record'],
      ['collection', 'composite', 0, 'record'],
      ['object', 'placed', 0, 'record'],
    ]);
  });

  it('createBlank gives a valid block: Empty object 0, 4 quarters, whole register, Loop', () => {
    expect(validateBlock(createBlankScene(request))).toBeNull();
    expect(validateBlock(createBlankCollection(request))).toBeNull();
    const object = createBlankObject(request);
    expect(validateBlock(object)).toBeNull();
    expect(dataOf<ObjectData>(object)).toEqual({
      trackRef: null,
      parentRef: null,
      timeSpan: { start: rational(0), duration: rational(4) },
      contentOffset: rational(0),
      registerSpan: { lowMc: 0, highMc: 12700 },
      registerMapping: 'show',
      primaryDataRef: null,
      mapping: 'loop',
      modifiers: [],
      mute: false,
    });
  });

  it('validates shapes', () => {
    const bad = (data: unknown) =>
      validateBlock({ ...createBlankObject(request), payload: { kind: 'record', data } });
    const good = blankObjectData();
    expect(
      bad({ ...good, timeSpan: { start: rational(0), duration: rational(0) } })
    ).not.toBeNull();
    expect(
      bad({
        ...good,
        timeSpan: { start: { numerator: 1.5, denominator: 1 }, duration: rational(1) },
      })
    ).not.toBeNull();
    expect(bad({ ...good, registerSpan: { lowMc: 5, highMc: 1 } })).not.toBeNull();
    expect(bad({ ...good, mapping: 'bounce' })).not.toBeNull();
    expect(bad({ ...good, registerMapping: 'bounce' })).not.toBeNull();
    expect(bad({ ...good, registerMapping: undefined })).not.toBeNull();
    for (const registerMapping of ['show', 'filter', 'fold']) {
      expect(bad({ ...good, registerMapping })).toBeNull();
    }
    expect(bad({ ...good, modifiers: 'x' })).not.toBeNull();
    // An object saved before modifiers had references (an empty list) stays valid.
    expect(bad({ ...good, modifiers: [] })).toBeNull();
    expect(
      bad({ ...good, modifiers: [{ id: 'm', type: 't', mute: false, params: {}, refs: {} }] })
    ).toBeNull();
    expect(
      bad({
        ...good,
        modifiers: [{ id: 'm', type: 't', mute: false, params: {}, refs: { set: { id: 'p' } } }],
      })
    ).toBeNull();
    expect(
      bad({
        ...good,
        modifiers: [{ id: 'm', type: 't', mute: false, params: {}, refs: { set: 3 } }],
      })
    ).not.toBeNull();
    const collection = (data: unknown) =>
      validateBlock({ ...createBlankCollection(request), payload: { kind: 'record', data } });
    expect(collection({ memberRefs: [{ id: 'a' }, { id: 'a' }], mute: false })).not.toBeNull();
    const scene = (data: unknown) =>
      validateBlock({ ...createBlankScene(request), payload: { kind: 'record', data } });
    expect(scene({ rootCollectionRef: null, markers: {} })).not.toBeNull();
  });

  it('exposes stable slots and maps them back', () => {
    const object = objectBlock('o', { parentRef: { id: 'p' }, primaryDataRef: { id: 'd' } });
    expect(blockRefs(object)).toEqual([
      { slot: 'parent', ref: { id: 'p' } },
      { slot: 'data', ref: { id: 'd' } },
    ]);
    const collection = collectionBlock('c', ['a', 'b']);
    expect(blockRefs(collection).map((entry) => entry.slot)).toEqual(['member:a', 'member:b']);
    expect(blockRefs(sceneBlock('s', 'c'))).toEqual([{ slot: 'root', ref: { id: 'c' } }]);
    expect(blockRefs(sceneBlock('s', null))).toEqual([]);
    // Slots do not shift when a sibling goes.
    const trimmed = repointBlockRef(collection, { slot: 'member:a', ref: { id: 'a' } }, null);
    expect(blockRefs(trimmed).map((entry) => entry.slot)).toEqual(['member:b']);
    expect(dataOf<CollectionData>(trimmed).memberRefs).toEqual([{ id: 'b' }]);
    // Repointing the data slot leaves the parent slot alone.
    const moved = repointBlockRef(object, { slot: 'data', ref: { id: 'd' } }, 'e');
    expect(blockRefs(moved)).toEqual([
      { slot: 'parent', ref: { id: 'p' } },
      { slot: 'data', ref: { id: 'e' } },
    ]);
  });

  it('counts users and removes a deleted member from its collection', () => {
    const blocks = [objectBlock('o'), collectionBlock('c', ['o']), sceneBlock('s', 'c')];
    const project = { dataBlocks: blocks, instances: [] };
    expect(dataBlockUsers(project, 'o').map((entry) => [entry.ownerId, entry.slot])).toEqual([
      ['c', 'member:o'],
    ]);
    const next = deleteBlockFromProject(project, 'o');
    expect(
      dataOf<CollectionData>(next.dataBlocks.find((block) => block.id === 'c')!).memberRefs
    ).toEqual([]);
    const withoutRoot = deleteBlockFromProject(project, 'c');
    expect(
      dataOf<{ rootCollectionRef: unknown }>(withoutRoot.dataBlocks.find((b) => b.id === 's')!)
        .rootCollectionRef
    ).toBeNull();
  });
});

describe('contentOffset (O2d, W-74)', () => {
  it('is exact, required, and rejected when it is not a rational', () => {
    const base = blankObjectData();
    const check = (contentOffset: unknown) =>
      validateBlock({
        ...createBlankObject(request),
        payload: { kind: 'record', data: { ...base, contentOffset } },
      });
    expect(check(rational(0))).toBeNull();
    expect(check({ numerator: -3, denominator: 4 })).toBeNull();
    expect(check(1.5)).not.toBeNull();
    expect(check({ numerator: 1, denominator: 0 })).not.toBeNull();
    expect(check(undefined)).not.toBeNull();
  });

  it('an object still holding strips (W-75) is invalid until migrated', () => {
    const base = blankObjectData();
    const { timeSpan: _timeSpan, ...rest } = base;
    const old = validateBlock({
      ...createBlankObject(request),
      payload: { kind: 'record', data: { ...rest, strips: [] } },
    });
    expect(old).not.toBeNull();
  });
});

describe('ObjectData.sourceObjectRef & Library Objects (W-121)', () => {
  const withSource = (sourceObjectRef: unknown) => {
    const data: Record<string, unknown> = { ...blankObjectData(), sourceObjectRef };
    if (sourceObjectRef === undefined) {
      delete data.sourceObjectRef;
    }
    return validateBlock({ ...createBlankObject(request), payload: { kind: 'record', data } });
  };

  it('validates optional sourceObjectRef shape', () => {
    expect(withSource(undefined)).toBeNull();
    expect(withSource(null)).toBeNull();
    expect(withSource({ id: 'lib-1' })).toBeNull();
    expect(withSource('lib-1')).not.toBeNull();
    expect(withSource({ id: '' })).not.toBeNull();
    expect(withSource(42)).not.toBeNull();
  });

  it('identifies Library Objects and enforces one-level alias validation', () => {
    const lib = objectBlock('lib-1', {
      trackRef: null,
      parentRef: null,
      primaryDataRef: { id: 'notes-1' },
    });
    const placed = objectBlock('placed-1', {
      trackRef: { id: 'track-1' },
      parentRef: null,
    });
    const listedInCol = objectBlock('col-obj', { trackRef: null, parentRef: null });
    const alias = objectBlock('alias-1', {
      trackRef: { id: 'track-1' },
      sourceObjectRef: { id: 'lib-1' },
    });
    const col = collectionBlock('c-1', ['col-obj']);
    const blocks = [lib, placed, listedInCol, alias, col];

    expect(isLibraryObject(blocks, 'lib-1')).toBe(true);
    expect(isLibraryObject(blocks, 'placed-1')).toBe(false);
    expect(isLibraryObject(blocks, 'col-obj')).toBe(false);
    expect(isLibraryObject(blocks, 'alias-1')).toBe(false);
    expect(libraryObjectsOf(blocks).map((b) => b.id)).toEqual(['lib-1']);

    expect(validateAliasLink(blocks, 'alias-1', 'lib-1')).toBeNull();
    expect(validateAliasLink(blocks, 'lib-1', 'lib-1')).not.toBeNull();
    expect(validateAliasLink(blocks, 'alias-2', 'alias-1')).not.toBeNull();
    expect(validateAliasLink(blocks, 'alias-2', 'placed-1')).not.toBeNull();
    expect(validateAliasLink(blocks, 'alias-2', 'c-1')).not.toBeNull();
  });

  it('exposes the source-object ref slot, remaps it, and makes aliases unique on source delete', () => {
    const lib = objectBlock('lib-1', {
      trackRef: null,
      parentRef: null,
      primaryDataRef: { id: 'notes-1' },
      mapping: 'stretch',
      registerSpan: { lowMc: 4800, highMc: 7200 },
      registerMapping: 'fold',
      modifiers: [
        {
          id: 'mod-1',
          type: 'snap-to-pitch-set',
          mute: false,
          params: { steps: 2 },
          refs: { set: { id: 'ps-1' } },
        },
      ],
    });
    const aliasA = objectBlock('alias-a', {
      trackRef: { id: 'track-1' },
      start: 0,
      duration: 8,
      contentOffset: rational(1),
      mute: false,
      sourceObjectRef: { id: 'lib-1' },
    });
    const aliasB = objectBlock('alias-b', {
      trackRef: { id: 'track-2' },
      start: 8,
      duration: 4,
      contentOffset: rational(0),
      mute: true,
      sourceObjectRef: { id: 'lib-1' },
    });

    expect(blockRefs(aliasA)).toEqual([
      { slot: 'track', ref: { id: 'track-1' } },
      { slot: SOURCE_OBJECT_SLOT, ref: { id: 'lib-1' } },
    ]);

    const repointed = repointBlockRef(
      aliasA,
      { slot: SOURCE_OBJECT_SLOT, ref: { id: 'lib-1' } },
      'lib-2'
    );
    expect(objectDataOf(repointed)?.sourceObjectRef).toEqual({ id: 'lib-2' });

    const byId = new Map([lib, aliasA, aliasB].map((b) => [b.id, b]));
    const resolved = resolvedObjectFields(objectDataOf(aliasA)!, byId);
    expect(resolved.effective.primaryDataRef).toEqual({ id: 'notes-1' });
    expect(resolved.effective.mapping).toBe('stretch');
    expect(resolved.effective.modifiers).toHaveLength(1);
    expect(resolved.effective.timeSpan).toEqual({ start: rational(0), duration: rational(8) });

    const project = { dataBlocks: [lib, aliasA, aliasB], instances: [] };
    expect(dataBlockUsers(project, 'lib-1').map((u) => [u.ownerId, u.slot])).toEqual([
      ['alias-a', SOURCE_OBJECT_SLOT],
      ['alias-b', SOURCE_OBJECT_SLOT],
    ]);

    const afterDelete = deleteBlockFromProject(project, 'lib-1');
    expect(afterDelete.dataBlocks.find((b) => b.id === 'lib-1')).toBeUndefined();
    const nextA = objectDataOf(afterDelete.dataBlocks.find((b) => b.id === 'alias-a'))!;
    const nextB = objectDataOf(afterDelete.dataBlocks.find((b) => b.id === 'alias-b'))!;
    expect(nextA.sourceObjectRef).toBeNull();
    expect(nextB.sourceObjectRef).toBeNull();
    expect(nextA.primaryDataRef).toEqual({ id: 'notes-1' });
    expect(nextB.primaryDataRef).toEqual({ id: 'notes-1' });
    expect(nextA.mapping).toBe('stretch');
    expect(nextA.registerSpan).toEqual({ lowMc: 4800, highMc: 7200 });
    expect(nextA.registerMapping).toBe('fold');
    expect(nextA.modifiers).toHaveLength(1);
    expect(nextA.modifiers[0]).not.toBe(nextB.modifiers[0]);
    // Per-alias placement fields stay untouched.
    expect(nextA.timeSpan).toEqual({ start: rational(0), duration: rational(8) });
    expect(nextA.contentOffset).toEqual(rational(1));
    expect(nextB.timeSpan).toEqual({ start: rational(8), duration: rational(4) });
    expect(nextB.mute).toBe(true);
  });
});
