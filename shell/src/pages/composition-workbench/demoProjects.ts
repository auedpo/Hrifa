import type { Monzo } from '../../lib/harmonic-field/types';
import { edoPitch, monzoPitch, pitchToMidicents, type Pitch } from '../../lib/pitch-output/pitch';
import { createInsertFxSlot, type SynthPatch } from './audio/audioSchema';
import {
  STORAGE_KEY as settingsStorageKey,
  defaultCompositionSettings,
  defaultProjectPitchSet,
} from './compositionSettings';
import {
  DATA_BLOCK_SCHEMA_VERSION,
  type PacketBlock,
  type RecordBlock,
  type StoredDataBlock,
} from './dataBlocks/registry';
import { blankFrame } from './dataBlocks/types/blank';
import { NOTES_TYPE_ID } from './dataBlocks/types/notes';
import { PITCH_SET_TYPE_ID } from './dataBlocks/types/pitchSet';
import type { ProjectRecord } from './deskStore';
import type { NoteEventValue } from './melodicization';
import type { DataItem, DataPacket } from './model';
import { musicalDuration, musicalPosition, rational } from './musicalTime';
import { DEFAULT_TIME_SIGNATURE, withNotesProperties } from './notesProperties';
import {
  COLLECTION_TYPE_ID,
  OBJECT_TYPE_ID,
  SCENE_TYPE_ID,
  TRACK_TYPE_ID,
  blankObjectData,
  type CollectionData,
  type ObjectData,
  type ReturnBusData,
  type SceneData,
  type TrackData,
} from './scene/sceneTypes';

/** Returns written the old way; opening the project turns them into return tracks (W-134). */
type DemoSceneData = SceneData & { returnBuses?: ReturnBusData[] };

export interface DemoProjectMeta {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly defaultSceneSession?: {
    activeSceneId: string;
    selectedId: string | null;
  };
  build(now?: Date): ProjectRecord;
}

interface DemoNoteSpec {
  onset: number;
  duration: number;
  pitches: Pitch[];
  velocity?: number;
}

function makeNotesBlock(
  id: string,
  name: string,
  createdAt: string,
  lengthQuarters: number,
  specs: readonly DemoNoteSpec[]
): PacketBlock {
  const length = rational(lengthQuarters);
  const items: DataItem<NoteEventValue>[] = specs.map((spec, index) => {
    const nextOnset = specs[index + 1]?.onset ?? lengthQuarters;
    const interOnset = Math.max(1 / 16, nextOnset - spec.onset);
    return {
      id: `${id}:note:${index}`,
      value: {
        onset: musicalPosition(Math.round(spec.onset * 4), 4),
        interOnset: musicalDuration(Math.round(interOnset * 4), 4),
        duration: musicalDuration(Math.round(spec.duration * 4), 4),
        pitches: spec.pitches,
        velocity: spec.velocity ?? 0.8,
      },
      provenance: [],
    };
  });
  const base: DataPacket = {
    kind: 'events',
    domain: 'note',
    items,
    warnings: [],
    frame: blankFrame(length),
  };
  return {
    schemaVersion: DATA_BLOCK_SCHEMA_VERSION,
    id,
    typeId: NOTES_TYPE_ID,
    name,
    createdAt,
    payload: {
      kind: 'packet',
      packet: withNotesProperties(base, {
        length,
        start: rational(0),
        loopOn: true,
        loopStart: rational(0),
        loopEnd: length,
        timeSignature: DEFAULT_TIME_SIGNATURE,
      }),
    },
  };
}

function makePitchSetBlock(
  id: string,
  name: string,
  createdAt: string,
  pitches: readonly Pitch[]
): PacketBlock {
  const items: DataItem<number>[] = pitches.map((pitch, index) => ({
    id: `${id}:pc:${index}`,
    value: pitchToMidicents(pitch),
    provenance: [],
  }));
  return {
    schemaVersion: DATA_BLOCK_SCHEMA_VERSION,
    id,
    typeId: PITCH_SET_TYPE_ID,
    name,
    createdAt,
    payload: {
      kind: 'packet',
      packet: {
        kind: 'list',
        domain: 'pitch',
        encoding: 'midicent',
        items,
        warnings: [],
      },
    },
  };
}

function buildSagittalDemo(now = new Date()): ProjectRecord {
  const createdAt = now.toISOString();
  const edo31Steps = [0, 5, 10, 13, 18, 23, 28, 31];
  const edo31Notes: DemoNoteSpec[] = [
    ...edo31Steps.map((step, i) => ({
      onset: i,
      duration: 1,
      pitches: [edoPitch(31, step)],
    })),
    // Meantone major triad + septimal 7th (C, E, G, Bv = steps 0, 10, 18, 25)
    {
      onset: 8,
      duration: 4,
      pitches: [edoPitch(31, 0), edoPitch(31, 10), edoPitch(31, 18), edoPitch(31, 25)],
    },
  ];

  // 22-EDO superpythagorean: scale & down-major triad (0, 7, 13) + chromatic steps
  const edo22Steps = [0, 1, 2, 3, 4, 7, 9, 13, 17, 22];
  const edo22Notes: DemoNoteSpec[] = [
    ...edo22Steps.map((step, i) => ({
      onset: i,
      duration: 1,
      pitches: [edoPitch(22, step)],
    })),
    {
      onset: 10,
      duration: 2,
      pitches: [edoPitch(22, 0), edoPitch(22, 7), edoPitch(22, 13)],
    },
  ];

  // 5- & 7-limit JI monzos (1/1, 9/8, 5/4, 4/3, 3/2, 7/4, 15/8, 2/1)
  const ji57Monzos: Monzo[] = [
    {},
    { 3: 2, 2: -3 },
    { 5: 1, 2: -2 },
    { 2: 2, 3: -1 },
    { 3: 1, 2: -1 },
    { 7: 1, 2: -2 },
    { 3: 1, 5: 1, 2: -3 },
    { 2: 1 },
  ];
  const ji57Notes: DemoNoteSpec[] = ji57Monzos.map((monzo, i) => ({
    onset: i,
    duration: 1,
    pitches: [monzoPitch(monzo)],
  }));

  // 53-EDO comma steps (syntonic comma inflections around C, D, E, G)
  const edo53Steps = [0, 1, 8, 9, 17, 18, 31, 53];
  const edo53Notes: DemoNoteSpec[] = edo53Steps.map((step, i) => ({
    onset: i,
    duration: 1,
    pitches: [edoPitch(53, step)],
  }));

  // 11- & 13-limit JI preview (1/1, 11/8, 13/8, 15/8, 2/1)
  const ji1113Monzos: Monzo[] = [
    {},
    { 11: 1, 2: -3 },
    { 13: 1, 2: -3 },
    { 3: 1, 5: 1, 2: -3 },
    { 2: 1 },
  ];
  const ji1113Notes: DemoNoteSpec[] = ji1113Monzos.map((monzo, i) => ({
    onset: i,
    duration: 1,
    pitches: [monzoPitch(monzo)],
  }));

  const desk: StoredDataBlock[] = [
    makeNotesBlock('demo-sagittal-31edo', '31-EDO Meantone', createdAt, 12, edo31Notes),
    makeNotesBlock('demo-sagittal-22edo', '22-EDO Superpythagorean', createdAt, 12, edo22Notes),
    makeNotesBlock('demo-sagittal-ji57', '5 & 7-Limit JI Monzos', createdAt, 8, ji57Notes),
    makeNotesBlock('demo-sagittal-53edo', '53-EDO Commas', createdAt, 8, edo53Notes),
    makeNotesBlock('demo-sagittal-ji1113', '11 & 13-Limit JI Preview', createdAt, 8, ji1113Notes),
    makePitchSetBlock(
      'demo-sagittal-pitch-set',
      '31-EDO Meantone Set',
      createdAt,
      [0, 5, 10, 13, 18, 23, 28].map((step) => edoPitch(31, step))
    ),
  ];

  const settings = {
    ...defaultCompositionSettings,
    edo: 31,
    notation: 'sagittal-13lim' as const,
    notationRoot: 'C' as const,
    pitchSet: defaultProjectPitchSet(31),
  };

  return {
    id: 'demo:sagittal-notation',
    name: 'Demo: Sagittal & Microtonal Notation',
    savedAt: createdAt,
    entries: {
      [settingsStorageKey]: JSON.stringify(settings),
    },
    desk,
  };
}

