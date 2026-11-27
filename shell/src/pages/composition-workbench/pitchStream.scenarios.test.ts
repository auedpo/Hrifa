import { describe, expect, it } from 'vitest';
import { monzoToHz } from '../../lib/pitch-output/monzo';
import { centsPitch, edoPitch, monzoPitch, type Pitch } from '../../lib/pitch-output/pitch';
import { eventFrequencyHz } from './audio/eventFrequency';
import { chordsOnRoot } from './chordInput/chords';
import { chordNotes } from './chordInput/placement';
import { defaultProjectPitchSet } from './compositionSettings';
import type { NoteEventValue } from './melodicization';
import { packet, type DataItem, type DataPacket } from './model';
import { musicalDuration, musicalPosition, rational } from './musicalTime';
import { moveNotesInPitch } from './noteKeyboard';
import {
  isNoteItem,
  moveNotes,
  resizeNotes,
  resolveSamePitchOverlaps,
  splitNote,
} from './notesEdits';
import { scaleNotes } from './noteTransforms';
import { evaluateScene } from './scene/evaluateScene';
import { collectionBlock, notesBlock, objectBlock, sceneBlock } from './scene/sceneTestHelpers';

const COMMA_10001 = { 2: -4, 5: -4, 73: 1, 137: 1 };

function noteItem(
  id: string,
  start: number,
  length: number,
  pitches: Pitch[]
): DataItem<NoteEventValue> {
  return {
    id,
    value: {
      onset: musicalPosition(start),
      interOnset: musicalDuration(length),
      duration: musicalDuration(length),
      pitches,
      velocity: 1,
    },
    label: id,
    provenance: [],
  };
}

function notePacket(items: DataItem<NoteEventValue>[]): DataPacket {
  return {
    ...packet('events', 'note', items),
    frame: {
      topology: 'linear',
      unit: 'quarterNote',
      extent: 8,
      origin: 0,
      musicalExtent: musicalDuration(8),
      musicalOrigin: musicalPosition(0),
    },
  };
}

describe('canonical Pitch stream scenarios (M2)', () => {
  it('isNoteItem accepts monzo, edo, and cents pitches and rejects bare numbers (baseline reset)', () => {
    expect(isNoteItem(noteItem('m', 0, 1, [monzoPitch(COMMA_10001)]))).toBe(true);
    expect(isNoteItem(noteItem('e', 0, 1, [edoPitch(31, 18)]))).toBe(true);
    expect(isNoteItem(noteItem('c', 0, 1, [centsPitch(-1200)]))).toBe(true);

    const legacyItem = {
      id: 'legacy',
      value: {
        onset: musicalPosition(0),
        interOnset: musicalDuration(1),
        duration: musicalDuration(1),
        pitches: [6000],
        velocity: 1,
      },
      provenance: [],
    } as unknown as DataItem;
    expect(isNoteItem(legacyItem)).toBe(false);
  });

  it('time-only edits preserve exact monzo and edo pitches', () => {
    const comma = monzoPitch(COMMA_10001);
    const edo31 = edoPitch(31, 18);
    const base = notePacket([noteItem('a', 0, 2, [comma]), noteItem('b', 2, 2, [edo31])]);

    const moved = moveNotes(base, ['a', 'b'], { start: 1, pitchMidicents: 0 });
    expect((moved.items[0].value as NoteEventValue).pitches).toEqual([comma]);
    expect((moved.items[1].value as NoteEventValue).pitches).toEqual([edo31]);

    const resized = resizeNotes(moved, ['a'], 1);
    expect((resized.items[0].value as NoteEventValue).pitches).toEqual([comma]);

    const split = splitNote(resized, 'a', 2, 'a2');
    expect((split.items[0].value as NoteEventValue).pitches).toEqual([comma]);
    expect((split.items[1].value as NoteEventValue).pitches).toEqual([comma]);

    const scaled = scaleNotes(base, { ids: ['a', 'b'], range: null }, rational(3, 2), 'whole');
    expect(scaled.ok).toBe(true);
    if (scaled.ok) {
      expect((scaled.packet.items[0].value as NoteEventValue).pitches).toEqual([comma]);
      expect((scaled.packet.items[1].value as NoteEventValue).pitches).toEqual([edo31]);
    }
  });

  it('octave shifts preserve monzo and edo identities', () => {
    const comma = monzoPitch(COMMA_10001);
    const edo31 = edoPitch(31, 18);
    const base = notePacket([noteItem('a', 0, 1, [comma]), noteItem('b', 1, 1, [edo31])]);

    const up = moveNotesInPitch(base, ['a', 'b'], 1200);
    expect((up.items[0].value as NoteEventValue).pitches).toEqual([
      monzoPitch({ 2: -3, 5: -4, 73: 1, 137: 1 }),
    ]);
    expect((up.items[1].value as NoteEventValue).pitches).toEqual([edoPitch(31, 49)]);

    const down = moveNotesInPitch(up, ['a', 'b'], -1200);
    expect((down.items[0].value as NoteEventValue).pitches).toEqual([comma]);
    expect((down.items[1].value as NoteEventValue).pitches).toEqual([edo31]);
  });

  it('same-pitch overlap keeps 1/1 and 10001/10000 distinct', () => {
    const unison = noteItem('u', 0, 2, [monzoPitch({})]);
    const comma = noteItem('c', 0, 2, [monzoPitch(COMMA_10001)]);
    const before = notePacket([unison]);
    const after = notePacket([unison, comma]);
    const resolved = resolveSamePitchOverlaps(after, before);
    expect(resolved.packet.items).toHaveLength(2);
    expect(resolved.removed.size).toBe(0);
  });

  it('chordNotes emits exact edo pitches', () => {
    const cMajor = chordsOnRoot(defaultProjectPitchSet(12), 0).find((chord) => chord.name === 'C')!;
    const placed = chordNotes(
      cMajor,
      { pitchMidicents: 6000, start: 0 },
      { inversion: 0, spread: 'close' },
      1
    );
    expect(placed.map((note) => note.pitch)).toEqual([
      edoPitch(12, 0),
      edoPitch(12, 4),
      edoPitch(12, 7),
    ]);
  });

  it('plays a Notes data-block with 10001/10000 through evaluateScene at exact Float64 monzoToHz', () => {
    const comma = monzoPitch(COMMA_10001);
    const notes = notesBlock('n', [
      { at: 0, pitches: [monzoPitch({})] },
      { at: 0, pitches: [comma] },
    ]);
    const blocks = [
      notes,
      objectBlock('o', { primaryDataRef: { id: 'n' }, mapping: 'one-shot', duration: 4 }),
      collectionBlock('root', ['o']),
      sceneBlock('scene', 'root'),
    ];
    const { plan } = evaluateScene(blocks, 'scene');
    expect(plan.events).toHaveLength(2);
    expect(eventFrequencyHz(plan.events[0])).toBe(monzoToHz({}));
    expect(eventFrequencyHz(plan.events[1])).toBe(monzoToHz(COMMA_10001));
    expect(eventFrequencyHz(plan.events[1])).not.toBe(eventFrequencyHz(plan.events[0]));
  });
});
