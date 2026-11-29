import { describe, expect, it } from 'vitest';
import { pitchFromMidicents } from '../../../lib/pitch-output/pitch';
import type { PacketBlock } from '../dataBlock';
import { DATA_BLOCK_SCHEMA_VERSION } from '../dataBlocks/registry';
import { NOTES_TYPE_ID } from '../dataBlocks/types/notes';
import type { NoteEventValue } from '../melodicization';
import type { DataItem, DataPacket } from '../model';
import { rational, rationalToNumber } from '../musicalTime';
import { DEFAULT_TIME_SIGNATURE, withNotesProperties } from '../notesProperties';
import { computeLoopGuide } from './arrangerLoopSeams';
import { evaluateScene } from './evaluateScene';
import { applyNotesSourceWindow } from './notesWindow';
import {
  defaultDurationOfBlock,
  fitObjectToData,
  setPrimaryDataWithFit,
} from './objectCreationOps';
import { collectionBlock, objectBlock, sceneBlock, trackBlock } from './sceneTestHelpers';
import { objectDataOf } from './sceneTypes';

function makeNote(id: string, onsetQ: number, durQ: number, mc = 6000): DataItem<NoteEventValue> {
  return {
    id,
    value: {
      onset: { quarterNotes: rational(onsetQ) },
      interOnset: { quarterNotes: rational(durQ) },
      duration: { quarterNotes: rational(durQ) },
      pitches: [pitchFromMidicents(mc)],
      velocity: 0.8,
    },
    provenance: [],
  };
}

function makeNotesBlock(
  id: string,
  items: DataItem<NoteEventValue>[],
  props?: {
    lengthQ: number;
    startQ?: number;
    loopOn?: boolean;
    loopStartQ?: number;
    loopEndQ?: number;
  }
): PacketBlock {
  let packet: DataPacket = {
    kind: 'events',
    domain: 'note',
    items,
    warnings: [],
  };
  if (props) {
    packet = withNotesProperties(packet, {
      length: rational(props.lengthQ),
      start: rational(props.startQ ?? 0),
      loopOn: props.loopOn ?? true,
      loopStart: rational(props.loopStartQ ?? 0),
      loopEnd: rational(props.loopEndQ ?? props.lengthQ),
      timeSignature: DEFAULT_TIME_SIGNATURE,
    });
  }
  return {
    schemaVersion: DATA_BLOCK_SCHEMA_VERSION,
    id,
    typeId: NOTES_TYPE_ID,
    name: id,
    createdAt: '2026-11-29T00:00:00Z',
    payload: { kind: 'packet', packet },
  };
}

