import { describe, expect, it } from 'vitest';
import { edoPitch, monzoPitch, pitchFromMidicents } from '../../lib/pitch-output/pitch';
import type { NoteEventValue } from './melodicization';
import { packet, type DataItem } from './model';
import { rationalFromNumber } from './musicalTime';
import {
  DEFAULT_RHYTHM_VOICE_COUNT,
  DEFAULT_VOICE_MIDICENTS,
  MAX_RHYTHM_VOICE_COUNT,
  buildRhythmRollRows,
  defaultEditorModeForPacket,
  parseRatioGrid,
  ratioGridSourceFor,
  voiceFromItemProvenance,
  withRhythmVoiceProvenance,
} from './rhythmRollModel';
import { buildTuningRollRows, parseLabActiveField } from './tuningRows';

function note(
  id: string,
  onset: number,
  midicents: number,
  provenance: DataItem['provenance'] = []
): DataItem<NoteEventValue> {
  return {
    id,
    value: {
      onset: { quarterNotes: rationalFromNumber(onset) },
      interOnset: { quarterNotes: rationalFromNumber(0.5) },
      duration: { quarterNotes: rationalFromNumber(0.5) },
      pitches: [pitchFromMidicents(midicents)],
      velocity: 0.8,
    },
    label: id,
    provenance,
  };
}

describe('parseRatioGrid & ratioGridSourceFor', () => {
  it('parses valid P:Q ratio strings in 1..32 and rejects malformed values', () => {
    expect(parseRatioGrid('3:4')).toEqual({ numerator: 3, denominator: 4, label: '3:4' });
    expect(parseRatioGrid(' 5 : 3 ')).toEqual({ numerator: 5, denominator: 3, label: '5:3' });
    expect(parseRatioGrid('0:4')).toBeNull();
    expect(parseRatioGrid('3:33')).toBeNull();
    expect(parseRatioGrid('3/4')).toBeNull();
    expect(parseRatioGrid(null)).toBeNull();
  });

  it('generates bar, primary cross-ratio, and secondary subdivision lines per bar and per beat', () => {
    const perBar = ratioGridSourceFor('4/4', { numerator: 3, denominator: 4, label: '3:4' }, 'bar');
    expect(perBar.gridUnit).toBeCloseTo(4 / 3, 6);
    // Snaps to BOTH 3-per-bar (4/3, 8/3) AND 4-per-bar (1, 2, 3) guides
    expect(perBar.snapQuarters(1.03, 'nearest')).toBeCloseTo(1, 6);
    expect(perBar.snapQuarters(1.31, 'nearest')).toBeCloseTo(4 / 3, 6);
    expect(perBar.snapQuarters(1.4, 'floor')).toBeCloseTo(4 / 3, 6);
    expect(perBar.snapQuarters(1.1, 'floor')).toBeCloseTo(1, 6);
    const barLines = perBar.gridLines(0, 4, 80, 8);
    expect(barLines.some((line) => line.kind === 'bar' && Math.abs(line.at - 0) < 1e-6)).toBe(true);
    expect(
      barLines.some(
        (line) => Math.abs(line.at - 4 / 3) < 1e-6 && !line.subdivision && line.label === '1/3'
      )
    ).toBe(true);
    expect(barLines.some((line) => Math.abs(line.at - 1) < 1e-6 && line.subdivision)).toBe(true);

    const perBeat = ratioGridSourceFor(
      '4/4',
      { numerator: 5, denominator: 4, label: '5:4' },
      'beat'
    );
    expect(perBeat.gridUnit).toBeCloseTo(1 / 5, 6);
    const beatLines = perBeat.gridLines(0, 2, 160, 8);
    expect(beatLines.some((line) => Math.abs(line.at - 0.2) < 1e-6 && line.label === '1/5')).toBe(
      true
    );
    expect(beatLines.some((line) => Math.abs(line.at - 0.25) < 1e-6 && line.subdivision)).toBe(
      true
    );
  });

  it('thins crowded cross-ratio lines when zoomed out', () => {
    const fine = ratioGridSourceFor('4/4', { numerator: 7, denominator: 4, label: '7:4' }, 'beat');
    const zoomedOut = fine.gridLines(0, 16, 12, 32);
    expect(zoomedOut.every((line) => line.kind === 'bar' || !line.label)).toBe(true);
  });
});

