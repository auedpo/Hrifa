import { describe, expect, it } from 'vitest';
import { pitchToMidicents } from '../../../lib/pitch-output/pitch';
import { auditionBlock } from '../dataBlocks/audition';
import { deleteBlockFromProject } from '../dataBlocks/dataBlockRefs';
import { validateBlock, type StoredDataBlock } from '../dataBlocks/registry';
import { rational } from '../musicalTime';
import { parseProjectFile, projectFileText } from '../projects';
import { auditionObjectPlan, createSceneEvaluator } from './evaluateScene';
import {
  addLibraryObject,
  addToLibrary,
  aliasesOfSource,
  duplicateAsAlias,
  fitToSource,
  makeUnique,
  placeAlias,
  placeCopy,
  placeOrCopyObject,
  placeOrPromoteAlias,
  setAliasSource,
  sharedEditTargetId,
  uniqueObjectsOf,
} from './libraryOps';
import { SNAP_TO_PITCH_SET_ID } from './modifiers';
import {
  addModifier,
  duplicateObject,
  duplicateObjectLinked,
  setModifierRef,
  setMute,
  setTimeSpan,
  type OpEnv,
  type SceneOpResult,
} from './sceneOps';
import {
  collectionBlock,
  notesBlock,
  objectBlock,
  pitchSetBlock,
  sceneBlock,
  trackBlock,
} from './sceneTestHelpers';
import { isLibraryObject, libraryObjectsOf, objectDataOf } from './sceneTypes';
import { migrateTracks } from './trackMigration';
import { duplicateTrack } from './trackOps';

function makeEnv(): OpEnv {
  let n = 1;
  return {
    newId: () => `gen-${n++}`,
    now: '2026-11-29T12:00:00Z',
  };
}

function ok(result: SceneOpResult): { blocks: StoredDataBlock[]; created: string[] } {
  if (!result.ok) {
    throw new Error(`Expected ok SceneOpResult, got error: ${result.error}`);
  }
  return { blocks: result.blocks, created: result.created };
}

function eventMidicents(blocks: readonly StoredDataBlock[], sceneId: string): number[] {
  const evaluator = createSceneEvaluator();
  return evaluator
    .evaluate(blocks, sceneId)
    .plan.events.map((e) => Math.round(pitchToMidicents(e.pitch)));
}

function baseProject() {
  const notes = notesBlock('notes-1', [
    { at: 0, pitches: [6000] },
    { at: 2, pitches: [6400] },
  ]);
  const fillNotes = notesBlock('notes-fill', [{ at: 0, pitches: [7200] }]);
  const pitchSetA = pitchSetBlock('ps-a', [6100, 6500]);
  const pitchSetB = pitchSetBlock('ps-b', [6200, 6600]);
  const rh = trackBlock('rh', false, 'RH');
  const lh = trackBlock('lh', false, 'LH');
  const piano = collectionBlock('piano', ['rh', 'lh'], {}, 'Piano');
  const root = collectionBlock('root', ['piano'], {}, 'Root');
  const scene = sceneBlock('song', 'root', 'Song');
  return {
    sceneId: 'song',
    blocks: [
      notes,
      fillNotes,
      pitchSetA,
      pitchSetB,
      rh,
      lh,
      piano,
      root,
      scene,
    ] as StoredDataBlock[],
  };
}