const MIDI_SUB: SynthPatch = {
  kind: 'subtractive',
  oscillator: 'sawtooth',
  detuneCents: 6,
  subLevel: 0.35,
  filterType: 'lowpass',
  filterCutoffHz: 920,
  filterQ: 2.2,
  envelope: { attack: 0.008, decay: 0.24, sustain: 0.65, release: 0.14 },
};

const PLUCK_PATCH: SynthPatch = {
  kind: 'pluck',
  attackNoise: 1.2,
  dampeningHz: 4200,
  resonance: 0.92,
};

const FM_LEAD_PATCH: SynthPatch = {
  kind: 'fm',
  harmonicity: 2,
  modulationIndex: 5.5,
  carrierType: 'sine',
  modulatorType: 'triangle',
  envelope: { attack: 0.012, decay: 0.3, sustain: 0.55, release: 0.28 },
};

const PAD_PATCH: SynthPatch = {
  kind: 'additive',
  partials: [1, 0.5, 0.35, 0.2, 0.12],
  envelope: { attack: 0.35, decay: 0.4, sustain: 0.78, release: 0.6 },
};

function buildDawMixFxDemo(now = new Date()): ProjectRecord {
  const createdAt = now.toISOString();
  const n12 = (step: number) => edoPitch(12, step);

  // 16-quarter driving bass pattern (C2 / G1 / A1 / F1 region)
  const bassSteps = [
    -24, -24, -12, -24, -22, -22, -10, -22, -27, -27, -15, -27, -29, -29, -17, -29,
  ];
  const bassNotes: DemoNoteSpec[] = bassSteps.map((step, i) => ({
    onset: i,
    duration: 0.75,
    pitches: [n12(step)],
    velocity: i % 4 === 0 ? 0.9 : 0.72,
  }));

  // 8-quarter plucked arpeggio (tiled over 16 quarters)
  const arpSteps = [0, 7, 12, 16, 12, 7, 4, 7];
  const arpNotes: DemoNoteSpec[] = arpSteps.map((step, i) => ({
    onset: i * 0.5,
    duration: 0.4,
    pitches: [n12(step)],
    velocity: 0.75,
  }));

  // 16-quarter lyrical FM lead phrase
  const leadSpec: readonly [number, number, number][] = [
    [0, 1.5, 19],
    [1.5, 1.0, 21],
    [2.5, 1.5, 16],
    [4, 2.0, 14],
    [6, 2.0, 12],
    [8, 1.5, 19],
    [9.5, 1.0, 23],
    [10.5, 1.5, 24],
    [12, 2.5, 21],
    [14.5, 1.5, 19],
  ];
  const leadNotes: DemoNoteSpec[] = leadSpec.map(([onset, duration, step]) => ({
    onset,
    duration,
    pitches: [n12(step)],
    velocity: 0.8,
  }));

  // 16-quarter warm pad chords (4 bars)
  const padChords: readonly [number, number[]][] = [
    [0, [0, 4, 7, 11]],
    [4, [-2, 2, 7, 11]],
    [8, [-3, 0, 4, 9]],
    [12, [-7, -3, 0, 5]],
  ];
  const padNotes: DemoNoteSpec[] = padChords.map(([onset, steps]) => ({
    onset,
    duration: 3.75,
    pitches: steps.map(n12),
    velocity: 0.62,
  }));

  const makeRecord = (id: string, typeId: string, name: string, data: unknown): RecordBlock => ({
    schemaVersion: DATA_BLOCK_SCHEMA_VERSION,
    id,
    typeId,
    name,
    createdAt,
    payload: { kind: 'record', data },
  });

  const makeObj = (id: string, name: string, trackId: string, dataId: string, dur: number) =>
    makeRecord(id, OBJECT_TYPE_ID, name, {
      ...blankObjectData(),
      trackRef: { id: trackId },
      timeSpan: { start: rational(0), duration: rational(dur) },
      primaryDataRef: { id: dataId },
      mapping: 'loop',
    } satisfies ObjectData);

  const sceneData: SceneData = {
    rootCollectionRef: { id: 'demo-mix-root' },
    markers: [],
    masterGainDb: -1.5,
  };
  const rootColData: CollectionData = {
    memberRefs: [
      { id: 'demo-mix-grp-rhythm' },
      { id: 'demo-mix-trk-lead' },
      { id: 'demo-mix-trk-pad' },
    ],
    mute: false,
  };
  const rhythmGroupData: CollectionData = {
    memberRefs: [{ id: 'demo-mix-trk-bass' }, { id: 'demo-mix-trk-pluck' }],
    mute: false,
    gainDb: -1.0,
    pan: 0,
    inserts: [createInsertFxSlot('demo-fx-bus-comp', 'compressor')],
    sends: [{ id: 'demo-send-grp-rev', targetBusId: 'reverb', gainDb: -18 }],
  };
  const bassTrackData: TrackData = {
    mute: false,
    color: 'blue',
    gainDb: -2.0,
    pan: -0.05,
    synthPatch: MIDI_SUB,
    inserts: [
      createInsertFxSlot('demo-fx-bass-filter', 'filter'),
      createInsertFxSlot('demo-fx-bass-comp', 'compressor'),
    ],
  };
  const pluckTrackData: TrackData = {
    mute: false,
    color: 'teal',
    gainDb: -4.5,
    pan: 0.25,
    synthPatch: PLUCK_PATCH,
    inserts: [createInsertFxSlot('demo-fx-pluck-delay', 'delay')],
    sends: [
      { id: 'demo-send-pluck-rev', targetBusId: 'reverb', gainDb: -12 },
      { id: 'demo-send-pluck-dly', targetBusId: 'delay', gainDb: -9 },
    ],
  };
  const leadTrackData: TrackData = {
    mute: false,
    color: 'orange',
    gainDb: -3.5,
    pan: -0.2,
    synthPatch: FM_LEAD_PATCH,
    inserts: [
      createInsertFxSlot('demo-fx-lead-phaser', 'phaser'),
      createInsertFxSlot('demo-fx-lead-delay', 'delay'),
      createInsertFxSlot('demo-fx-lead-reverb', 'reverb'),
    ],
    sends: [
      { id: 'demo-send-lead-rev', targetBusId: 'reverb', gainDb: -10 },
      { id: 'demo-send-lead-dly', targetBusId: 'delay', gainDb: -14 },
    ],
  };
  const padTrackData: TrackData = {
    mute: false,
    color: 'violet',
    gainDb: -6.0,
    pan: 0.05,
    synthPatch: PAD_PATCH,
    inserts: [
      createInsertFxSlot('demo-fx-pad-eq', 'eq3'),
      createInsertFxSlot('demo-fx-pad-comp', 'compressor'),
      createInsertFxSlot('demo-fx-pad-reverb', 'reverb'),
    ],
    sends: [{ id: 'demo-send-pad-rev', targetBusId: 'reverb', gainDb: -6 }],
  };

  const desk: StoredDataBlock[] = [
    makeNotesBlock('demo-mix-notes-bass', 'Sub Bassline', createdAt, 16, bassNotes),
    makeNotesBlock('demo-mix-notes-pluck', 'Pluck Arp', createdAt, 4, arpNotes),
    makeNotesBlock('demo-mix-notes-lead', 'FM Lead Phrase', createdAt, 16, leadNotes),
    makeNotesBlock('demo-mix-notes-pad', 'Additive Chords', createdAt, 16, padNotes),
    makeRecord('demo-mix-scene', SCENE_TYPE_ID, 'Mix & FX Scene', sceneData),
    makeRecord('demo-mix-root', COLLECTION_TYPE_ID, 'Scene Collection', rootColData),
    makeRecord('demo-mix-grp-rhythm', COLLECTION_TYPE_ID, 'Rhythm & Bass', rhythmGroupData),
    makeRecord('demo-mix-trk-bass', TRACK_TYPE_ID, 'Sub Bass', bassTrackData),
    makeRecord('demo-mix-trk-pluck', TRACK_TYPE_ID, 'Pluck Arp', pluckTrackData),
    makeRecord('demo-mix-trk-lead', TRACK_TYPE_ID, 'FM Lead', leadTrackData),
    makeRecord('demo-mix-trk-pad', TRACK_TYPE_ID, 'Warm Pad', padTrackData),
    makeObj('demo-mix-obj-bass', 'Bass Loop', 'demo-mix-trk-bass', 'demo-mix-notes-bass', 16),
    makeObj('demo-mix-obj-pluck', 'Arp Loop', 'demo-mix-trk-pluck', 'demo-mix-notes-pluck', 16),
    makeObj('demo-mix-obj-lead', 'Lead Melody', 'demo-mix-trk-lead', 'demo-mix-notes-lead', 16),
    makeObj('demo-mix-obj-pad', 'Pad Chords', 'demo-mix-trk-pad', 'demo-mix-notes-pad', 16),
  ];

  const settings = {
    ...defaultCompositionSettings,
    edo: 12,
    transport: {
      ...defaultCompositionSettings.transport,
      tempo: 118,
    },
    pitchSet: defaultProjectPitchSet(12),
  };

  return {
    id: 'demo:daw-mix-fx-stress',
    name: 'Demo: DAW Mix & FX Stress',
    savedAt: createdAt,
    entries: {
      [settingsStorageKey]: JSON.stringify(settings),
    },
    desk,
  };
}

