import { createStore, type Store } from '../../lib/core';
import { useStore } from '../../lib/core/react';
import type { NoteEventValue } from './melodicization';
import type { Provenance } from './model';
import type { Rational } from './musicalTime';
import { useGatedStore } from './PanelParkGate';

/**
 * The note clipboard (K5b-2b): what Copy took, held in memory for this viewer only. It is
 * module-level state, deliberately outside the history, the projects and any desk storage: it
 * crosses data-blocks (copy in one, paste in another) and is gone with the page. Copied notes are held
 * relative to where the copy started, so a paste can land them anywhere.
 */
export interface ClipboardNote {
  /** The note's onset relative to the clipboard's origin, in quarter notes (never negative). */
  offset: Rational;
  /** The note as it was copied, without its onset (that is `offset`). Pitches, velocity, lengths kept. */
  value: Omit<NoteEventValue, 'onset'>;
  label?: string;
  /** The copied note's provenance, carried to the pasted note. */
  provenance: Provenance[];
}

export interface NoteClipboard {
  /** The notes, in the order they were in the data-block they were copied from. */
  notes: ClipboardNote[];
}

// On globalThis for the same reason as the editor channel: one clipboard per page even if this
// node is hot-reloaded or loaded twice.
const shared = globalThis as typeof globalThis & {
  __noteClipboardStore?: Store<NoteClipboard | null>;
};
const store = (shared.__noteClipboardStore ??= createStore<NoteClipboard | null>(null));

/** The viewer's clipboard right now, or null when nothing was copied. */
export function readNoteClipboard(): NoteClipboard | null {
  return store.get();
}

/** Replaces the clipboard (a Copy). */
export function writeNoteClipboard(next: NoteClipboard) {
  store.set(next);
}

/** Empties the clipboard (tests; there is no user action for it). */
export function clearNoteClipboard() {
  store.reset();
}

/** The clipboard, re-rendering the caller when a Copy replaces it (the Paste button's enabled state). */
export function useNoteClipboard(): NoteClipboard | null {
  return useStore(useGatedStore(store));
}
