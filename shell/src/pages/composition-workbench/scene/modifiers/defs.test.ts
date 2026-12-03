import { describe, expect, it } from 'vitest';
import {
  edoPitch,
  monzoPitch,
  pitchFromMidicents,
  pitchToMidicents,
  type Pitch,
} from '../../../../lib/pitch-output/pitch';
import type { MusicalPerformancePlan } from '../../audio/types';
import { defaultAuditionContext } from '../../dataBlocks/auditionPlans';
import type { StoredDataBlock } from '../../dataBlocks/registry';
import type { DataPacket } from '../../model';
import { rational, rationalToNumber } from '../../musicalTime';
import { isNoteItem } from '../../notesEdits';
import {
  DEFAULT_TIME_SIGNATURE,
  readNotesProperties,
  withNotesProperties,
} from '../../notesProperties';
import { createSceneEvaluator, evaluateScene } from '../evaluateScene';
import {
  addModifier,
  applyAll,
  setModifierParam,
  type OpEnv,
  type SceneOpResult,
} from '../sceneOps';
import {
  claveBlock,
  collectionBlock,
  modifierOf,
  notesBlock,
  objectBlock,
  pitchSetBlock,
  replaceBlock,
  sceneBlock,
} from '../sceneTestHelpers';
import { objectDataOf, type ModifierInstance } from '../sceneTypes';
import {
  HARMONIZE_ID,
  INVERT_ID,
  REVERSE_ID,
  ROTATE_ID,
  SCALE_TIME_ID,
  SNAP_TO_PITCH_SET_ID,
  TRANSPOSE_ID,
  getModifierDef,
  runModifierStack,
  type ModifierRunResult,
  type StackResult,
} from './index';

const C_MAJOR = pitchSetBlock('cmaj', [6000, 6200, 6400, 6500, 6700, 6900, 7100], 'C major');

function env(): OpEnv {
  let n = 0;
  return { newId: () => `id-${(n += 1)}`, now: '2026-12-03T00:00:00Z' };
}

function mustOk(result: SceneOpResult): StoredDataBlock[] {
  if (!result.ok) {
    throw new Error(result.error);
  }
  return result.blocks;
}

function mustPacket(result: ModifierRunResult): DataPacket {
  if (!result.ok) {
    throw new Error(result.problem);
  }
  return result.packet;
}

function mustStackPacket(result: StackResult): DataPacket {
  if (!result.ok) {
    throw new Error(JSON.stringify(result.problems));
  }
  return result.packet;
}

function world(
  primaryId: string,
  modifiers: ModifierInstance[],
  extra: StoredDataBlock[],
  duration = 4
): StoredDataBlock[] {
  return [
    C_MAJOR,
    ...extra,
    objectBlock('o', { primaryDataRef: { id: primaryId }, modifiers, duration }, 'Lead'),
    collectionBlock('root', ['o']),
    sceneBlock('scene', 'root'),
  ];
}

const sounded = (plan: MusicalPerformancePlan) =>
  plan.events.map((event) => ({
    at: rationalToNumber(event.at.quarterNotes),
    dur: rationalToNumber(event.duration.quarterNotes),
    mc: pitchToMidicents(event.pitch),
    pitch: event.pitch,
  }));

function packetOf(block: StoredDataBlock): DataPacket {
  if (block.payload.kind !== 'packet') {
    throw new Error('Expected packet block');
  }
  return block.payload.packet;
}

function runSingle(
  id: string,
  input: DataPacket,
  params?: Record<string, unknown>,
  instanceId = 'mod-1'
): ModifierRunResult {
  const def = getModifierDef(id);
  if (!def) {
    throw new Error(`Missing modifier ${id}`);
  }
  return def.run(
    input,
    { ...def.defaults(), ...params },
    {},
    { pulseUnit: defaultAuditionContext.pulseUnit, instanceId }
  );
}