function buildLiveSf2Demo(now = new Date()): ProjectRecord {
  const createdAt = now.toISOString();
  const n31 = (step: number) => edoPitch(31, step);

  // 31-EDO septimal / meantone tetrads (0, 10=5/4, 18=3/2, 25=7/4) over 4 bars (16 quarters)
  const chordSpec: readonly [number, number[]][] = [
    [0, [0, 10, 18, 25]],
    [4, [-5, 5, 13, 21]],
    [8, [-8, 2, 10, 18]],
    [12, [-13, -3, 5, 15]],
  ];
  const chordNotes: DemoNoteSpec[] = chordSpec.map(([onset, steps]) => ({
    onset,
    duration: 3.75,
    pitches: steps.map(n31),
    velocity: 0.78,
  }));

  // 31-EDO lyrical top line hitting subminor/septimal steps (7, 10, 18, 25, 31)
  const melodySpec: readonly [number, number, number][] = [
    [0, 1.5, 31],
    [1.5, 1.0, 28],
    [2.5, 1.5, 25],
    [4, 2.0, 21],
    [6, 2.0, 18],
    [8, 1.5, 25],
    [9.5, 1.0, 28],
    [10.5, 1.5, 31],
    [12, 2.5, 26],
    [14.5, 1.5, 18],
  ];
  const melodyNotes: DemoNoteSpec[] = melodySpec.map(([onset, duration, step]) => ({
    onset,
    duration,
    pitches: [n31(step)],
    velocity: 0.84,
  }));

  const bassSteps = [
    -31, -31, -13, -31, -36, -36, -18, -36, -39, -39, -21, -39, -44, -44, -26, -44,
  ];
  const bassNotes: DemoNoteSpec[] = bassSteps.map((step, i) => ({
    onset: i,
    duration: 0.8,
    pitches: [n31(step)],
    velocity: i % 4 === 0 ? 0.88 : 0.72,
  }));

  const makeRecord = (id: string, typeId: string, name: string, data: unknown): RecordBlock => ({
    schemaVersion: DATA_BLOCK_SCHEMA_VERSION,
    id,
    typeId,
    name,
    createdAt,
    payload: { kind: 'record', data },
  });

  const makeObj = (id: string, name: string, trackId: string, dataId: string, dur: number) =>
    makeRecord(id, OBJECT_TYPE_ID, name, {
      ...blankObjectData(),
      trackRef: { id: trackId },
      timeSpan: { start: rational(0), duration: rational(dur) },
      primaryDataRef: { id: dataId },
      mapping: 'loop',
    } satisfies ObjectData);

  const sceneData: DemoSceneData = {
    rootCollectionRef: { id: 'demo-sf2-root' },
    markers: [],
    masterGainDb: -1.5,
    returnBuses: [
      {
        id: 'reverb',
        name: 'Reverb',
        color: 'cyan',
        gainDb: -4,
        pan: 0,
        mute: false,
        solo: false,
        reverbPreset: 'room',
        inserts: [],
      },
    ],
  };
  const rootColData: CollectionData = {
    memberRefs: [
      { id: 'demo-sf2-trk-chords' },
      { id: 'demo-sf2-trk-melody' },
      { id: 'demo-sf2-trk-bass' },
    ],
    mute: false,
  };
  const chordsTrack: TrackData = {
    mute: false,
    color: 'violet',
    gainDb: -3,
    pan: -0.1,
    synthPatch: { kind: 'preset', instrumentId: 'gm.piano' },
    sends: [{ id: 'demo-sf2-send-chords', targetBusId: 'reverb', gainDb: -10 }],
  };
  const melodyTrack: TrackData = {
    mute: false,
    color: 'orange',
    gainDb: -2,
    pan: 0.15,
    synthPatch: { kind: 'preset', instrumentId: 'gm.flute' },
    sends: [{ id: 'demo-sf2-send-melody', targetBusId: 'reverb', gainDb: -8 }],
  };
  const bassTrack: TrackData = {
    mute: false,
    color: 'blue',
    gainDb: -4,
    pan: 0,
    synthPatch: { kind: 'preset', instrumentId: 'sound.tone' },
  };

  const desk: StoredDataBlock[] = [
    makeNotesBlock('demo-sf2-notes-chords', '31-EDO Septimal Chords', createdAt, 16, chordNotes),
    makeNotesBlock('demo-sf2-notes-melody', '31-EDO Melody', createdAt, 16, melodyNotes),
    makeNotesBlock('demo-sf2-notes-bass', '31-EDO Bass', createdAt, 16, bassNotes),
    makeRecord('demo-sf2-scene', SCENE_TYPE_ID, 'Live SF2 Microtonal Scene', sceneData),
    makeRecord('demo-sf2-root', COLLECTION_TYPE_ID, 'Scene Collection', rootColData),
    makeRecord('demo-sf2-trk-chords', TRACK_TYPE_ID, 'SF2 Chords (31-EDO)', chordsTrack),
    makeRecord('demo-sf2-trk-melody', TRACK_TYPE_ID, 'SF2 Melody (31-EDO)', melodyTrack),
    makeRecord('demo-sf2-trk-bass', TRACK_TYPE_ID, 'Bass Reference', bassTrack),
    makeObj(
      'demo-sf2-obj-chords',
      'Chords Loop',
      'demo-sf2-trk-chords',
      'demo-sf2-notes-chords',
      16
    ),
    makeObj(
      'demo-sf2-obj-melody',
      'Melody Loop',
      'demo-sf2-trk-melody',
      'demo-sf2-notes-melody',
      16
    ),
    makeObj('demo-sf2-obj-bass', 'Bass Loop', 'demo-sf2-trk-bass', 'demo-sf2-notes-bass', 16),
  ];

  const settings = {
    ...defaultCompositionSettings,
    edo: 31,
    transport: {
      ...defaultCompositionSettings.transport,
      tempo: 108,
    },
    pitchSet: defaultProjectPitchSet(31),
  };

  return {
    id: 'demo:live-sf2-microtonal',
    name: 'Demo: Live SF2 Microtonal (M1)',
    savedAt: createdAt,
    entries: {
      [settingsStorageKey]: JSON.stringify(settings),
    },
    desk,
  };
}

