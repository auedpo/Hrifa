import { describe, expect, it } from 'vitest';
import { defaultPianoRollView } from '../../../components/PianoRoll';
import { pitchFromMidicents } from '../../../lib/pitch-output/pitch';
import type { NoteEventValue } from '../melodicization';
import { packet, type DataItem, type DataPacket } from '../model';
import { musicalDuration, musicalPosition, rationalFromNumber } from '../musicalTime';
import { selectIds } from '../noteSelection';
import {
  bandAfterHistory,
  currentSelection,
  describeNote,
  mergedSelection,
  noteAtCell,
  openingView,
  sameRange,
  type BandMove,
} from './notesEditorController';

function noteItem(
  id: string,
  start: number,
  duration: number,
  midicents: number
): DataItem<NoteEventValue> {
  const onset = rationalFromNumber(start);
  const length = rationalFromNumber(duration);
  return {
    id,
    value: {
      onset: { quarterNotes: onset },
      interOnset: { quarterNotes: length },
      duration: { quarterNotes: length },
      pitches: [pitchFromMidicents(midicents)],
      velocity: 0.8,
    },
    label: id,
    provenance: [],
  };
}

function notePacket(items: DataItem<NoteEventValue>[], extent = 8): DataPacket {
  return {
    ...packet('events', 'note', items),
    frame: {
      topology: 'linear',
      unit: 'quarterNote',
      extent,
      origin: 0,
      musicalExtent: musicalDuration(extent),
      musicalOrigin: musicalPosition(0),
    },
  };
}

describe('notesEditorController', () => {
  it('openingView frames middle C for blank packets and defaults non-empty packets', () => {
    const empty = notePacket([]);
    expect(openingView(empty)).toEqual({
      ...defaultPianoRollView,
      framed: true,
      scrollTop: (127 - 72) * defaultPianoRollView.pixelsPerSemitone,
    });

    const populated = notePacket([noteItem('n1', 0, 1, 6000)]);
    expect(openingView(populated)).toBe(defaultPianoRollView);
  });

  it('sameRange and bandAfterHistory restore bands across undo/redo when items match', () => {
    const a = [noteItem('n1', 0, 1, 6000)];
    const b = [noteItem('n1', 2, 1, 6000)];
    const move: BandMove = {
      beforeItems: a,
      afterItems: b,
      before: { start: 0, end: 1 },
      after: { start: 2, end: 3 },
    };
    expect(sameRange({ start: 0, end: 1 }, { start: 0, end: 1 })).toBe(true);
    expect(sameRange({ start: 0, end: 1 }, { start: 0, end: 1.5 })).toBe(false);

    // Undo: packet has beforeItems while band is still at after -> restores before.
    expect(bandAfterHistory([move], notePacket(a), { start: 2, end: 3 })).toEqual({
      start: 0,
      end: 1,
    });
    // Redo: packet has afterItems while band is still at before -> restores after.
    expect(bandAfterHistory([move], notePacket(b), { start: 0, end: 1 })).toEqual({
      start: 2,
      end: 3,
    });
    // Unrelated items leave band unchanged.
    expect(
      bandAfterHistory([move], notePacket([noteItem('n2', 4, 1, 6200)]), { start: 0, end: 1 })
    ).toEqual({
      start: 0,
      end: 1,
    });
  });

  it('mergedSelection maps merged note ids to survivors while preserving time spans', () => {
    const pkt = notePacket([noteItem('s1', 0, 2, 6000)]);
    const survivors = new Map([['old1', 's1']]);

    const noteSel = mergedSelection(
      { ids: ['old1', 'missing'], range: { start: 0, end: 1 } },
      pkt,
      survivors
    );
    expect(noteSel.ids).toEqual(['s1']);
    expect(noteSel.range).toEqual({ start: 0, end: 2 });

    const timeSel = mergedSelection(
      { ids: ['old1'], range: { start: 0, end: 4 }, kind: 'time' },
      pkt,
      survivors
    );
    expect(timeSel).toEqual({ ids: ['s1'], range: { start: 0, end: 4 }, kind: 'time' });
  });

  it('currentSelection updates time selections against moved/edited packets', () => {
    const p1 = notePacket([noteItem('n1', 0, 1, 6000)]);
    const p2 = notePacket([noteItem('n1', 2, 1, 6000), noteItem('n2', 2.5, 1, 6400)]);
    const state = {
      selection: { ids: ['n1'], range: { start: 2, end: 4 }, kind: 'time' as const },
      basis: p1,
      moves: [],
    };
    const next = currentSelection(state, p2);
    expect(next).toEqual({
      ids: ['n1', 'n2'],
      range: { start: 2, end: 4 },
      kind: 'time',
    });

    const noteState = {
      selection: selectIds(p1, ['n1']),
      basis: p1,
      moves: [],
    };
    expect(currentSelection(noteState, p2).ids).toEqual(['n1']);
  });

  it('describeNote formats pitch, bar/beat position, and order, or empty string if absent', () => {
    const pkt = notePacket([noteItem('n1', 0, 1, 6000), noteItem('n2', 2, 1, 6400)]);
    expect(describeNote(pkt, 'n2', '4/4')).toBe('E4 at bar 1 beat 3, selected, 2 of 2');
    expect(describeNote(pkt, 'missing', '4/4')).toBe('');
  });

  it('noteAtCell matches within 50 midicents, overlaps the cell, and picks nearest start', () => {
    const notes = [
      { id: 'b', label: 'C4', start: 2, duration: 2, pitchMidicents: 6020 },
      { id: 'a', label: 'C4', start: 1, duration: 2, pitchMidicents: 6000 },
      { id: 'far', label: 'G4', start: 1.5, duration: 1, pitchMidicents: 6700 },
    ];
    // Overlap check on [1.5, 2.5): |2 - 1.5| == |1 - 1.5| == 0.5 -> tie breaks to smaller start ('a')
    expect(noteAtCell(notes, { pitchMidicents: 6000, start: 1.5, step: 1 })?.id).toBe('a');
    // At start = 2.5, 'b' (start 2) is closer than 'a' (start 1)
    expect(noteAtCell(notes, { pitchMidicents: 6000, start: 2.5, step: 1 })?.id).toBe('b');
  });
});