function noteSummary(packet: DataPacket): { at: number; dur: number; mcs: number[] }[] {
  return packet.items.filter(isNoteItem).map((item) => ({
    at: rationalToNumber(item.value.onset.quarterNotes),
    dur: rationalToNumber(item.value.duration.quarterNotes),
    mcs: item.value.pitches.map(pitchToMidicents),
  }));
}

function notePitches(packet: DataPacket): Pitch[][] {
  return packet.items.filter(isNoteItem).map((item) => item.value.pitches);
}

describe('contrapuntal modifiers: defaults, validation, empty input & provenance', () => {
  const CONTRAPUNTAL_IDS = [TRANSPOSE_ID, INVERT_ID, SCALE_TIME_ID, ROTATE_ID, REVERSE_ID] as const;

  it('exposes neutral defaults on Transpose, Scale Time, and Rotate', () => {
    expect(getModifierDef(TRANSPOSE_ID)?.defaults()).toEqual({
      unit: 'edo',
      steps: 0,
      edo: 12,
      cents: 0,
      ratio: '1/1',
    });
    expect(getModifierDef(INVERT_ID)?.defaults()).toEqual({
      mode: 'on-key',
      useAxis: false,
      axisMidicents: 6000,
    });
    expect(getModifierDef(SCALE_TIME_ID)?.defaults()).toEqual({
      factor: '1',
      mode: 'whole',
    });
    expect(getModifierDef(ROTATE_ID)?.defaults()).toEqual({
      mode: 'time',
      amount: 0,
      stepQuarters: 0.25,
    });
    expect(getModifierDef(REVERSE_ID)?.defaults()).toEqual({
      mode: 'time',
    });

    const source = notesBlock('src', [
      { at: 0, pitches: [edoPitch(19, 3)], length: 1 },
      { at: 1.5, pitches: [monzoPitch({ 3: 1, 2: -1 })], length: 0.5 },
    ]);
    for (const id of [TRANSPOSE_ID, SCALE_TIME_ID, ROTATE_ID]) {
      const out = mustPacket(runSingle(id, packetOf(source)));
      expect(notePitches(out)).toEqual(notePitches(packetOf(source)));
      expect(noteSummary(out)).toEqual(noteSummary(packetOf(source)));
      expect(out.frame?.extent).toBe(4);
    }
  });

  it('validates parameter bounds and accepts setModifierParam for every key in defaults()', () => {
    const transpose = getModifierDef(TRANSPOSE_ID);
    const invert = getModifierDef(INVERT_ID);
    const scaleTime = getModifierDef(SCALE_TIME_ID);
    const rotate = getModifierDef(ROTATE_ID);
    const reverse = getModifierDef(REVERSE_ID);
    if (!transpose || !invert || !scaleTime || !rotate || !reverse) {
      throw new Error('Missing contrapuntal modifier definitions');
    }

    const trBase = transpose.defaults();
    expect(transpose.validateParams(trBase)).toBeNull();
    expect(transpose.validateParams({ ...trBase, unit: 'semitones' })).not.toBeNull();
    expect(transpose.validateParams({ ...trBase, edo: 0 })).not.toBeNull();
    expect(transpose.validateParams({ ...trBase, edo: 1201 })).not.toBeNull();
    expect(transpose.validateParams({ ...trBase, edo: 12.5 })).not.toBeNull();
    expect(transpose.validateParams({ ...trBase, steps: -1201 })).not.toBeNull();
    expect(transpose.validateParams({ ...trBase, steps: 1201 })).not.toBeNull();
    expect(transpose.validateParams({ ...trBase, cents: -12001 })).not.toBeNull();
    expect(transpose.validateParams({ ...trBase, cents: 12001 })).not.toBeNull();
    expect(transpose.validateParams({ ...trBase, ratio: ' 5 : 4 ' })).toBeNull();
    expect(transpose.validateParams({ ...trBase, ratio: '0/1' })).not.toBeNull();
    expect(transpose.validateParams({ ...trBase, ratio: '3/0' })).not.toBeNull();
    expect(transpose.validateParams({ ...trBase, ratio: '1000001/1' })).not.toBeNull();
    expect(transpose.validateParams({ ...trBase, ratio: 'bad' })).not.toBeNull();

    expect(invert.validateParams(invert.defaults())).toBeNull();
    expect(invert.validateParams({ ...invert.defaults(), mode: 'mirror' })).not.toBeNull();
    expect(invert.validateParams({ ...invert.defaults(), useAxis: 'yes' })).not.toBeNull();
    expect(invert.validateParams({ ...invert.defaults(), axisMidicents: -1 })).not.toBeNull();
    expect(invert.validateParams({ ...invert.defaults(), axisMidicents: 12701 })).not.toBeNull();

    expect(scaleTime.validateParams(scaleTime.defaults())).toBeNull();
    expect(scaleTime.validateParams({ factor: '3/2', mode: 'individual' })).toBeNull();
    expect(scaleTime.validateParams({ factor: 2, mode: 'whole' })).toBeNull();
    expect(scaleTime.validateParams({ factor: '0', mode: 'whole' })).not.toBeNull();
    expect(scaleTime.validateParams({ factor: '-2', mode: 'whole' })).not.toBeNull();
    expect(scaleTime.validateParams({ factor: '99999', mode: 'whole' })).not.toBeNull();
    expect(scaleTime.validateParams({ factor: '2', mode: 'stretch' })).not.toBeNull();

    expect(rotate.validateParams(rotate.defaults())).toBeNull();
    expect(rotate.validateParams({ ...rotate.defaults(), mode: 'pitch' })).not.toBeNull();
    expect(rotate.validateParams({ ...rotate.defaults(), amount: 4097 })).not.toBeNull();
    expect(rotate.validateParams({ ...rotate.defaults(), amount: -4097 })).not.toBeNull();
    expect(rotate.validateParams({ ...rotate.defaults(), amount: 0.5 })).not.toBeNull();
    expect(rotate.validateParams({ ...rotate.defaults(), stepQuarters: 1 / 256 })).not.toBeNull();
    expect(rotate.validateParams({ ...rotate.defaults(), stepQuarters: 65 })).not.toBeNull();

    expect(reverse.validateParams(reverse.defaults())).toBeNull();
    expect(reverse.validateParams({ mode: 'order' })).toBeNull();
    expect(reverse.validateParams({ mode: 'pitch' })).not.toBeNull();

    const validUpdates: Record<string, Record<string, unknown>> = {
      [TRANSPOSE_ID]: { unit: 'ratio', steps: 5, edo: 19, cents: 386.314, ratio: '3/2' },
      [INVERT_ID]: { mode: 'negative', useAxis: true, axisMidicents: 6400 },
      [SCALE_TIME_ID]: { factor: '3/2', mode: 'individual' },
      [ROTATE_ID]: { mode: 'values', amount: 2, stepQuarters: 0.5 },
      [REVERSE_ID]: { mode: 'order' },
    };
    const notes = notesBlock('n', [{ at: 0, pitches: [6000] }]);
    let blocks = world('n', [], [notes]);
    const opEnv = env();
    for (const id of CONTRAPUNTAL_IDS) {
      blocks = mustOk(addModifier(blocks, opEnv, 'o', id));
      const mods = objectDataOf(blocks.find((b) => b.id === 'o'))?.modifiers ?? [];
      const added = mods[mods.length - 1];
      for (const [key, value] of Object.entries(validUpdates[id])) {
        blocks = mustOk(setModifierParam(blocks, 'o', added.id, key, value));
      }
    }
  });

  it('passes empty Notes blocks through cleanly for all 5 modifiers and rejects non-Notes packets', () => {
    const empty = packetOf(notesBlock('empty', []));
    const rhythm = packetOf(claveBlock());

    for (const id of CONTRAPUNTAL_IDS) {
      expect(runSingle(id, empty)).toEqual({ ok: true, packet: empty });
      expect(runSingle(id, rhythm)).toEqual({ ok: false, problem: 'Expected Notes events.' });
    }

    const emptyWithProps = withNotesProperties(empty, {
      length: rational(4),
      start: rational(0),
      loopOn: false,
      loopStart: rational(0),
      loopEnd: rational(4),
      timeSignature: DEFAULT_TIME_SIGNATURE,
    });
    const scaledEmpty = mustPacket(
      runSingle(SCALE_TIME_ID, emptyWithProps, { factor: '2', mode: 'whole' })
    );
    expect(scaledEmpty.items).toHaveLength(0);
    expect(scaledEmpty.frame?.extent).toBe(8);
    expect(readNotesProperties(scaledEmpty).length).toEqual(rational(8));
  });

  it('appends provenance entries preserving prior steps across stacked contrapuntal modifiers', () => {
    const notes = notesBlock('n', [
      { at: 0, pitches: [6000], length: 1 },
      { at: 1, pitches: [6400], length: 1 },
    ]);
    const stack: ModifierInstance[] = [
      modifierOf('m-tr', TRANSPOSE_ID, {}, { unit: 'edo', edo: 12, steps: 2 }),
      modifierOf('m-rev', REVERSE_ID, {}, { mode: 'order' }),
    ];
    const out = mustStackPacket(
      runModifierStack(notes, stack, new Map([[notes.id, notes]]), defaultAuditionContext)
    );
    const items = out.items.filter(isNoteItem);
    expect(items).toHaveLength(2);
    for (const item of items) {
      expect(item.provenance.map((p) => [p.sourceNodeInstance, p.transformation])).toEqual([
        ['m-tr', TRANSPOSE_ID],
        ['m-rev', REVERSE_ID],
      ]);
      expect(item.provenance[0].sourceItemIds).toHaveLength(1);
      expect(item.provenance[1].sourceItemIds).toHaveLength(1);
    }
  });
});