/**
 * Arc 2 M2 Human Checkpoint Demo: 4-track 31-EDO showcase exercising every M2a–M2c AudioWorklet:
 * - Track 1: JI Modal Bank -> AW CreamCoat + AW Air2
 * - Track 2: Bowed Waveguide -> AW IronOxide5 + AW Galactic
 * - Track 3: Granular Cloud Synth -> AW Density + Tuned Resonator
 * - Track 4: Plucked Waveguide -> AW Distortion + Granular Cloud (live insert FX)
 */
function buildDspShowcaseM2Demo(now = new Date()): ProjectRecord {
  const createdAt = now.toISOString();
  const n31 = (step: number) => edoPitch(31, step);

  const bellNotes: DemoNoteSpec[] = [
    { onset: 0, duration: 3, pitches: [n31(0)], velocity: 0.78 },
    { onset: 2, duration: 3, pitches: [n31(10)], velocity: 0.72 },
    { onset: 4, duration: 3, pitches: [n31(18)], velocity: 0.76 },
    { onset: 6, duration: 3, pitches: [n31(25)], velocity: 0.74 },
    { onset: 8, duration: 4, pitches: [n31(31)], velocity: 0.8 },
    { onset: 12, duration: 4, pitches: [n31(18)], velocity: 0.74 },
  ];
  const bowNotes: DemoNoteSpec[] = [
    { onset: 0, duration: 7.75, pitches: [n31(-13)], velocity: 0.72 },
    { onset: 8, duration: 7.75, pitches: [n31(-6)], velocity: 0.75 },
  ];
  const granNotes: DemoNoteSpec[] = [
    { onset: 0, duration: 7.75, pitches: [n31(0), n31(18)], velocity: 0.65 },
    { onset: 8, duration: 7.75, pitches: [n31(5), n31(25)], velocity: 0.65 },
  ];
  const pluckNotes: DemoNoteSpec[] = [
    { onset: 0, duration: 1, pitches: [n31(10)], velocity: 0.82 },
    { onset: 1.5, duration: 1, pitches: [n31(18)], velocity: 0.78 },
    { onset: 3, duration: 1, pitches: [n31(25)], velocity: 0.8 },
    { onset: 4.5, duration: 1.5, pitches: [n31(31)], velocity: 0.84 },
    { onset: 8, duration: 1, pitches: [n31(15)], velocity: 0.82 },
    { onset: 9.5, duration: 1, pitches: [n31(23)], velocity: 0.78 },
    { onset: 11, duration: 1, pitches: [n31(31)], velocity: 0.8 },
    { onset: 12.5, duration: 2, pitches: [n31(36)], velocity: 0.84 },
  ];

  const makeRecord = (id: string, typeId: string, name: string, data: unknown): RecordBlock => ({
    schemaVersion: DATA_BLOCK_SCHEMA_VERSION,
    id,
    typeId,
    name,
    createdAt,
    payload: { kind: 'record', data },
  });

  const makeObj = (id: string, name: string, trackId: string, dataId: string, dur: number) =>
    makeRecord(id, OBJECT_TYPE_ID, name, {
      ...blankObjectData(),
      trackRef: { id: trackId },
      timeSpan: { start: rational(0), duration: rational(dur) },
      primaryDataRef: { id: dataId },
      mapping: 'loop',
    } satisfies ObjectData);

  const sceneData: DemoSceneData = {
    rootCollectionRef: { id: 'demo-m2-root' },
    markers: [],
    masterGainDb: -2,
    returnBuses: [
      {
        id: 'reverb',
        name: 'Galactic Send',
        color: 'cyan',
        gainDb: -4,
        pan: 0,
        mute: false,
        solo: false,
        reverbPreset: 'hall',
        inserts: [
          {
            id: 'demo-m2-ret-gal',
            type: 'galactic',
            enabled: true,
            params: { replace: 0.42, brightness: 0.6, detune: 0.35, bigness: 0.82, mix: 0.85 },
          },
        ],
      },
    ],
  };

  const rootColData: CollectionData = {
    memberRefs: [
      { id: 'demo-m2-trk-modal' },
      { id: 'demo-m2-trk-bow' },
      { id: 'demo-m2-trk-gran' },
      { id: 'demo-m2-trk-pluck' },
    ],
    mute: false,
  };

  const modalTrack: TrackData = {
    mute: false,
    color: 'violet',
    gainDb: -3,
    pan: -0.2,
    synthPatch: {
      kind: 'modal',
      ratios: [1, 1.5, 2, 2.5, 3, 3.5, 4.5, 5.25],
      decaySec: 2.2,
      damping: 0.4,
      strikeHardness: 0.62,
      inharmonicity: 0.02,
    },
    inserts: [
      {
        id: 'demo-m2-fx-cream',
        type: 'creamCoat',
        enabled: true,
        params: { select: 0.56, regen: 0.55, derez: 1, predelay: 0.08, mix: 0.32 },
      },
      {
        id: 'demo-m2-fx-air2',
        type: 'stereoAir',
        enabled: true,
        params: { hiss: 0.62, glitter: 0.58, air: 0.6, silk: 0.25, mix: 0.7 },
      },
    ],
  };

  const bowTrack: TrackData = {
    mute: false,
    color: 'orange',
    gainDb: -4,
    pan: 0.15,
    synthPatch: {
      kind: 'waveguide',
      pluckPosition: 0.22,
      damping: 0.28,
      brightness: 0.68,
      exciter: 'bow',
      stiffness: 0.12,
    },
    inserts: [
      {
        id: 'demo-m2-fx-iron',
        type: 'ironOxide5',
        enabled: true,
        params: {
          inputTrim: 0.56,
          tapeHigh: 0.562341325190349,
          tapeLow: 0.562341325190349,
          flutter: 0.35,
          noise: 0.15,
          outputTrim: 0.5,
          mix: 0.9,
        },
      },
      {
        id: 'demo-m2-fx-gal',
        type: 'galactic',
        enabled: true,
        params: { replace: 0.45, brightness: 0.55, detune: 0.4, bigness: 0.75, mix: 0.38 },
      },
    ],
  };

  const granTrack: TrackData = {
    mute: false,
    color: 'teal',
    gainDb: -4,
    pan: 0,
    synthPatch: {
      kind: 'granular',
      position: 0.35,
      grainSizeMs: 115,
      density: 18,
      scatter: 0.22,
      spray: 0.65,
      reverse: 0.2,
    },
    inserts: [
      {
        id: 'demo-m2-fx-dens',
        type: 'consoleSat',
        enabled: true,
        params: { drive: 0.48, highpass: 0.12, output: 0.95, mix: 0.85 },
      },
      {
        id: 'demo-m2-fx-comb',
        type: 'combResonator',
        enabled: true,
        params: { freqHz: 261.63, feedback: 0.62, dampingHz: 4200, allpass: 0.2, mix: 0.28 },
      },
    ],
  };

  const pluckTrack: TrackData = {
    mute: false,
    color: 'blue',
    gainDb: -3,
    pan: 0.25,
    synthPatch: {
      kind: 'waveguide',
      pluckPosition: 0.18,
      damping: 0.32,
      brightness: 0.75,
      exciter: 'pluck',
      stiffness: 0.18,
    },
    inserts: [
      {
        id: 'demo-m2-fx-dist',
        type: 'awDistortion',
        enabled: true,
        params: { input: 0.58, mode: 0.45, output: 0.46, mix: 0.75 },
      },
      {
        id: 'demo-m2-fx-gcloud',
        type: 'granularCloud',
        enabled: true,
        params: {
          freeze: 0,
          position: 0.18,
          grainSizeMs: 105,
          density: 20,
          pitchSemitones: 12,
          spray: 0.6,
          reverse: 0.25,
          mix: 0.42,
        },
      },
    ],
  };

  const desk: StoredDataBlock[] = [
    makeNotesBlock('demo-m2-notes-modal', '31-EDO Modal Bells', createdAt, 16, bellNotes),
    makeNotesBlock('demo-m2-notes-bow', '31-EDO Bowed Drone', createdAt, 16, bowNotes),
    makeNotesBlock('demo-m2-notes-gran', '31-EDO Granular Pad', createdAt, 16, granNotes),
    makeNotesBlock('demo-m2-notes-pluck', '31-EDO Plucked Arp', createdAt, 16, pluckNotes),
    makeRecord('demo-m2-scene', SCENE_TYPE_ID, 'DSP & Airwindows Showcase', sceneData),
    makeRecord('demo-m2-root', COLLECTION_TYPE_ID, 'Scene Collection', rootColData),
    makeRecord('demo-m2-trk-modal', TRACK_TYPE_ID, 'JI Modal Bells', modalTrack),
    makeRecord('demo-m2-trk-bow', TRACK_TYPE_ID, 'Bowed Waveguide', bowTrack),
    makeRecord('demo-m2-trk-gran', TRACK_TYPE_ID, 'Granular Cloud Pad', granTrack),
    makeRecord('demo-m2-trk-pluck', TRACK_TYPE_ID, 'Pluck -> Granular FX', pluckTrack),
    makeObj('demo-m2-obj-modal', 'Modal Bells', 'demo-m2-trk-modal', 'demo-m2-notes-modal', 16),
    makeObj('demo-m2-obj-bow', 'Bowed Drone', 'demo-m2-trk-bow', 'demo-m2-notes-bow', 16),
    makeObj('demo-m2-obj-gran', 'Granular Pad', 'demo-m2-trk-gran', 'demo-m2-notes-gran', 16),
    makeObj('demo-m2-obj-pluck', 'Plucked Arp', 'demo-m2-trk-pluck', 'demo-m2-notes-pluck', 16),
  ];

  const settings = {
    ...defaultCompositionSettings,
    edo: 31,
    transport: {
      ...defaultCompositionSettings.transport,
      tempo: 96,
    },
    pitchSet: defaultProjectPitchSet(31),
  };

  return {
    id: 'demo:dsp-showcase-m2',
    name: 'Demo: DSP & Airwindows Showcase (M2)',
    savedAt: createdAt,
    entries: {
      [settingsStorageKey]: JSON.stringify(settings),
    },
    desk,
  };
}

