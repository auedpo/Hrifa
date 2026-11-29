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
  type SceneData,
  type TrackData,
} from './scene/sceneTypes';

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

  const sceneData: SceneData = {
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

export const DEMO_PROJECTS: readonly DemoProjectMeta[] = [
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
