import type { Monzo } from '../../lib/harmonic-field/types';
import { edoPitch, monzoPitch, pitchToMidicents, type Pitch } from '../../lib/pitch-output/pitch';
import {
  STORAGE_KEY as settingsStorageKey,
  defaultCompositionSettings,
  defaultProjectPitchSet,
} from './compositionSettings';
import {
  DATA_BLOCK_SCHEMA_VERSION,
  type PacketBlock,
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

export interface DemoProjectMeta {
  readonly id: string;
  readonly name: string;
  readonly description: string;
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

export const DEMO_PROJECTS: readonly DemoProjectMeta[] = [
  {
    id: 'sagittal-notation',
    name: 'Sagittal & Microtonal Notation',
    description: '31-EDO, 22-EDO, 53-EDO, and 5/7/11/13-limit JI clips with 13-limit Sagittal.',
    build: buildSagittalDemo,
  },
];