/**
 * Arc 2 M3 Human Checkpoint Demo: 4-track 31-EDO mix combining Modal (Mallet + Body),
 * Bowed Waveguide + IronOxide5, Subtractive Bass + AW Density, and Granular Pad + Galactic Send,
 * tuned specifically for offline 16/24-bit WAV bounce verification (Full Scene & Loop Region).
 */
function buildOfflineBounceM3Demo(now = new Date()): ProjectRecord {
  const createdAt = now.toISOString();
  const n31 = (step: number) => edoPitch(31, step);

  const bellNotes: DemoNoteSpec[] = [
    { onset: 0, duration: 2.5, pitches: [n31(0), n31(18)], velocity: 0.78 },
    { onset: 4, duration: 2.5, pitches: [n31(10), n31(25)], velocity: 0.76 },
    { onset: 8, duration: 3, pitches: [n31(5), n31(23)], velocity: 0.8 },
    { onset: 12, duration: 3.5, pitches: [n31(0), n31(18), n31(31)], velocity: 0.82 },
  ];
  const bowNotes: DemoNoteSpec[] = [
    { onset: 0, duration: 7.75, pitches: [n31(-13)], velocity: 0.72 },
    { onset: 8, duration: 7.75, pitches: [n31(-8)], velocity: 0.76 },
  ];
  const bassNotes: DemoNoteSpec[] = [
    { onset: 0, duration: 1.5, pitches: [n31(-31)], velocity: 0.85 },
    { onset: 2, duration: 1.5, pitches: [n31(-31)], velocity: 0.72 },
    { onset: 4, duration: 1.5, pitches: [n31(-21)], velocity: 0.84 },
    { onset: 6, duration: 1.5, pitches: [n31(-21)], velocity: 0.72 },
    { onset: 8, duration: 1.5, pitches: [n31(-26)], velocity: 0.85 },
    { onset: 10, duration: 1.5, pitches: [n31(-26)], velocity: 0.74 },
    { onset: 12, duration: 3.5, pitches: [n31(-31)], velocity: 0.88 },
  ];
  const padNotes: DemoNoteSpec[] = [
    { onset: 0, duration: 8, pitches: [n31(0), n31(10)], velocity: 0.62 },
    { onset: 8, duration: 8, pitches: [n31(5), n31(18)], velocity: 0.64 },
  ];

  const makeRecord = (id: string, typeId: string, name: string, data: unknown): RecordBlock => ({
    schemaVersion: DATA_BLOCK_SCHEMA_VERSION,
    id,
    typeId,
    name,
    createdAt,
    payload: { kind: 'record', data },
  });

  const makeObj = (id: string, name: string, trackId: string, dataId: string, dur: number) =>
    makeRecord(id, OBJECT_TYPE_ID, name, {
      ...blankObjectData(),
      trackRef: { id: trackId },
      timeSpan: { start: rational(0), duration: rational(dur) },
      primaryDataRef: { id: dataId },
      mapping: 'loop',
    } satisfies ObjectData);

  const sceneData: DemoSceneData = {
    rootCollectionRef: { id: 'demo-m3-root' },
    markers: [],
    masterGainDb: -1.5,
    returnBuses: [
      {
        id: 'reverb',
        name: 'Galactic Send',
        color: 'cyan',
        gainDb: -3,
        pan: 0,
        mute: false,
        solo: false,
        reverbPreset: 'hall',
        inserts: [
          {
            id: 'demo-m3-ret-gal',
            type: 'galactic',
            enabled: true,
            params: { replace: 0.45, brightness: 0.58, detune: 0.35, bigness: 0.8, mix: 0.85 },
          },
        ],
      },
    ],
  };

  const rootColData: CollectionData = {
    memberRefs: [
      { id: 'demo-m3-trk-bells' },
      { id: 'demo-m3-trk-bow' },
      { id: 'demo-m3-trk-bass' },
      { id: 'demo-m3-trk-pad' },
    ],
    mute: false,
  };

  const bellsTrack: TrackData = {
    mute: false,
    color: 'violet',
    gainDb: -3,
    pan: -0.22,
    synthPatch: {
      kind: 'modal',
      ratios: [1, 1.5, 2, 2.5, 3, 3.5, 4.5, 5.25],
      decaySec: 2.0,
      damping: 0.38,
      strikeHardness: 0.62,
      inharmonicity: 0.01,
      exciter: 'mallet',
      bodyResonance: 0.35,
    },
    inserts: [
      {
        id: 'demo-m3-fx-cream',
        type: 'creamCoat',
        enabled: true,
        params: { select: 0.5, regen: 0.55, derez: 1, predelay: 0.06, mix: 0.32 },
      },
    ],
    sends: [{ id: 'demo-m3-send-bells', targetBusId: 'reverb', gainDb: -8 }],
  };

  const bowTrack: TrackData = {
    mute: false,
    color: 'orange',
    gainDb: -4,
    pan: 0.2,
    synthPatch: {
      kind: 'waveguide',
      pluckPosition: 0.22,
      damping: 0.28,
      brightness: 0.65,
      exciter: 'bow',
      stiffness: 0.12,
    },
    inserts: [
      {
        id: 'demo-m3-fx-iron',
        type: 'ironOxide5',
        enabled: true,
        params: {
          inputTrim: 0.55,
          tapeHigh: 0.562341325190349,
          tapeLow: 0.562341325190349,
          flutter: 0.3,
          noise: 0.12,
          outputTrim: 0.5,
          mix: 0.88,
        },
      },
    ],
  };

  const bassTrack: TrackData = {
    mute: false,
    color: 'blue',
    gainDb: -3,
    pan: 0,
    synthPatch: {
      kind: 'subtractive',
      oscillator: 'sawtooth',
      detuneCents: 0,
      subLevel: 0.3,
      filterCutoffHz: 900,
      filterQ: 2.2,
      filterType: 'lowpass',
      envelope: { attack: 0.015, decay: 0.25, sustain: 0.6, release: 0.3 },
    },
    inserts: [
      {
        id: 'demo-m3-fx-dens',
        type: 'consoleSat',
        enabled: true,
        params: { drive: 0.52, highpass: 0.08, output: 0.95, mix: 0.9 },
      },
    ],
  };

  const padTrack: TrackData = {
    mute: false,
    color: 'teal',
    gainDb: -5,
    pan: 0.1,
    synthPatch: {
      kind: 'granular',
      position: 0.4,
      grainSizeMs: 120,
      density: 16,
      scatter: 0.2,
      spray: 0.65,
      reverse: 0.2,
    },
    sends: [{ id: 'demo-m3-send-pad', targetBusId: 'reverb', gainDb: -6 }],
  };

  const desk: StoredDataBlock[] = [
    makeNotesBlock('demo-m3-notes-bells', '31-EDO Bells', createdAt, 16, bellNotes),
    makeNotesBlock('demo-m3-notes-bow', '31-EDO Bowed String', createdAt, 16, bowNotes),
    makeNotesBlock('demo-m3-notes-bass', '31-EDO Sub Bass', createdAt, 16, bassNotes),
    makeNotesBlock('demo-m3-notes-pad', '31-EDO Granular Pad', createdAt, 16, padNotes),
    makeRecord('demo-m3-scene', SCENE_TYPE_ID, 'Offline WAV Bounce Scene', sceneData),
    makeRecord('demo-m3-root', COLLECTION_TYPE_ID, 'Scene Collection', rootColData),
    makeRecord('demo-m3-trk-bells', TRACK_TYPE_ID, 'Modal Bells -> CreamCoat', bellsTrack),
    makeRecord('demo-m3-trk-bow', TRACK_TYPE_ID, 'Bowed String -> IronOxide5', bowTrack),
    makeRecord('demo-m3-trk-bass', TRACK_TYPE_ID, 'Sub Bass -> AW Density', bassTrack),
    makeRecord('demo-m3-trk-pad', TRACK_TYPE_ID, 'Granular Pad -> Galactic', padTrack),
    makeObj('demo-m3-obj-bells', 'Bells', 'demo-m3-trk-bells', 'demo-m3-notes-bells', 16),
    makeObj('demo-m3-obj-bow', 'Bowed String', 'demo-m3-trk-bow', 'demo-m3-notes-bow', 16),
    makeObj('demo-m3-obj-bass', 'Sub Bass', 'demo-m3-trk-bass', 'demo-m3-notes-bass', 16),
    makeObj('demo-m3-obj-pad', 'Granular Pad', 'demo-m3-trk-pad', 'demo-m3-notes-pad', 16),
  ];

  const settings = {
    ...defaultCompositionSettings,
    edo: 31,
    transport: {
      ...defaultCompositionSettings.transport,
      tempo: 100,
    },
    pitchSet: defaultProjectPitchSet(31),
  };

  return {
    id: 'demo:offline-bounce-m3',
    name: 'Demo: Offline WAV Bounce (M3)',
    savedAt: createdAt,
    entries: {
      [settingsStorageKey]: JSON.stringify(settings),
    },
    desk,
  };
}