describe('scenarios 1–3: stack order divergence', () => {
  it('scenarios 1 & 2: Transpose (+100c) -> Snap diverges from Snap -> Transpose', () => {
    const src = notesBlock('src', [
      { at: 0, pitches: [6000], length: 1 },
      { at: 1, pitches: [6400], length: 1 },
    ]);
    const transpose100 = modifierOf('tr', TRANSPOSE_ID, {}, { unit: 'cents', cents: 100 });
    const snapCMaj = modifierOf('sn', SNAP_TO_PITCH_SET_ID, { set: 'cmaj' });

    const transposeThenSnap = evaluateScene(
      world('src', [transpose100, snapCMaj], [src]),
      'scene'
    ).plan;
    const snapThenTranspose = evaluateScene(
      world('src', [snapCMaj, transpose100], [src]),
      'scene'
    ).plan;

    expect(sounded(transposeThenSnap).map((e) => e.mc)).toEqual([6000, 6500]);
    expect(sounded(snapThenTranspose).map((e) => e.mc)).toEqual([6100, 6500]);
  });

  it('scenario 3: Invert -> Harmonize diverges from Harmonize -> Invert', () => {
    const src = notesBlock('src', [{ at: 0, pitches: [6400], length: 1 }]);
    const invert6000 = modifierOf(
      'inv',
      INVERT_ID,
      {},
      { mode: 'on-key', useAxis: true, axisMidicents: 6000 }
    );
    const harmonizeThird = modifierOf(
      'harm',
      HARMONIZE_ID,
      { set: 'cmaj' },
      { voices: 2, step: 2, repeat: true, period: 1200 }
    );

    const invertThenHarmonize = evaluateScene(
      world('src', [invert6000, harmonizeThird], [src]),
      'scene'
    ).plan;
    const harmonizeThenInvert = evaluateScene(
      world('src', [harmonizeThird, invert6000], [src]),
      'scene'
    ).plan;

    const mcsA = sounded(invertThenHarmonize)
      .map((e) => e.mc)
      .sort((a, b) => a - b);
    const mcsB = sounded(harmonizeThenInvert)
      .map((e) => e.mc)
      .sort((a, b) => a - b);

    // Invert first: 6400 -> 5600, harmonized in C major (+2 scale steps above nearest G3=5500 -> B3=5900).
    // Harmonize first: 6400 -> [6400, 6700], then reflected around 6000 -> [5300, 5600].
    expect(mcsA).toEqual([5600, 5900]);
    expect(mcsB).toEqual([5300, 5600]);
  });
});