describe('M2: Notes source windowing & scene evaluation', () => {
  it('preserves exact unaligned cycle length (5 qn) when packet has no stored metadata.notes', () => {
    const notes = makeNotesBlock('unaligned', [makeNote('n1', 0, 1), makeNote('n2', 4, 1)]);
    const scene = evaluateScene(
      [
        notes,
        sceneBlock('s1', 'root'),
        collectionBlock('root', ['t1']),
        trackBlock('t1'),
        objectBlock('o1', {
          start: 0,
          duration: 15,
          primaryDataRef: { id: 'unaligned' },
          trackRef: { id: 't1' },
          mapping: 'loop',
        }),
      ],
      's1'
    );
    expect(scene.objects['o1']?.cycleLengthQ).toBe(5);
    expect(scene.plan.events.map((e) => rationalToNumber(e.at.quarterNotes))).toEqual([
      0, 4, 5, 9, 10, 14,
    ]);
  });

  it('repeats only the stored 2-bar length when 8 bars of notes exist and length = 2 bars', () => {
    const items = Array.from({ length: 8 }, (_, bar) =>
      makeNote(`b${bar}`, bar * 4, 1, 6000 + bar * 100)
    );
    const notes = makeNotesBlock('eight', items, {
      lengthQ: 8,
      loopOn: true,
      loopStartQ: 0,
      loopEndQ: 8,
    });
    const scene = evaluateScene(
      [
        notes,
        sceneBlock('s1', 'root'),
        collectionBlock('root', ['t1']),
        trackBlock('t1'),
        objectBlock('o1', {
          start: 0,
          duration: 32,
          primaryDataRef: { id: 'eight' },
          trackRef: { id: 't1' },
          mapping: 'loop',
        }),
      ],
      's1'
    );
    expect(scene.objects['o1']?.cycleLengthQ).toBe(8);
    expect(scene.plan.events.map((e) => rationalToNumber(e.at.quarterNotes))).toEqual([
      0, 4, 8, 12, 16, 20, 24, 28,
    ]);
  });

  it('uses loopStart..loopEnd shifted to 0 when loopOn is true', () => {
    const items = [
      makeNote('b1', 0, 1, 6000),
      makeNote('b2', 4, 1, 6200),
      makeNote('b3', 8, 2, 6400),
      makeNote('b4', 12, 1, 6500),
    ];
    const notes = makeNotesBlock('looped', items, {
      lengthQ: 16,
      loopOn: true,
      loopStartQ: 4,
      loopEndQ: 12,
    });
    const scene = evaluateScene(
      [
        notes,
        sceneBlock('s1', 'root'),
        collectionBlock('root', ['t1']),
        trackBlock('t1'),
        objectBlock('o1', {
          start: 0,
          duration: 16,
          primaryDataRef: { id: 'looped' },
          trackRef: { id: 't1' },
          mapping: 'loop',
        }),
      ],
      's1'
    );
    expect(scene.objects['o1']?.cycleLengthQ).toBe(8);
    expect(scene.plan.events.map((e) => rationalToNumber(e.at.quarterNotes))).toEqual([
      0, 4, 8, 12,
    ]);
  });

  it('uses start..length when loopOn is false', () => {
    const items = [
      makeNote('b1', 0, 1),
      makeNote('b2', 4, 1),
      makeNote('b3', 8, 1),
      makeNote('b4', 16, 1),
    ];
    const notes = makeNotesBlock('noloop', items, {
      lengthQ: 16,
      startQ: 4,
      loopOn: false,
    });
    const scene = evaluateScene(
      [
        notes,
        sceneBlock('s1', 'root'),
        collectionBlock('root', ['t1']),
        trackBlock('t1'),
        objectBlock('o1', {
          start: 0,
          duration: 24,
          primaryDataRef: { id: 'noloop' },
          trackRef: { id: 't1' },
          mapping: 'loop',
        }),
      ],
      's1'
    );
    expect(scene.objects['o1']?.cycleLengthQ).toBe(12);
    expect(scene.plan.events.map((e) => rationalToNumber(e.at.quarterNotes))).toEqual([
      0, 4, 12, 16,
    ]);
  });

  it('treats an empty window as silence without throwing or warning', () => {
    const notes = makeNotesBlock('emptywin', [makeNote('b1', 0, 1)], {
      lengthQ: 16,
      loopOn: true,
      loopStartQ: 8,
      loopEndQ: 16,
    });
    const windowed = applyNotesSourceWindow(notes);
    expect(windowed.windowedEmpty).toEqual(rational(8));

    const scene = evaluateScene(
      [
        notes,
        sceneBlock('s1', 'root'),
        collectionBlock('root', ['t1']),
        trackBlock('t1'),
        objectBlock('o1', {
          start: 0,
          duration: 16,
          primaryDataRef: { id: 'emptywin' },
          trackRef: { id: 't1' },
          mapping: 'loop',
        }),
      ],
      's1'
    );
    expect(scene.warnings).toEqual([]);
    expect(scene.plan.events).toEqual([]);
    expect(scene.objects['o1']?.cycleLengthQ).toBe(8);
  });

  it('clips crossing notes at window end', () => {
    const notes = makeNotesBlock('cross', [makeNote('n1', 6, 4)], {
      lengthQ: 8,
      loopOn: true,
      loopStartQ: 0,
      loopEndQ: 8,
    });
    const windowed = applyNotesSourceWindow(notes);
    const pkt = (windowed.block as PacketBlock).payload.packet;
    expect(pkt.items).toHaveLength(1);
    const val = pkt.items[0].value as NoteEventValue;
    expect(rationalToNumber(val.onset.quarterNotes)).toBe(6);
    expect(rationalToNumber(val.duration.quarterNotes)).toBe(2);
  });
});

describe('M2: Arranger loop guide & Fit-to-data ops', () => {
  it('computes loop bands and seams respecting contentOffset', () => {
    const guide = computeLoopGuide({
      durationQ: 16,
      cycleLengthQ: 4,
      offsetQ: 1,
      pixelsPerQuarter: 20,
      clipOffsetPx: 0,
      clipWidthPx: 320,
    });
    // anchor = -1 qn (-20px), seams at 3, 7, 11, 15 qn => 60, 140, 220, 300 px
    expect(guide.seamsPx).toEqual([60, 140, 220, 300]);
    expect(guide.bands.length).toBeGreaterThanOrEqual(4);
  });

  it('auto-resizes on link by default, skips when fitDuration is false, and fits on demand', () => {
    const notes = makeNotesBlock('n8', [makeNote('a', 0, 1)], {
      lengthQ: 12,
      loopOn: true,
      loopStartQ: 0,
      loopEndQ: 12,
    });
    expect(defaultDurationOfBlock(notes)).toEqual(rational(12));

    const blocks = [
      notes,
      sceneBlock('s1', 'root'),
      collectionBlock('root', ['t1']),
      trackBlock('t1'),
      objectBlock('o1', { start: 0, duration: 4, primaryDataRef: null, trackRef: { id: 't1' } }),
    ];

    const linkedFit = setPrimaryDataWithFit(blocks, 'o1', 'n8');
    expect(linkedFit.ok).toBe(true);
    if (linkedFit.ok) {
      expect(objectDataOf(linkedFit.blocks.find((b) => b.id === 'o1'))?.timeSpan.duration).toEqual(
        rational(12)
      );
    }

    const linkedKeep = setPrimaryDataWithFit(blocks, 'o1', 'n8', { fitDuration: false });
    expect(linkedKeep.ok).toBe(true);
    if (linkedKeep.ok) {
      expect(objectDataOf(linkedKeep.blocks.find((b) => b.id === 'o1'))?.timeSpan.duration).toEqual(
        rational(4)
      );
      const fitted = fitObjectToData(linkedKeep.blocks, 'o1');
      expect(fitted.ok).toBe(true);
      if (fitted.ok) {
        expect(objectDataOf(fitted.blocks.find((b) => b.id === 'o1'))?.timeSpan.duration).toEqual(
          rational(12)
        );
      }
    }
  });
});