/**
 * Arc 2 M4 Human Checkpoint Demo: 3-track 31-EDO showcase exercising lazy `@csound/browser` WASM
 * presets (`wgbow-string`, `ji-fm-bell`, `ladder-pad`) routed through Airwindows worklet FX.
 */
function buildCsoundM4Demo(now = new Date()): ProjectRecord {
  const createdAt = now.toISOString();
  const n31 = (step: number) => edoPitch(31, step);

  const bowNotes: DemoNoteSpec[] = [
    { onset: 0, duration: 3.75, pitches: [n31(0)], velocity: 0.78 },
    { onset: 4, duration: 3.75, pitches: [n31(10)], velocity: 0.76 },
    { onset: 8, duration: 3.75, pitches: [n31(18)], velocity: 0.8 },
    { onset: 12, duration: 3.75, pitches: [n31(25)], velocity: 0.75 },
  ];
  const bellNotes: DemoNoteSpec[] = [
    { onset: 0, duration: 2, pitches: [n31(31)], velocity: 0.72 },
    { onset: 3, duration: 2, pitches: [n31(25)], velocity: 0.68 },
    { onset: 6, duration: 2, pitches: [n31(18)], velocity: 0.74 },
    { onset: 9, duration: 2.5, pitches: [n31(10)], velocity: 0.7 },
    { onset: 12, duration: 3.5, pitches: [n31(31), n31(18)], velocity: 0.76 },
  ];
  const padNotes: DemoNoteSpec[] = [
    { onset: 0, duration: 7.75, pitches: [n31(-31), n31(-13)], velocity: 0.65 },
    { onset: 8, duration: 7.75, pitches: [n31(-26), n31(-8)], velocity: 0.68 },
  ];

  const makeRecord = (id: string, typeId: string, name: string, data: unknown): RecordBlock => ({
    schemaVersion: DATA_BLOCK_SCHEMA_VERSION,
    id,
    typeId,
    name,
    createdAt,
    payload: { kind: 'record', data },
  });

  const makeObj = (id: string, name: string, trackId: string, dataId: string, dur: number) =>
    makeRecord(id, OBJECT_TYPE_ID, name, {
      ...blankObjectData(),
      trackRef: { id: trackId },
      timeSpan: { start: rational(0), duration: rational(dur) },
      primaryDataRef: { id: dataId },
      mapping: 'loop',
    } satisfies ObjectData);

  const sceneData: DemoSceneData = {
    rootCollectionRef: { id: 'demo-m4-root' },
    markers: [],
    masterGainDb: -2,
    returnBuses: [
      {
        id: 'reverb',
        name: 'Galactic Send',
        color: 'cyan',
        gainDb: -4,
        pan: 0,
        mute: false,
        solo: false,
        reverbPreset: 'hall',
        inserts: [
          {
            id: 'demo-m4-ret-gal',
            type: 'galactic',
            enabled: true,
            params: { replace: 0.48, brightness: 0.58, detune: 0.3, bigness: 0.78, mix: 0.85 },
          },
        ],
      },
    ],
  };

  const rootColData: CollectionData = {
    memberRefs: [{ id: 'demo-m4-trk-bow' }, { id: 'demo-m4-trk-bell' }, { id: 'demo-m4-trk-pad' }],
    mute: false,
  };

  const bowTrack: TrackData = {
    mute: false,
    color: 'orange',
    gainDb: -3,
    pan: -0.15,
    synthPatch: {
      kind: 'csound',
      presetId: 'wgbow-string',
      k1: 0.55,
      k2: 0.28,
      k3: 0.2,
      k4: 0.5,
    },
    inserts: [
      {
        id: 'demo-m4-fx-cream',
        type: 'creamCoat',
        enabled: true,
        params: { select: 0.5, regen: 0.52, derez: 1, predelay: 0.05, mix: 0.3 },
      },
    ],
  };

  const bellTrack: TrackData = {
    mute: false,
    color: 'violet',
    gainDb: -4,
    pan: 0.2,
    synthPatch: {
      kind: 'csound',
      presetId: 'ji-fm-bell',
      k1: 0.5,
      k2: 0.55,
      k3: 0.6,
      k4: 0.35,
    },
    sends: [{ id: 'demo-m4-send-bell', targetBusId: 'reverb', gainDb: -8 }],
  };

  const padTrack: TrackData = {
    mute: false,
    color: 'teal',
    gainDb: -4,
    pan: 0,
    synthPatch: {
      kind: 'csound',
      presetId: 'ladder-pad',
      k1: 0.42,
      k2: 0.35,
      k3: 0.32,
      k4: 0.38,
    },
    inserts: [
      {
        id: 'demo-m4-fx-iron',
        type: 'ironOxide5',
        enabled: true,
        params: {
          inputTrim: 0.54,
          tapeHigh: 0.562341325190349,
          tapeLow: 0.562341325190349,
          flutter: 0.25,
          noise: 0.12,
          outputTrim: 0.5,
          mix: 0.85,
        },
      },
    ],
  };

  const desk: StoredDataBlock[] = [
    makeNotesBlock('demo-m4-notes-bow', '31-EDO Csound Bow', createdAt, 16, bowNotes),
    makeNotesBlock('demo-m4-notes-bell', '31-EDO Csound Bell', createdAt, 16, bellNotes),
    makeNotesBlock('demo-m4-notes-pad', '31-EDO Csound Pad', createdAt, 16, padNotes),
    makeRecord('demo-m4-scene', SCENE_TYPE_ID, 'Csound Microtonal Lab', sceneData),
    makeRecord('demo-m4-root', COLLECTION_TYPE_ID, 'Scene Collection', rootColData),
    makeRecord('demo-m4-trk-bow', TRACK_TYPE_ID, 'Csound Bowed (wgbow)', bowTrack),
    makeRecord('demo-m4-trk-bell', TRACK_TYPE_ID, 'Csound JI Bell (foscili)', bellTrack),
    makeRecord('demo-m4-trk-pad', TRACK_TYPE_ID, 'Csound Ladder Pad', padTrack),
    makeObj('demo-m4-obj-bow', 'Csound Bow', 'demo-m4-trk-bow', 'demo-m4-notes-bow', 16),
    makeObj('demo-m4-obj-bell', 'Csound Bell', 'demo-m4-trk-bell', 'demo-m4-notes-bell', 16),
    makeObj('demo-m4-obj-pad', 'Csound Pad', 'demo-m4-trk-pad', 'demo-m4-notes-pad', 16),
  ];

  const settings = {
    ...defaultCompositionSettings,
    edo: 31,
    transport: {
      ...defaultCompositionSettings.transport,
      tempo: 92,
    },
    pitchSet: defaultProjectPitchSet(31),
  };

  return {
    id: 'demo:csound-microtonal-m4',
    name: 'Demo: Csound Microtonal Lab (M4)',
    savedAt: createdAt,
    entries: {
      [settingsStorageKey]: JSON.stringify(settings),
    },
    desk,
  };
}