describe('scenario 4: Transpose units & exact Pitch kind preservation', () => {
  it('preserves exact MonzoPitch and EdoPitch kinds and supports fractional cents', () => {
    const jiSrc = packetOf(notesBlock('ji', [{ at: 0, pitches: [monzoPitch({})], length: 1 }]));
    const jiPacket = mustPacket(runSingle(TRANSPOSE_ID, jiSrc, { unit: 'ratio', ratio: '3/2' }));
    const [[jiShifted]] = notePitches(jiPacket);
    expect(jiShifted).toEqual({ kind: 'monzo', monzo: { 2: -1, 3: 1 } });
    expect(pitchToMidicents(jiShifted)).toBeCloseTo(6701.955, 3);

    const edoSrc = packetOf(
      notesBlock('edo19', [{ at: 0, pitches: [edoPitch(19, 3)], length: 1 }])
    );
    const edoStepPacket = mustPacket(
      runSingle(TRANSPOSE_ID, edoSrc, { unit: 'edo', edo: 19, steps: 11 })
    );
    expect(notePitches(edoStepPacket)).toEqual([[{ kind: 'edo', edo: 19, step: 14 }]]);

    const edoOctUp = mustPacket(runSingle(TRANSPOSE_ID, edoSrc, { unit: 'ratio', ratio: '2/1' }));
    expect(notePitches(edoOctUp)).toEqual([[{ kind: 'edo', edo: 19, step: 22 }]]);

    const edoUnison = mustPacket(runSingle(TRANSPOSE_ID, edoSrc, { unit: 'ratio', ratio: '1/1' }));
    expect(notePitches(edoUnison)).toEqual([[{ kind: 'edo', edo: 19, step: 3 }]]);

    const centsSrc = packetOf(
      notesBlock('cents', [{ at: 0, pitches: [pitchFromMidicents(6000)], length: 1 }])
    );
    const centsPacket = mustPacket(
      runSingle(TRANSPOSE_ID, centsSrc, { unit: 'cents', cents: 386.314 })
    );
    const [[centsShifted]] = notePitches(centsPacket);
    expect(pitchToMidicents(centsShifted)).toBeCloseTo(6386.314, 6);
  });

  it('refuses cleanly when transposing below 0 or above 12700 midicents', () => {
    const src = packetOf(notesBlock('mid', [{ at: 0, pitches: [6000], length: 1 }]));
    const tooLow = runSingle(TRANSPOSE_ID, src, { unit: 'cents', cents: -6100 });
    const tooHigh = runSingle(TRANSPOSE_ID, src, { unit: 'cents', cents: 6800 });
    expect(tooLow).toEqual({
      ok: false,
      problem: 'Transposing would move a note off the keyboard (0 to 12700 cents).',
    });
    expect(tooHigh).toEqual({
      ok: false,
      problem: 'Transposing would move a note off the keyboard (0 to 12700 cents).',
    });
  });
});

