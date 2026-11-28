import { describe, expect, it, vi } from 'vitest';
import { centsPitch, edoPitch, monzoPitch, pitchEquals } from '../../lib/pitch-output/pitch';
import { packet } from './model';
import {
  LAB_TABS_STORAGE_KEY,
  buildTuningRollRows,
  formatTuningPitchLabel,
  parseLabActiveField,
  readLabActiveField,
  tuningRowMarkerFor,
} from './tuningRows';

describe('formatTuningPitchLabel & tuningRowMarkerFor', () => {
  it('formats monzos as ratio (+/- octave) by default and unfolded reduced ratio when opted in', () => {
    const unison = monzoPitch({});
    const fifth = monzoPitch({ '2': -1, '3': 1 });
    const fifthUp = monzoPitch({ '3': 1 }); // 3/1 = 3/2 +1
    const fifthDown = monzoPitch({ '2': -2, '3': 1 }); // 3/4 = 3/2 -1
    const majorThirdUp = monzoPitch({ '2': -1, '5': 1 }); // 5/2 = 5/4 +1

    expect(formatTuningPitchLabel(unison)).toBe('1/1');
    expect(formatTuningPitchLabel(fifth)).toBe('3/2');
    expect(formatTuningPitchLabel(fifthUp)).toBe('3/2 +1');
    expect(formatTuningPitchLabel(fifthDown)).toBe('3/2 -1');
    expect(formatTuningPitchLabel(majorThirdUp)).toBe('5/4 +1');

    expect(formatTuningPitchLabel(fifthUp, { unfoldedRatio: true })).toBe('3/1');
    expect(formatTuningPitchLabel(fifthDown, { unfoldedRatio: true })).toBe('3/4');
    expect(formatTuningPitchLabel(majorThirdUp, { unfoldedRatio: true })).toBe('5/2');

    // Falls back safely to ratio (+/- octave) when unfolded integers exceed Number.MAX_SAFE_INTEGER
    const hugeShifted = monzoPitch({ '3': 40, '2': -60 }); // +3 octaves -> numerator > MAX_SAFE_INTEGER
    expect(formatTuningPitchLabel(hugeShifted, { unfoldedRatio: true })).toBe(
      formatTuningPitchLabel(hugeShifted, { unfoldedRatio: false })
    );
    expect(formatTuningPitchLabel(hugeShifted, { unfoldedRatio: true })).toMatch(/ \+3$/);
  });

  it('formats EDO and cents pitches concisely', () => {
    expect(formatTuningPitchLabel(edoPitch(19, 0))).toBe('C4');
    expect(formatTuningPitchLabel(edoPitch(19, -5))).toBe('A3');
    expect(formatTuningPitchLabel(edoPitch(12, 4))).toBe('E4');
    expect(formatTuningPitchLabel(centsPitch(702))).toBe('G4 +2c');
  });

  it('derives prime-limit markers for monzo, EDO, and cents pitches', () => {
    expect(tuningRowMarkerFor(monzoPitch({}))).toBe('root');
    expect(tuningRowMarkerFor(monzoPitch({ '2': 2 }))).toBe('root');
    expect(tuningRowMarkerFor(monzoPitch({ '2': -1, '3': 1 }))).toBe('prime-3');
    expect(tuningRowMarkerFor(monzoPitch({ '2': -2, '3': 1, '5': 1 }))).toBe('prime-5');
    expect(tuningRowMarkerFor(monzoPitch({ '2': -2, '7': 1 }))).toBe('prime-7');
    expect(tuningRowMarkerFor(monzoPitch({ '2': -3, '11': 1 }))).toBe('prime-high');
    expect(tuningRowMarkerFor(edoPitch(31, 18))).toBe('edo');
    expect(tuningRowMarkerFor(centsPitch(350))).toBe('none');
  });
});