describe('M5 Object Library & Linked Aliases (SCENARIOS.object-library.md)', () => {
  it('Scenario 1: editing the source modifier updates every alias (and shares evaluator cycle cache)', () => {
    const env = makeEnv();
    const { blocks: init, sceneId } = baseProject();
    const rLib = ok(
      addLibraryObject(init, env, {
        name: 'Verse Chords',
        primaryDataRef: { id: 'notes-1' },
        duration: rational(4),
      })
    );
    const libId = rLib.created[0];
    const rMod = ok(addModifier(rLib.blocks, env, libId, SNAP_TO_PITCH_SET_ID));
    const modId = rMod.created[0];
    const rMod2 = ok(setModifierRef(rMod.blocks, libId, modId, 'set', 'ps-a'));
    const rAliasA = ok(placeAlias(rMod2.blocks, env, libId, 'rh', rational(0)));
    const aliasAId = rAliasA.created[0];
    const rAliasB = ok(placeAlias(rAliasA.blocks, env, libId, 'rh', rational(4)));
    const aliasBId = rAliasB.created[0];

    expect(sharedEditTargetId(rAliasB.blocks, aliasAId)).toBe(libId);
    expect(aliasesOfSource(rAliasB.blocks, libId).map((b) => b.id)).toEqual([aliasAId, aliasBId]);

    // Both aliases snap to ps-a (6100, 6500) x 2 aliases, and share the modifier cycle cache (buildCycle runs once).
    let buildCalls = 0;
    const evaluator = createSceneEvaluator({
      buildCycle: (...args) => {
        buildCalls += 1;
        return auditionBlock(...args);
      },
    });
    const beforeEval = evaluator.evaluate(rAliasB.blocks, sceneId);
    expect(beforeEval.plan.events.map((e) => Math.round(pitchToMidicents(e.pitch)))).toEqual([
      6100, 6500, 6100, 6500,
    ]);
    expect(buildCalls).toBe(1);

    // Edit the source modifier (routed via sharedEditTargetId from Alias A) to snap to ps-b (6200, 6600).
    const rEdited = ok(
      setModifierRef(
        rAliasB.blocks,
        sharedEditTargetId(rAliasB.blocks, aliasAId),
        modId,
        'set',
        'ps-b'
      )
    );
    // 6000 -> 6200, 6400 -> 6200 (200c tie breaks down); both aliases update identically.
    expect(eventMidicents(rEdited.blocks, sceneId)).toEqual([6200, 6200, 6200, 6200]);
  });

  it('Scenario 2: trimming/muting Alias A leaves Alias B and source untouched; Fit to source restores Alias A', () => {
    const env = makeEnv();
    const { blocks: init, sceneId } = baseProject();
    const rLib = ok(
      addLibraryObject(init, env, {
        name: 'Verse Chords',
        primaryDataRef: { id: 'notes-1' },
        duration: rational(4),
      })
    );
    const libId = rLib.created[0];
    const rA = ok(placeAlias(rLib.blocks, env, libId, 'rh', rational(0)));
    const aliasAId = rA.created[0];
    const rB = ok(placeAlias(rA.blocks, env, libId, 'rh', rational(4)));
    const aliasBId = rB.created[0];

    // Trim Alias A to 2 quarters (only first note at q=0 plays) and verify Alias B stays 4 quarters.
    const rTrim = ok(setTimeSpan(rB.blocks, aliasAId, { duration: rational(2) }));
    expect(objectDataOf(rTrim.blocks.find((b) => b.id === aliasAId))?.timeSpan.duration).toEqual(
      rational(2)
    );
    expect(objectDataOf(rTrim.blocks.find((b) => b.id === aliasBId))?.timeSpan.duration).toEqual(
      rational(4)
    );
    expect(objectDataOf(rTrim.blocks.find((b) => b.id === libId))?.timeSpan.duration).toEqual(
      rational(4)
    );
    expect(eventMidicents(rTrim.blocks, sceneId)).toEqual([6000, 6000, 6400]);

    // Mute Alias A -> only Alias B sounds.
    const rMute = ok(setMute(rTrim.blocks, aliasAId, true));
    expect(eventMidicents(rMute.blocks, sceneId)).toEqual([6000, 6400]);

    // Fit to source restores Alias A to 4 quarters without changing Alias B.
    const rFit = ok(fitToSource(rTrim.blocks, aliasAId));
    expect(objectDataOf(rFit.blocks.find((b) => b.id === aliasAId))?.timeSpan.duration).toEqual(
      rational(4)
    );
    expect(eventMidicents(rFit.blocks, sceneId)).toEqual([6000, 6400, 6000, 6400]);
  });

  it('Scenario 3: Make Unique detaches Alias A so subsequent edits only change Alias A', () => {
    const env = makeEnv();
    const { blocks: init, sceneId } = baseProject();
    const rLib = ok(
      addLibraryObject(init, env, {
        name: 'Verse Chords',
        primaryDataRef: { id: 'notes-1' },
        duration: rational(4),
      })
    );
    const libId = rLib.created[0];
    const rA = ok(placeAlias(rLib.blocks, env, libId, 'rh', rational(0)));
    const aliasAId = rA.created[0];
    const rB = ok(placeAlias(rA.blocks, env, libId, 'rh', rational(4)));
    const aliasBId = rB.created[0];

    const rUnique = ok(makeUnique(rB.blocks, env, aliasAId));
    expect(objectDataOf(rUnique.blocks.find((b) => b.id === aliasAId))?.sourceObjectRef).toBeNull();
    expect(aliasesOfSource(rUnique.blocks, libId).map((b) => b.id)).toEqual([aliasBId]);

    // Add Snap modifier to Alias A only -> only Alias A changes pitches.
    const rMod = ok(addModifier(rUnique.blocks, env, aliasAId, SNAP_TO_PITCH_SET_ID));
    const rMod2 = ok(setModifierRef(rMod.blocks, aliasAId, rMod.created[0], 'set', 'ps-a'));
    expect(eventMidicents(rMod2.blocks, sceneId)).toEqual([6100, 6500, 6000, 6400]);
  });

  it('Scenario 4: deleting a Library Object with 2 aliases makes both unique and preserves timeline sound', () => {
    const env = makeEnv();
    const { blocks: init, sceneId } = baseProject();
    const rLib = ok(
      addLibraryObject(init, env, {
        name: 'Verse Chords',
        primaryDataRef: { id: 'notes-1' },
        duration: rational(4),
      })
    );
    const libId = rLib.created[0];
    const rMod = ok(addModifier(rLib.blocks, env, libId, SNAP_TO_PITCH_SET_ID));
    const rMod2 = ok(setModifierRef(rMod.blocks, libId, rMod.created[0], 'set', 'ps-a'));
    const rA = ok(placeAlias(rMod2.blocks, env, libId, 'rh', rational(0)));
    const rB = ok(placeAlias(rA.blocks, env, libId, 'rh', rational(4)));

    const before = eventMidicents(rB.blocks, sceneId);
    expect(before).toEqual([6100, 6500, 6100, 6500]);

    const deleted = deleteBlockFromProject({ dataBlocks: rB.blocks, instances: [] }, libId);
    expect(deleted.dataBlocks.find((b) => b.id === libId)).toBeUndefined();
    expect(eventMidicents(deleted.dataBlocks, sceneId)).toEqual(before);
  });

  it('Scenario 5: Alt-drag placeCopy creates an independent copy unaffected by source edits', () => {
    const env = makeEnv();
    const { blocks: init, sceneId } = baseProject();
    const rLib = ok(
      addLibraryObject(init, env, {
        name: 'Verse Chords',
        primaryDataRef: { id: 'notes-1' },
        duration: rational(4),
      })
    );
    const libId = rLib.created[0];
    const rCopy = ok(placeCopy(rLib.blocks, env, libId, 'lh', rational(0)));
    const copyId = rCopy.created[0];
    expect(objectDataOf(rCopy.blocks.find((b) => b.id === copyId))?.sourceObjectRef).toBeNull();
    expect(aliasesOfSource(rCopy.blocks, libId)).toHaveLength(0);

    // Editing source modifier does NOT affect the independent copy.
    const rMod = ok(addModifier(rCopy.blocks, env, libId, SNAP_TO_PITCH_SET_ID));
    const rMod2 = ok(setModifierRef(rMod.blocks, libId, rMod.created[0], 'set', 'ps-b'));
    expect(eventMidicents(rMod2.blocks, sceneId)).toEqual([6000, 6400]);
  });

  it('Scenario 6: duplicating an alias (duplicateObject, duplicateObjectLinked, duplicateTrack) produces another alias', () => {
    const env = makeEnv();
    const { blocks: init } = baseProject();
    const rLib = ok(
      addLibraryObject(init, env, {
        name: 'Verse Chords',
        primaryDataRef: { id: 'notes-1' },
        duration: rational(4),
      })
    );
    const libId = rLib.created[0];
    const rAlias = ok(placeAlias(rLib.blocks, env, libId, 'rh', rational(0)));
    const aliasId = rAlias.created[0];

    const rDup = ok(duplicateObject(rAlias.blocks, env, aliasId));
    expect(
      objectDataOf(rDup.blocks.find((b) => b.id === rDup.created[0]))?.sourceObjectRef
    ).toEqual({
      id: libId,
    });
    expect(rDup.created).toHaveLength(1); // Did NOT duplicate a packet block!

    const rDupLinked = ok(duplicateObjectLinked(rDup.blocks, env, aliasId));
    expect(
      objectDataOf(rDupLinked.blocks.find((b) => b.id === rDupLinked.created[0]))?.sourceObjectRef
    ).toEqual({ id: libId });

    const rDupTrack = ok(duplicateTrack(rDupLinked.blocks, env, 'rh'));
    expect(aliasesOfSource(rDupTrack.blocks, libId)).toHaveLength(6); // 3 on RH + 3 on copied RH
  });

  it('Scenario 7: save and reload preserves Library Objects and Aliases across migrateTracks & validation', () => {
    const env = makeEnv();
    const { blocks: init, sceneId } = baseProject();
    const rLib1 = ok(
      addLibraryObject(init, env, {
        name: 'Verse Chords',
        primaryDataRef: { id: 'notes-1' },
        duration: rational(4),
      })
    );
    const lib1Id = rLib1.created[0];
    const rLib2 = ok(
      addLibraryObject(rLib1.blocks, env, {
        name: 'Syncopated Fill',
        primaryDataRef: { id: 'notes-fill' },
        duration: rational(4),
      })
    );
    const lib2Id = rLib2.created[0];
    const rA = ok(placeAlias(rLib2.blocks, env, lib1Id, 'rh', rational(0)));
    const rB = ok(placeAlias(rA.blocks, env, lib1Id, 'rh', rational(4)));
    const beforePitches = eventMidicents(rB.blocks, sceneId);

    const text = projectFileText([
      {
        id: 'proj-1',
        name: 'Roundtrip',
        savedAt: '2026-11-29T12:00:00Z',
        entries: {},
        desk: rB.blocks,
      },
    ]);
    const parsed = parseProjectFile(text);
    expect(parsed).toHaveLength(1);
    const loadedBlocks = migrateTracks(parsed[0].desk ?? []);

    for (const block of loadedBlocks) {
      expect(validateBlock(block)).toBeNull();
    }
    expect(isLibraryObject(loadedBlocks, lib1Id)).toBe(true);
    expect(isLibraryObject(loadedBlocks, lib2Id)).toBe(true);
    expect(libraryObjectsOf(loadedBlocks).map((b) => b.id)).toEqual([lib1Id, lib2Id]);
    expect(aliasesOfSource(loadedBlocks, lib1Id)).toHaveLength(2);
    expect(eventMidicents(loadedBlocks, sceneId)).toEqual(beforePitches);
  });

  it('Scenario 8: a Library Object never sounds in Arranger playback, only when auditioned directly', () => {
    const env = makeEnv();
    const { blocks: init, sceneId } = baseProject();
    const rLib = ok(
      addLibraryObject(init, env, {
        name: 'Syncopated Fill',
        primaryDataRef: { id: 'notes-fill' },
        duration: rational(4),
      })
    );
    const libId = rLib.created[0];

    // Arranger evaluation produces zero events from unplaced Library Objects.
    expect(eventMidicents(rLib.blocks, sceneId)).toEqual([]);

    // Direct audition of the Library Object works and includes its modifiers.
    const rMod = ok(addModifier(rLib.blocks, env, libId, SNAP_TO_PITCH_SET_ID));
    const rMod2 = ok(setModifierRef(rMod.blocks, libId, rMod.created[0], 'set', 'ps-b'));
    const audition = auditionObjectPlan(rMod2.blocks, libId);
    expect(audition.ok).toBe(true);
    const pitches = audition.ok
      ? audition.plan.events.map((e) => Math.round(pitchToMidicents(e.pitch)))
      : [];
    // 7200 snaps to octave-equivalent 7400 (6200 + 1200) under ps-b.
    expect(pitches).toEqual([7400]);
  });

  it('Add to Library promotes a placed Object into a Library Object + first Alias, and setAliasSource hot-swaps', () => {
    const env = makeEnv();
    const { blocks: init, sceneId } = baseProject();
    const placed = objectBlock(
      'placed-1',
      { trackRef: { id: 'rh' }, primaryDataRef: { id: 'notes-1' }, start: 0, duration: 4 },
      'Main Motif'
    );
    const withPlaced = [...init, placed];
    const rPromote = ok(addToLibrary(withPlaced, env, 'placed-1'));
    const lib1Id = rPromote.created[0];

    expect(isLibraryObject(rPromote.blocks, lib1Id)).toBe(true);
    expect(objectDataOf(rPromote.blocks.find((b) => b.id === 'placed-1'))?.sourceObjectRef).toEqual(
      { id: lib1Id }
    );
    expect(eventMidicents(rPromote.blocks, sceneId)).toEqual([6000, 6400]);

    // Hot-swap Alias to a second Library Object.
    const rLib2 = ok(
      addLibraryObject(rPromote.blocks, env, {
        name: 'Fill',
        primaryDataRef: { id: 'notes-fill' },
        duration: rational(4),
      })
    );
    const lib2Id = rLib2.created[0];
    const rSwap = ok(setAliasSource(rLib2.blocks, 'placed-1', lib2Id));
    expect(eventMidicents(rSwap.blocks, sceneId)).toEqual([7200]);
  });

  it('auto-promotes placed Objects via placeOrPromoteAlias / duplicateAsAlias and deduplicates uniqueObjectsOf', () => {
    const env = makeEnv();
    const { blocks: init, sceneId } = baseProject();
    const placedA = objectBlock(
      'placed-a',
      { trackRef: { id: 'rh' }, primaryDataRef: { id: 'notes-1' }, start: 0, duration: 4 },
      'Riff A'
    );
    const placedB = objectBlock(
      'placed-b',
      { trackRef: { id: 'lh' }, primaryDataRef: { id: 'notes-fill' }, start: 0, duration: 4 },
      'Fill B'
    );
    const startBlocks = [...init, placedA, placedB];

    // Before promotion: 0 library objects, 2 unique objects.
    expect(libraryObjectsOf(startBlocks)).toHaveLength(0);
    expect(uniqueObjectsOf(startBlocks).map((b) => b.id)).toEqual(['placed-a', 'placed-b']);

    // Alt-drag copy of placedB creates an independent copy without promoting placedB.
    const rCopy = ok(placeOrCopyObject(startBlocks, env, 'placed-b', 'lh', rational(4)));
    expect(libraryObjectsOf(rCopy.blocks)).toHaveLength(0);
    expect(
      objectDataOf(rCopy.blocks.find((b) => b.id === 'placed-b'))?.sourceObjectRef ?? null
    ).toBeNull();
    expect(
      objectDataOf(rCopy.blocks.find((b) => b.id === rCopy.created[0]))?.sourceObjectRef
    ).toBeNull();

    // Dragging placedA onto track rh at q=8 auto-promotes placedA into a Library Object + 2 aliases.
    const rDrop = ok(placeOrPromoteAlias(startBlocks, env, 'placed-a', 'rh', rational(8)));
    const newAliasId = rDrop.created[0];
    const libId = rDrop.created[1];
    expect(isLibraryObject(rDrop.blocks, libId)).toBe(true);
    expect(aliasesOfSource(rDrop.blocks, libId).map((b) => b.id)).toEqual(['placed-a', newAliasId]);
    // Deduplicated uniqueObjectsOf lists the Library Object + placed-b (not the 2 aliases separately).
    expect(
      uniqueObjectsOf(rDrop.blocks)
        .map((b) => b.id)
        .sort()
    ).toEqual([libId, 'placed-b'].sort());

    // duplicateAsAlias on placedB promotes placedB and places a second alias right after q=4.
    const rDup = ok(duplicateAsAlias(rDrop.blocks, env, 'placed-b'));
    const dupAliasId = rDup.created[0];
    const dupLibId = rDup.created[1];
    expect(isLibraryObject(rDup.blocks, dupLibId)).toBe(true);
    expect(objectDataOf(rDup.blocks.find((b) => b.id === dupAliasId))?.timeSpan.start).toEqual(
      rational(4)
    );
    expect(aliasesOfSource(rDup.blocks, dupLibId).map((b) => b.id)).toEqual([
      'placed-b',
      dupAliasId,
    ]);
    // Sound intact: notes-1 x2 + notes-fill x2.
    expect(eventMidicents(rDup.blocks, sceneId)).toEqual([6000, 7200, 6400, 7200, 6000, 6400]);
  });
});

describe('one-level alias invariant (W-121)', () => {
  it('setAliasSource refuses a library Object that has aliases of its own', () => {
    const blocks = [
      objectBlock('libA', { trackRef: null, parentRef: null }),
      objectBlock('libB', { trackRef: null, parentRef: null }),
      objectBlock('al', { trackRef: { id: 'trk' }, sourceObjectRef: { id: 'libA' } }),
    ];
    const result = setAliasSource(blocks, 'libA', 'libB');
    expect(result.ok).toBe(false);
  });
});