describe('scenario 5: Rotate all 3 modes & deterministic wrap/slot IDs', () => {
  const phrase = packetOf(
    notesBlock('phrase', [
      { at: 0, pitches: [6000], length: 1 },
      { at: 1, pitches: [6200], length: 2 },
      { at: 3, pitches: [6400], length: 0.5 },
    ])
  );

  it('rotates pitch payloads across fixed rhythm in values mode and mints deterministic IDs', () => {
    const out = mustPacket(runSingle(ROTATE_ID, phrase, { mode: 'values', amount: 1 }));
    expect(noteSummary(out)).toEqual([
      { at: 0, dur: 1, mcs: [6400] },
      { at: 1, dur: 2, mcs: [6000] },
      { at: 3, dur: 0.5, mcs: [6200] },
    ]);

    const chordPhrase = packetOf(
      notesBlock('chords', [
        { at: 0, pitches: [6000, 6400], length: 1 },
        { at: 1, pitches: [6700], length: 1 },
      ])
    );
    const runA = mustPacket(
      runSingle(ROTATE_ID, chordPhrase, { mode: 'values', amount: 1 }, 'rot-inst')
    );
    const runB = mustPacket(
      runSingle(ROTATE_ID, chordPhrase, { mode: 'values', amount: 1 }, 'rot-inst')
    );
    expect(runA.items.map((i) => i.id)).toEqual(runB.items.map((i) => i.id));
  });

  it('rotates durations across fixed pitches in durations mode', () => {
    const out = mustPacket(runSingle(ROTATE_ID, phrase, { mode: 'durations', amount: 1 }));
    const summary = noteSummary(out);
    expect(summary.map((n) => n.mcs)).toEqual([[6000], [6200], [6400]]);
    expect(summary.map((n) => n.dur)).toEqual([0.5, 1, 2]);
  });

  it('rotates in time along stepQuarters and splits a note wrapping across 4Q', () => {
    const out = mustPacket(
      runSingle(ROTATE_ID, phrase, { mode: 'time', amount: 1, stepQuarters: 1 })
    );
    const sorted = [...noteSummary(out)].sort((a, b) => a.at - b.at);
    expect(sorted).toEqual([
      { at: 0, dur: 0.5, mcs: [6400] },
      { at: 1, dur: 1, mcs: [6000] },
      { at: 2, dur: 2, mcs: [6200] },
    ]);

    const wrapping = packetOf(
      notesBlock('wrap', [
        { at: 0, pitches: [6400], length: 0.5 },
        { at: 2.5, pitches: [6000], length: 1 },
      ])
    );
    const wrapOriginId = wrapping.items[1].id;
    const splitOut = mustPacket(
      runSingle(ROTATE_ID, wrapping, { mode: 'time', amount: 1, stepQuarters: 1 })
    );
    const pieces = [...noteSummary(splitOut)].sort((a, b) => a.at - b.at);
    expect(pieces).toEqual([
      { at: 0, dur: 0.5, mcs: [6000] },
      { at: 1, dur: 0.5, mcs: [6400] },
      { at: 3.5, dur: 0.5, mcs: [6000] },
    ]);
    const splitItems = splitOut.items.filter((item) => item.id.startsWith(wrapOriginId));
    expect(splitItems).toHaveLength(2);
    for (const piece of splitItems) {
      expect(piece.provenance.at(-1)?.sourceItemIds).toEqual([wrapOriginId]);
    }
  });
});

