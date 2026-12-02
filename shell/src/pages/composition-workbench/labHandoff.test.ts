import { describe, expect, it } from 'vitest';
import { REF_HZ_C4 } from '../../lib/pitch-output/monzo';
import { centsPitch, monzoPitch, pitchToHz } from '../../lib/pitch-output/pitch';
import { eventFrequencyHz } from './audio/eventFrequency';
import { createNotePacketPerformancePlan } from './audio/performancePlans';
import { acceptsDataBlocks } from './dataBlock';
import './dataBlocks/types';
import {
  buildNotesBlockFromLabChord,
  LAB_CHORD_SHELF_KEY,
  labChordToPitches,
  parseLabChordShelf,
  readLabChordShelf,
  type LabShelfChord,
} from './labHandoff';
import type { NoteEventValue } from './melodicization';
import type { DataPacket } from './model';
import { defaultMusicalTimeline, rational } from './musicalTime';
import { isNoteItem } from './notesEdits';
import { readNotesProperties } from './notesProperties';

// 10001/10000 = 10001 / (2^4 * 5^4) = 73 * 137 / (2^4 * 5^4)
const MONZO_10001_10000 = { '2': -4, '5': -4, '73': 1, '137': 1 };
// 81/80 = 3^4 / (2^4 * 5)
const MONZO_81_80 = { '2': -4, '3': 4, '5': -1 };
// 3/2 fifth
const MONZO_3_2 = { '2': -1, '3': 1 };
// 243/160 = (3/2) * (81/80)
const MONZO_243_160 = { '2': -5, '3': 5, '5': -1 };

function centsOf(ratio: number) {
  return 1200 * Math.log2(ratio);
}