describe('parseLabActiveField & readLabActiveField', () => {
  const fullMask = Array(25).fill(true);

  it('reconstructs harmonic, lattice box/diamond/genus, cps, custom, relative, edo, and composite tabs', () => {
    const payload = {
      active: 0,
      list: [
        {
          id: 't1',
          name: 'Harmonic 4..7',
          snap: {
            gen: 'harmonic',
            rep: '2/1',
            h: 4,
            mask: fullMask,
            selCents: [0, 386.313714, 701.955],
          },
        },
        {
          id: 't2',
          name: 'Euler 45',
          snap: {
            gen: 'additive',
            rep: '2/1',
            shape: 'genus',
            genusN: '45',
            mask: fullMask,
            selCents: [],
          },
        },
        {
          id: 't3',
          name: 'Relative',
          snap: {
            gen: 'relative',
            rep: '2/1',
            notes: ['1/1', '3/2', '5/4'],
            mask: fullMask,
            selCents: [0],
          },
        },
        {
          id: 't4',
          name: 'Frozen Composite',
          snap: {
            gen: 'composite',
            rep: '2/1',
            mask: fullMask,
            selCents: [0, 701.955],
            snap: {
              id: 1,
              name: 'Comp 1',
              rep: { m: { '2': 1 }, c: 1200 },
              notes: [
                { m: {}, c: 0 },
                { m: { '2': -1, '3': 1 }, c: 701.9550008653874 },
              ],
            },
          },
        },
      ],
    };

    const harm = parseLabActiveField(JSON.stringify(payload));
    expect(harm?.tabName).toBe('Harmonic 4..7');
    expect(harm?.field.length).toBe(4);
    expect(harm?.subsetCents).toEqual([0, 386.313714, 701.955]);

    const genus = parseLabActiveField(JSON.stringify({ ...payload, active: 1 }));
    expect(genus?.field.length).toBe(6);

    const rel = parseLabActiveField(JSON.stringify({ ...payload, active: 2 }));
    expect(rel?.field.length).toBe(3);

    const comp = parseLabActiveField(JSON.stringify({ ...payload, active: 3 }));
    expect(comp?.tabName).toBe('Frozen Composite');
    expect(comp?.field.length).toBe(2);
  });

  it('never throws or writes to storage when JSON is missing or damaged', () => {
    expect(parseLabActiveField(null)).toBeNull();
    expect(parseLabActiveField('{broken')).toBeNull();
    expect(parseLabActiveField(JSON.stringify({ active: 0, list: [] }))).toBeNull();

    const getItem = vi.fn(() => '{broken');
    const setItem = vi.fn();
    const storage = { getItem, setItem } as unknown as Storage;
    expect(readLabActiveField(storage)).toBeNull();
    expect(getItem).toHaveBeenCalledWith(LAB_TABS_STORAGE_KEY);
    expect(setItem).not.toHaveBeenCalled();
  });
});