describe('provenance voice detection & RhythmRollModel', () => {
  it('groups interference generators and dedicated Gen 1 + 2 coincidences cleanly', () => {
    const p = packet('events', 'note', [
      note('a', 0, 6000, [
        {
          sourceNodeInstance: 'interference',
          sourceItemIds: ['g0', 'g1'],
          transformation: 'interference-resultant',
          parameters: { generatorIndices: [0, 1] },
        },
      ]),
      note('b', 1, 6000, [
        {
          sourceNodeInstance: 'interference',
          sourceItemIds: ['g0'],
          transformation: 'interference-resultant',
          parameters: { generatorIndices: [0] },
        },
      ]),
      note('c', 1.333, 6000, [
        {
          sourceNodeInstance: 'interference',
          sourceItemIds: ['g1'],
          transformation: 'interference-resultant',
          parameters: { generatorIndices: [1] },
        },
      ]),
    ]);

    expect(defaultEditorModeForPacket(p)).toBe('rhythm');
    const model = buildRhythmRollRows(p);
    expect(model.rowIdByItemId.get('a')).toBe('gen:0+1');
    expect(model.rowIdByItemId.get('b')).toBe('gen:0');
    expect(model.rowIdByItemId.get('c')).toBe('gen:1');
    expect(model.voices.map((v) => v.label)).toEqual(['Gen 1', 'Gen 2', 'Gen 1 + 2']);
    expect(model.rows.rowCount).toBe(3);
    expect(model.rows.gutterWidth).toBe(112);
  });

  it('folds empty blocks to 1 lane, supports + Voice, and assigns distinct default pitches', () => {
    const blank = packet('events', 'note', []);
    expect(defaultEditorModeForPacket(blank)).toBe('pitch');

    const one = buildRhythmRollRows(blank);
    expect(one.rows.rowCount).toBe(DEFAULT_RHYTHM_VOICE_COUNT);
    expect(one.voices.map((v) => v.label)).toEqual(['1']);

    const model = buildRhythmRollRows(blank, { extraVoices: 2 });
    expect(model.rows.rowCount).toBe(DEFAULT_RHYTHM_VOICE_COUNT + 2);
    expect(model.voices.map((v) => v.label)).toEqual(['1', '2', '3']);
    expect(model.voices.slice(0, 3).map((v) => v.defaultMidicents)).toEqual(
      DEFAULT_VOICE_MIDICENTS.slice(0, 3)
    );

    const capped = buildRhythmRollRows(blank, { extraVoices: 50 });
    expect(capped.rows.rowCount).toBe(MAX_RHYTHM_VOICE_COUNT);
  });

  it('gives explicit rhythm-voice provenance precedence over upstream tags and folds melodic packets to populated pitches only', () => {
    const melodic = packet('events', 'note', [note('m1', 0, 6000), note('m2', 1, 6700)]);
    expect(defaultEditorModeForPacket(melodic)).toBe('pitch');
    const melModel = buildRhythmRollRows(melodic);
    expect(melModel.rows.rowCount).toBe(2);
    expect(melModel.voices.map((v) => v.label)).toEqual(['1', '2']);
    expect(melModel.rows.rowAt(0).sublabel).toBe('C4');
    expect(melModel.rows.rowAt(1).sublabel).toBe('G4');

    const tagged = withRhythmVoiceProvenance(
      [
        {
          sourceNodeInstance: 'interference',
          sourceItemIds: ['g0'],
          transformation: 'interference-resultant',
          parameters: { generatorIndices: [0] },
        },
      ],
      { id: 'voice:3', label: '3', order: 1003 }
    );
    expect(voiceFromItemProvenance({ provenance: tagged })?.id).toBe('voice:3');
    expect(defaultEditorModeForPacket(packet('events', 'note', [note('t', 0, 3600, tagged)]))).toBe(
      'rhythm'
    );
  });

  it('assigns exact canonical Pitch from active non-12-EDO tuning to new voice slots', () => {
    const lab = parseLabActiveField(
      JSON.stringify({
        active: 0,
        list: [
          {
            id: 't1',
            name: '5-limit',
            snap: {
              gen: 'harmonic',
              rep: '2/1',
              h: 4,
              mask: Array(25).fill(true),
              selCents: [0, 386.313714, 701.955001, 968.825906],
            },
          },
        ],
      })
    )!;
    const jiTuning = buildTuningRollRows({
      source: 'lab-field',
      folded: false,
      projectEdo: 12,
      projectPitchSetPcs: [],
      labField: lab,
    }).rows;
    const jiModel = buildRhythmRollRows(packet('events', 'note', []), {
      extraVoices: 1,
      tuningRows: jiTuning,
    });
    expect(jiModel.voices[0].defaultPitch).toEqual(monzoPitch({}));
    expect(jiModel.voices[1].defaultPitch).toEqual(monzoPitch({ '2': -2, '5': 1 }));
    expect(jiModel.rows.rowAt(0).sublabel).toBe('1/1');
    expect(jiModel.rows.rowAt(1).sublabel).toBe('5/4');

    const edo19 = buildTuningRollRows({
      source: 'project-edo',
      folded: false,
      projectEdo: 19,
      projectPitchSetPcs: [0, 6, 11],
      labField: null,
    }).rows;
    const edoModel = buildRhythmRollRows(packet('events', 'note', []), {
      extraVoices: 1,
      tuningRows: edo19,
    });
    expect(edoModel.voices[0].defaultPitch).toEqual(edoPitch(19, 0));
    expect(edoModel.voices[1].defaultPitch).toEqual(edoPitch(19, 6));
    expect(edoModel.rows.rowAt(1).sublabel).toBe('E4');
  });

  it('defaults melodicized Notes blocks with upstream rhythm provenance to Pitch mode', () => {
    const upInterference = {
      sourceNodeInstance: 'interference',
      sourceItemIds: ['g0'],
      transformation: 'interference-resultant',
      parameters: { generatorIndices: [0] },
    };
    const multiPitch = packet('events', 'note', [
      note('n1', 0, 6000, [upInterference]),
      note('n2', 1, 6400, [upInterference]),
      note('n3', 2, 6700, [upInterference]),
    ]);
    expect(defaultEditorModeForPacket(multiPitch)).toBe('pitch');

    const explicitMelodicization = packet('events', 'note', [
      note('m1', 0, 6000, [
        upInterference,
        { sourceNodeInstance: 'mel', sourceItemIds: ['m1'], transformation: 'melodicization' },
      ]),
    ]);
    expect(defaultEditorModeForPacket(explicitMelodicization)).toBe('pitch');
  });
});