export const DEMO_PROJECTS: readonly DemoProjectMeta[] = [
  {
    id: 'csound-microtonal-m4',
    name: 'Csound Microtonal Lab (Arc 2 M4)',
    description:
      '3-track 31-EDO showcase powered by lazy @csound/browser WASM (wgbow, foscili, moogladder) routed through Airwindows FX.',
    defaultSceneSession: {
      activeSceneId: 'demo-m4-scene',
      selectedId: 'demo-m4-trk-bow',
    },
    build: buildCsoundM4Demo,
  },
  {
    id: 'offline-bounce-m3',
    name: 'Offline WAV Bounce (Arc 2 M3)',
    description:
      '4-track 31-EDO mix combining Tone synth, Modal, Bowed Waveguide, Granular, Airwindows FX & Galactic Send — ready for 16/24-bit WAV export.',
    defaultSceneSession: {
      activeSceneId: 'demo-m3-scene',
      selectedId: 'demo-m3-trk-bells',
    },
    build: buildOfflineBounceM3Demo,
  },
  {
    id: 'dsp-showcase-m2',
    name: 'DSP & Airwindows Showcase (Arc 2 M2)',
    description:
      '31-EDO 4-track Scene showcasing Modal Bank, Bowed/Plucked Waveguide, Granular Cloud synth & insert FX, plus all 6 MIT Airwindows FX & Tuned Resonator.',
    defaultSceneSession: {
      activeSceneId: 'demo-m2-scene',
      selectedId: 'demo-m2-trk-modal',
    },
    build: buildDspShowcaseM2Demo,
  },
  {
    id: 'live-sf2-microtonal',
    name: 'Live SF2 Microtonal (Arc 2 M1)',
    description:
      '31-EDO 3-track Scene ready for real-time AudioWorklet SoundFont (.sf2) swapping, seeking, looping, and microtonal chord audition.',
    defaultSceneSession: {
      activeSceneId: 'demo-sf2-scene',
      selectedId: 'demo-sf2-trk-chords',
    },
    build: buildLiveSf2Demo,
  },
  {
    id: 'daw-mix-fx-stress',
    name: 'DAW Mix & FX Stress Demo',
    description:
      '4-track Scene with nested Group Bus, Subtractive/FM/Pluck/Additive synths, Compressor/Delay/Reverb/Phaser inserts & live Sends.',
    defaultSceneSession: {
      activeSceneId: 'demo-mix-scene',
      selectedId: 'demo-mix-trk-lead',
    },
    build: buildDawMixFxDemo,
  },
  {
    id: 'sagittal-notation',
    name: 'Sagittal & Microtonal Notation',
    description: '31-EDO, 22-EDO, 53-EDO, and 5/7/11/13-limit JI clips with 13-limit Sagittal.',
    build: buildSagittalDemo,
  },
];