describe('buildTuningRollRows', () => {
  const labSnapshot = parseLabActiveField(
    JSON.stringify({
      active: 0,
      list: [
        {
          id: 't1',
          name: '5-limit Harmonic',
          snap: {
            gen: 'harmonic',
            rep: '2/1',
            h: 4,
            mask: Array(25).fill(true),
            selCents: [0, 386.313714, 701.955001],
          },
        },
      ],
    })
  )!;

  it('returns undefined rows for 12-edo so PianoRoll uses DEFAULT_12EDO_ROWS', () => {
    const res = buildTuningRollRows({
      source: '12-edo',
      folded: true,
      projectEdo: 19,
      projectPitchSetPcs: [0, 6, 11],
      labField: labSnapshot,
    });
    expect(res.rows).toBeUndefined();
    expect(res.activeSource).toBe('12-edo');
    expect(res.notice).toBeNull();
  });

  it('builds descending project EDO rows with exact EdoPitch and highlights / folds by project pitch set', () => {
    const full = buildTuningRollRows({
      source: 'project-edo',
      folded: false,
      projectEdo: 19,
      projectPitchSetPcs: [0, 6, 11],
      labField: null,
    });
    expect(full.rows?.kind).toBe('tuning');
    expect(full.rows?.rowAt(0).pitchMidicents).toBeGreaterThan(
      full.rows!.rowAt(full.rows!.rowCount - 1).pitchMidicents
    );
    const unisonIdx = full.rows!.rowIndexFor({ pitchMidicents: 6000, pitch: edoPitch(19, 0) });
    expect(full.rows!.rowAt(unisonIdx).tone).toBe('root');
    expect(full.rows!.rowAt(unisonIdx).label).toBe('C4');
    expect(full.rows!.rowAt(unisonIdx).sublabel).toBe('step 0');

    const folded = buildTuningRollRows({
      source: 'project-edo',
      folded: true,
      projectEdo: 19,
      projectPitchSetPcs: [0, 6, 11],
      labField: null,
    });
    expect(folded.effectiveFolded).toBe(true);
    expect(folded.rows!.rowCount).toBe(3 * 9); // 3 subset pcs tiled across octaves -4..+4
  });

  it('builds Lab Field rows with prime markers, Full vs Folded, and empty-subset fallback notice', () => {
    const full = buildTuningRollRows({
      source: 'lab-field',
      folded: false,
      projectEdo: 12,
      projectPitchSetPcs: [],
      labField: labSnapshot,
    });
    const fifthIdx = full.rows!.rowIndexFor({
      pitchMidicents: 6701.955,
      pitch: monzoPitch({ '2': -1, '3': 1 }),
    });
    expect(full.rows!.rowAt(fifthIdx).label).toBe('3/2');
    expect(full.rows!.rowAt(fifthIdx).marker).toBe('prime-3');
    expect(full.rows!.rowAt(fifthIdx).tone).toBe('subset');
    expect(pitchEquals(full.rows!.rowAt(fifthIdx).pitch!, monzoPitch({ '2': -1, '3': 1 }))).toBe(
      true
    );

    const septimalIdx = full.rows!.rowIndexFor({
      pitchMidicents: 6968.8259,
      pitch: monzoPitch({ '2': -2, '7': 1 }),
    });
    expect(full.rows!.rowAt(septimalIdx).label).toBe('7/4');
    expect(full.rows!.rowAt(septimalIdx).marker).toBe('prime-7');
    expect(full.rows!.rowAt(septimalIdx).tone).toBe('field');

    const fifthUpIdx = full.rows!.rowIndexFor({
      pitchMidicents: 7901.955,
      pitch: monzoPitch({ '3': 1 }),
    });
    expect(full.rows!.rowAt(fifthUpIdx).label).toBe('3/2 +1');

    const unfolded = buildTuningRollRows({
      source: 'lab-field',
      folded: false,
      unfoldedRatioLabels: true,
      projectEdo: 12,
      projectPitchSetPcs: [],
      labField: labSnapshot,
    });
    expect(unfolded.rows!.rowAt(fifthUpIdx).label).toBe('3/1');

    const folded = buildTuningRollRows({
      source: 'lab-field',
      folded: true,
      projectEdo: 12,
      projectPitchSetPcs: [],
      labField: labSnapshot,
    });
    expect(folded.effectiveFolded).toBe(true);
    expect(folded.rows!.rowCount).toBeLessThan(full.rows!.rowCount);

    // Empty subset in Folded falls back cleanly to Full Field with a quiet status note
    const noSubset = buildTuningRollRows({
      source: 'lab-field',
      folded: true,
      projectEdo: 12,
      projectPitchSetPcs: [],
      labField: { ...labSnapshot, subsetCents: [] },
    });
    expect(noSubset.effectiveFolded).toBe(false);
    expect(noSubset.rows!.rowCount).toBe(full.rows!.rowCount);
    expect(noSubset.notice).toMatch(/No subset selected in Lab/i);
  });

  it('falls back to 12-EDO with a status note when Desk Pitch set block is missing or empty', () => {
    const emptyBlock = {
      id: 'ps1',
      name: 'Empty Set',
      packet: packet('list', 'pitch', []),
    };
    const res = buildTuningRollRows({
      source: 'desk-pitch-set',
      folded: true,
      projectEdo: 12,
      projectPitchSetPcs: [],
      labField: null,
      deskPitchSetBlock: emptyBlock,
    });
    expect(res.rows).toBeUndefined();
    expect(res.activeSource).toBe('12-edo');
    expect(res.notice).toMatch(/Empty Set.*empty/i);
  });
});
