import { describe, expect, it } from 'vitest';
import { edoPitch, monzoPitch, pitchToMidicents } from '../../lib/pitch-output/pitch';
import { createDiscreteRollRows, DEFAULT_12EDO_ROWS, midiPitchLabel } from './rollRows';

describe('DEFAULT_12EDO_ROWS', () => {
  it('matches the 128-row 12-EDO MIDI semitone mapping', () => {
    expect(DEFAULT_12EDO_ROWS.kind).toBe('piano-12edo');
    expect(DEFAULT_12EDO_ROWS.rowCount).toBe(128);
    expect(DEFAULT_12EDO_ROWS.gutterWidth).toBe(72);

    const c4 = DEFAULT_12EDO_ROWS.rowAt(67);
    expect(c4.midi).toBe(60);
    expect(c4.pitchMidicents).toBe(6000);
    expect(c4.label).toBe('C4');
    expect(c4.tone).toBe('white');
    expect(c4.emphasized).toBe(true);

    const cSharp4 = DEFAULT_12EDO_ROWS.rowAt(66);
    expect(cSharp4.midi).toBe(61);
    expect(cSharp4.tone).toBe('black');
    expect(cSharp4.emphasized).toBe(false);

    expect(DEFAULT_12EDO_ROWS.rowIndexFor({ pitchMidicents: 6000 })).toBe(67);
    expect(DEFAULT_12EDO_ROWS.rowIndexFor({ pitchMidicents: 6050 })).toBeCloseTo(66.5, 6);
    expect(midiPitchLabel(60)).toBe('C4');
  });
});

describe('createDiscreteRollRows', () => {
  const jiRows = createDiscreteRollRows({
    kind: 'tuning',
    gutterWidth: 104,
    rows: [
      {
        id: 'ji:2/1',
        label: '2/1',
        sublabel: 'C5',
        tone: 'root',
        emphasized: true,
        marker: 'root',
        pitchMidicents: 7200,
        pitch: monzoPitch({ 2: 1 }),
      },
      {
        id: 'ji:3/2',
        label: '3/2',
        sublabel: 'G4',
        tone: 'subset',
        marker: 'prime-3',
        pitchMidicents: pitchToMidicents(monzoPitch({ 3: 1, 2: -1 })),
        pitch: monzoPitch({ 3: 1, 2: -1 }),
      },
      {
        id: 'ji:5/4',
        label: '5/4',
        sublabel: 'E4',
        tone: 'subset',
        marker: 'prime-5',
        pitchMidicents: pitchToMidicents(monzoPitch({ 5: 1, 2: -2 })),
        pitch: monzoPitch({ 5: 1, 2: -2 }),
      },
      {
        id: 'ji:9/8',
        label: '9/8',
        sublabel: 'D4',
        tone: 'field',
        marker: 'prime-3',
        pitchMidicents: pitchToMidicents(monzoPitch({ 3: 2, 2: -3 })),
        pitch: monzoPitch({ 3: 2, 2: -3 }),
      },
      {
        id: 'ji:1/1',
        label: '1/1',
        sublabel: 'C4',
        tone: 'root',
        emphasized: true,
        marker: 'root',
        pitchMidicents: 6000,
        pitch: monzoPitch({}),
      },
    ],
  });

  it('matches exact Pitch coordinates and interpolates off-grid pitches between tuning rows', () => {
    expect(jiRows.rowIndexFor({ pitchMidicents: 6000, pitch: monzoPitch({}) })).toBe(4);
    expect(
      jiRows.rowIndexFor({ pitchMidicents: 6701.955, pitch: monzoPitch({ 3: 1, 2: -1 }) })
    ).toBe(1);

    // 12-EDO G4 (6700 mc) sits between 3/2 (row 1, ~6701.955 mc) and 5/4 (row 2, ~6386.314 mc).
    const idx = jiRows.rowIndexFor({ pitchMidicents: 6700, pitch: edoPitch(12, 7) });
    expect(idx).toBeGreaterThan(1);
    expect(idx).toBeLessThan(1.02);
  });

  it('clamps group row deltas and moves notes preserving exact Pitch', () => {
    const chord = [
      { pitchMidicents: 6000, pitch: monzoPitch({}) },
      {
        pitchMidicents: pitchToMidicents(monzoPitch({ 5: 1, 2: -2 })),
        pitch: monzoPitch({ 5: 1, 2: -2 }),
      },
    ];
    // Row 4 and row 2: can move up at most 2 rows (to row 2 and row 0), down at most 0 rows.
    expect(jiRows.clampRowDelta?.(chord, 5)).toBe(2);
    expect(jiRows.clampRowDelta?.(chord, -2)).toBe(0);

    const moved = jiRows.moveNote?.(
      { pitchMidicents: 6000, pitch: monzoPitch({}), label: '1/1' },
      2
    );
    expect(moved).toEqual({
      pitchMidicents: pitchToMidicents(monzoPitch({ 5: 1, 2: -2 })),
      pitch: monzoPitch({ 5: 1, 2: -2 }),
      label: '5/4',
      rowId: 'ji:5/4',
    });
  });

  it('supports named discrete rhythm voice rows matched by rowId', () => {
    const rhythmRows = createDiscreteRollRows({
      kind: 'rhythm',
      gutterWidth: 112,
      rows: [
        { id: 'voice:hat', label: 'Hat', tone: 'voice', marker: 'none', pitchMidicents: 6700 },
        { id: 'voice:snare', label: 'Snare', tone: 'voice', marker: 'none', pitchMidicents: 6400 },
        { id: 'voice:kick', label: 'Kick', tone: 'voice', marker: 'root', pitchMidicents: 6000 },
      ],
    });
    expect(rhythmRows.rowIndexFor({ pitchMidicents: 6000, rowId: 'voice:kick' })).toBe(2);
    expect(
      rhythmRows.moveNote?.({ pitchMidicents: 6000, rowId: 'voice:kick', label: 'Kick' }, 1)
    ).toEqual({
      pitchMidicents: 6400,
      label: 'Snare',
      rowId: 'voice:snare',
    });
  });
});