describe('scenario 6: Reverse both modes', () => {
  const motif = packetOf(
    notesBlock('motif', [
      { at: 0, pitches: [6000], length: 0.5 },
      { at: 1, pitches: [6700], length: 2 },
    ])
  );

  it('reverses in time across the 4Q frame vs reversing note order', () => {
    const inTime = mustPacket(runSingle(REVERSE_ID, motif, { mode: 'time' }));
    const inOrder = mustPacket(runSingle(REVERSE_ID, motif, { mode: 'order' }));

    const timeSorted = [...noteSummary(inTime)].sort((a, b) => a.at - b.at);
    const orderSorted = [...noteSummary(inOrder)].sort((a, b) => a.at - b.at);
    expect(timeSorted).toEqual([
      { at: 1, dur: 2, mcs: [6700] },
      { at: 3.5, dur: 0.5, mcs: [6000] },
    ]);
    expect(orderSorted).toEqual([
      { at: 0, dur: 0.5, mcs: [6700] },
      { at: 1, dur: 2, mcs: [6000] },
    ]);
  });
});

describe('scenario 7: Invert all 3 modes', () => {
  it('supports on-key (auto midpoint vs fixed axis), between, and negative on a 19-EDO triad', () => {
    const dyad = packetOf(
      notesBlock('dyad', [
        { at: 0, pitches: [6000], length: 1 },
        { at: 1, pitches: [6400], length: 1 },
      ])
    );

    const autoMid = mustPacket(
      runSingle(INVERT_ID, dyad, { mode: 'on-key', useAxis: false, axisMidicents: 6000 })
    );
    const fixedAxis = mustPacket(
      runSingle(INVERT_ID, dyad, { mode: 'on-key', useAxis: true, axisMidicents: 6000 })
    );
    const betweenAxis = mustPacket(
      runSingle(INVERT_ID, dyad, { mode: 'between', useAxis: true, axisMidicents: 6000 })
    );

    expect(noteSummary(autoMid).map((n) => n.mcs)).toEqual([[6400], [6000]]);
    expect(noteSummary(fixedAxis).map((n) => n.mcs)).toEqual([[6000], [5600]]);
    expect(noteSummary(betweenAxis).map((n) => n.mcs)).toEqual([[6100], [5700]]);

    const triad19 = packetOf(
      notesBlock('triad19', [
        { at: 0, pitches: [edoPitch(19, 0), edoPitch(19, 6), edoPitch(19, 11)], length: 1 },
      ])
    );
    const neg19 = mustPacket(
      runSingle(INVERT_ID, triad19, { mode: 'negative', useAxis: false, axisMidicents: 6000 })
    );
    const [chord] = notePitches(neg19);
    const sorted = [...chord].sort((a, b) => pitchToMidicents(a) - pitchToMidicents(b));
    expect(sorted).toEqual([edoPitch(19, 0), edoPitch(19, 5), edoPitch(19, 11)]);
  });
});