describe('Harmonic Field Lab -> Workbench handoff (M3a)', () => {
  describe('parseLabChordShelf & readLabChordShelf', () => {
    it('parses valid chordshelf.v1 JSON without mutating storage', () => {
      const payload = JSON.stringify({
        version: 1,
        next: 2,
        chords: [
          {
            id: 'c1',
            name: '10001 comma',
            pitches: [
              { m: {}, c: 0 },
              { m: MONZO_10001_10000, c: centsOf(10001 / 10000) },
            ],
            template: '1/1 : 10001/10000',
            rootDeg: 0,
            pattern: null,
            tail: null,
            tol: 10,
            date: '2026-11-27T00:00:00Z',
            refHz: REF_HZ_C4,
            frame: 'parallel',
            parent: null,
            source: null,
          },
        ],
      });
      const storage = {
        getItem: (key: string) => (key === LAB_CHORD_SHELF_KEY ? payload : null),
      };
      const chords = readLabChordShelf(storage);
      expect(chords).toHaveLength(1);
      expect(chords[0]).toMatchObject({
        id: 'c1',
        name: '10001 comma',
        frame: 'parallel',
        refHz: REF_HZ_C4,
        template: '1/1 : 10001/10000',
      });
      expect(chords[0].pitches[1].m).toEqual(MONZO_10001_10000);
    });

    it('returns [] for null, corrupt JSON, wrong version, or damaged/empty entries', () => {
      expect(parseLabChordShelf(null)).toEqual([]);
      expect(parseLabChordShelf('')).toEqual([]);
      expect(parseLabChordShelf('{not valid json')).toEqual([]);
      expect(parseLabChordShelf(JSON.stringify({ version: 2, chords: [] }))).toEqual([]);
      expect(
        parseLabChordShelf(
          JSON.stringify({
            version: 1,
            chords: [
              null,
              { id: '', name: 'missing id', pitches: [{ m: {}, c: 0 }] },
              { id: 'c1', name: 'empty pitches', pitches: [] },
              { id: 'c2', name: 'bad cents', pitches: [{ m: {}, c: null }] },
              { id: 'c3', name: 'bad monzo', pitches: [{ m: { 2: 1.5 }, c: 0 }] },
              {
                id: 'c4',
                name: '   ',
                pitches: [{ m: {}, c: 0 }],
                frame: 'unknown',
                refHz: -5,
              },
            ],
          })
        )
      ).toEqual([
        {
          id: 'c4',
          name: 'Lab chord',
          pitches: [{ m: {}, c: 0 }],
          frame: 'parallel',
          refHz: REF_HZ_C4,
          date: '',
          template: null,
        },
      ]);
      expect(
        readLabChordShelf({
          getItem: () => {
            throw new Error('storage blocked');
          },
        })
      ).toEqual([]);
    });
  });

  describe('labChordToPitches', () => {
    it('keeps exact 10001/10000 and 81/80 monzos in relative mode and shifts to 1/1 in parallel mode', () => {
      const shiftedComma: Pick<LabShelfChord, 'pitches'> = {
        pitches: [
          { m: MONZO_3_2, c: centsOf(3 / 2) },
          { m: MONZO_243_160, c: centsOf(243 / 160) },
          {
            m: { '2': -5, '3': 1, '5': -4, '73': 1, '137': 1 },
            c: centsOf((3 / 2) * (10001 / 10000)),
          },
        ],
      };

      const relative = labChordToPitches(shiftedComma, 'relative');
      expect(relative).toEqual([
        monzoPitch(MONZO_3_2),
        monzoPitch(MONZO_243_160),
        monzoPitch({ '2': -5, '3': 1, '5': -4, '73': 1, '137': 1 }),
      ]);
      expect(pitchToHz(relative[0])).toBeCloseTo(REF_HZ_C4 * (3 / 2), 12);
      expect(pitchToHz(relative[1])).toBeCloseTo(REF_HZ_C4 * (243 / 160), 12);
      expect(pitchToHz(relative[2])).toBeCloseTo(REF_HZ_C4 * (3 / 2) * (10001 / 10000), 12);

      const parallel = labChordToPitches(shiftedComma, 'parallel');
      expect(parallel).toEqual([
        monzoPitch({}),
        monzoPitch(MONZO_81_80),
        monzoPitch(MONZO_10001_10000),
      ]);
      expect(pitchToHz(parallel[0])).toBeCloseTo(REF_HZ_C4, 12);
      expect(pitchToHz(parallel[1])).toBeCloseTo(REF_HZ_C4 * (81 / 80), 12);
      expect(pitchToHz(parallel[2])).toBeCloseTo(REF_HZ_C4 * (10001 / 10000), 12);
    });

    it('handles mixed monzo and cents-only pitches in relative and parallel frames', () => {
      const mixed: Pick<LabShelfChord, 'pitches'> = {
        pitches: [
          { m: MONZO_3_2, c: 701.955 },
          { m: null, c: 1101.955 },
          { m: { '2': 1 }, c: 1200 },
        ],
      };

      expect(labChordToPitches(mixed, 'relative')).toEqual([
        monzoPitch(MONZO_3_2),
        centsPitch(1101.955),
        monzoPitch({ '2': 1 }),
      ]);
      const mixedParallel = labChordToPitches(mixed, 'parallel');
      expect(mixedParallel[0]).toEqual(monzoPitch({}));
      expect(mixedParallel[1]).toEqual(centsPitch(1101.955 - 701.955));
      expect(mixedParallel[1].kind === 'cents' && mixedParallel[1].cents).toBeCloseTo(400, 10);
      expect(mixedParallel[2]).toEqual(monzoPitch({ '2': 2, '3': -1 }));

      const irrationalRoot: Pick<LabShelfChord, 'pitches'> = {
        pitches: [
          { m: null, c: 200 },
          { m: MONZO_3_2, c: 701.955 },
        ],
      };
      expect(labChordToPitches(irrationalRoot, 'parallel')).toEqual([
        centsPitch(0),
        centsPitch(701.955 - 200),
      ]);
    });
  });

  describe('buildNotesBlockFromLabChord', () => {
    it('copies the project time signature and subdivision (W-149, M14 review)', () => {
      const chord: LabShelfChord = {
        id: 'c2',
        name: 'Plain',
        pitches: [{ m: {}, c: 0 }],
        frame: 'parallel',
        refHz: REF_HZ_C4,
        date: '2026-11-27T00:00:00Z',
        template: null,
      };
      const block = buildNotesBlockFromLabChord(chord, {
        id: 'block-lab-2',
        createdAt: '2026-11-27T00:00:00Z',
        timeSignature: '5/4',
        subdivision: 3,
      });
      const properties = readNotesProperties(block.payload.packet);
      expect(properties.timeSignature).toBe('5/4');
      expect(properties.subdivision).toBe(3);
    });

    it('builds a valid Notes data-block whose 10001/10000 and 81/80 monzos play end-to-end at Float64 Hz', () => {
      const chord: LabShelfChord = {
        id: 'c1',
        name: 'Slow Comma',
        pitches: [
          { m: {}, c: 0 },
          { m: MONZO_10001_10000, c: centsOf(10001 / 10000) },
          { m: MONZO_81_80, c: centsOf(81 / 80) },
        ],
        frame: 'parallel',
        refHz: REF_HZ_C4,
        date: '2026-11-27T00:00:00Z',
        template: null,
      };
      const block = buildNotesBlockFromLabChord(chord, {
        id: 'block-lab-1',
        createdAt: '2026-11-27T00:00:00Z',
        existingNames: ['Slow Comma'],
        durationQuarters: rational(8),
      });

      expect(block.typeId).toBe('notes');
      expect(block.id).toBe('block-lab-1');
      expect(block.name).toBe('Slow Comma 2');
      expect(acceptsDataBlocks([block])).toBe(true);
      expect(block.payload.packet.items).toHaveLength(1);
      const [item] = block.payload.packet.items;
      expect(isNoteItem(item)).toBe(true);
      const noteValue = item.value as NoteEventValue;
      expect(noteValue.pitches).toEqual([
        monzoPitch({}),
        monzoPitch(MONZO_10001_10000),
        monzoPitch(MONZO_81_80),
      ]);

      const plan = createNotePacketPerformancePlan({
        sourceId: block.id,
        packet: block.payload.packet as DataPacket<NoteEventValue>,
        timeline: defaultMusicalTimeline,
      });
      expect(plan.events).toHaveLength(3);
      expect(eventFrequencyHz(plan.events[0])).toBeCloseTo(REF_HZ_C4, 12);
      expect(eventFrequencyHz(plan.events[1])).toBeCloseTo(REF_HZ_C4 * (10001 / 10000), 12);
      expect(eventFrequencyHz(plan.events[2])).toBeCloseTo(REF_HZ_C4 * (81 / 80), 12);
    });
  });
});