describe('scenario 8: Scale Time 1A cycle length, linked-clip canon & Apply All', () => {
  it('scales cycleLengthQ in whole mode while individual mode keeps 4Q', () => {
    const loop4Q = notesBlock('loop4', [
      { at: 0, pitches: [6000], length: 1 },
      { at: 1, pitches: [6700], length: 1 },
    ]);
    const evaluator = createSceneEvaluator();

    const wholeEval = evaluator.evaluate(
      world(
        'loop4',
        [modifierOf('st', SCALE_TIME_ID, {}, { factor: '1/2', mode: 'whole' })],
        [loop4Q],
        4
      ),
      'scene'
    );
    expect(wholeEval.objects.o.cycleLengthQ).toBe(2);
    expect(sounded(wholeEval.plan).map((e) => [e.at, e.dur, e.mc])).toEqual([
      [0, 0.5, 6000],
      [0.5, 0.5, 6700],
      [2, 0.5, 6000],
      [2.5, 0.5, 6700],
    ]);

    const individualEval = evaluator.evaluate(
      world(
        'loop4',
        [modifierOf('st', SCALE_TIME_ID, {}, { factor: '1/2', mode: 'individual' })],
        [loop4Q],
        4
      ),
      'scene'
    );
    expect(individualEval.objects.o.cycleLengthQ).toBe(4);
    expect(sounded(individualEval.plan).map((e) => [e.at, e.dur, e.mc])).toEqual([
      [0, 0.5, 6000],
      [1, 0.5, 6700],
    ]);
  });

  it('updates a linked-clip canon live on source edits and bakes 8Q on Apply All', () => {
    const rawTheme = notesBlock(
      'theme',
      [
        { at: 0, pitches: [6000], length: 1 },
        { at: 1, pitches: [6700], length: 1 },
      ],
      'Subject'
    );
    const themeBlock: StoredDataBlock = {
      ...rawTheme,
      payload: {
        kind: 'packet',
        packet: withNotesProperties(rawTheme.payload.packet, {
          length: rational(4),
          start: rational(0),
          loopOn: false,
          loopStart: rational(0),
          loopEnd: rational(4),
          timeSignature: DEFAULT_TIME_SIGNATURE,
        }),
      },
    };

    const clipA = objectBlock(
      'clipA',
      { primaryDataRef: { id: 'theme' }, modifiers: [], duration: 4 },
      'Dux'
    );
    const clipB = objectBlock(
      'clipB',
      {
        primaryDataRef: { id: 'theme' },
        modifiers: [
          modifierOf('aug', SCALE_TIME_ID, {}, { factor: '2', mode: 'whole' }),
          modifierOf('fifth', TRANSPOSE_ID, {}, { unit: 'edo', edo: 12, steps: 7 }),
        ],
        duration: 8,
      },
      'Comes'
    );

    const blocks: StoredDataBlock[] = [
      themeBlock,
      clipA,
      clipB,
      collectionBlock('root', ['clipA', 'clipB']),
      sceneBlock('scene', 'root'),
    ];

    const evaluator = createSceneEvaluator();
    const initial = evaluator.evaluate(blocks, 'scene');
    expect(initial.objects.clipA.cycleLengthQ).toBe(4);
    expect(initial.objects.clipB.cycleLengthQ).toBe(8);

    const editedRaw = notesBlock(
      'theme',
      [
        { at: 0, pitches: [6000], length: 1 },
        { at: 1, pitches: [6400], length: 1 },
      ],
      'Subject'
    );
    const editedTheme: StoredDataBlock = {
      ...editedRaw,
      payload: {
        kind: 'packet',
        packet: withNotesProperties(editedRaw.payload.packet, {
          length: rational(4),
          start: rational(0),
          loopOn: false,
          loopStart: rational(0),
          loopEnd: rational(4),
          timeSignature: DEFAULT_TIME_SIGNATURE,
        }),
      },
    };
    const updatedBlocks = replaceBlock(blocks, editedTheme);
    const liveUpdated = evaluator.evaluate(updatedBlocks, 'scene');
    const comesEvents = liveUpdated.plan.events
      .filter((e) => e.id.includes('clipB'))
      .map((e) => [rationalToNumber(e.at.quarterNotes), pitchToMidicents(e.pitch)]);
    expect(comesEvents).toEqual([
      [0, 6700],
      [2, 7100],
    ]);

    const appliedBlocks = mustOk(applyAll(updatedBlocks, env(), 'clipB'));
    const nextClipA = objectDataOf(appliedBlocks.find((b) => b.id === 'clipA'));
    const nextClipB = objectDataOf(appliedBlocks.find((b) => b.id === 'clipB'));
    expect(nextClipA?.primaryDataRef?.id).toBe('theme');
    expect(nextClipB?.modifiers).toEqual([]);
    expect(nextClipB?.primaryDataRef?.id).not.toBe('theme');

    const bakedBlock = appliedBlocks.find((b) => b.id === nextClipB?.primaryDataRef?.id);
    expect(bakedBlock?.name).toBe('Subject (applied)');
    if (!bakedBlock || bakedBlock.payload.kind !== 'packet') {
      throw new Error('Expected baked packet block');
    }
    expect(bakedBlock.payload.packet.frame?.extent).toBe(8);
    expect(readNotesProperties(bakedBlock.payload.packet).length).toEqual(rational(8));

    const origTheme = appliedBlocks.find((b) => b.id === 'theme');
    if (!origTheme || origTheme.payload.kind !== 'packet') {
      throw new Error('Expected original theme packet block');
    }
    expect(readNotesProperties(origTheme.payload.packet).length).toEqual(rational(4));
  });
});
