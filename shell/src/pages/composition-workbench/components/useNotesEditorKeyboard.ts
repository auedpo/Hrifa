import { useRef, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from 'react';
import type { NotationId, NotationRoot } from '../../../lib/pitch-output/notation';
import { runOperator } from '../dataBlockOperatorRunner';
import type { DataPacket } from '../model';
import {
  moveNotesInPitch,
  moveNotesInTime,
  navigateSelection,
  noteKeyEdit,
  resizeNotesByGrid,
} from '../noteKeyboard';
import { moveNotesOnRhythmRows, moveNotesOnRows } from '../notesEdits';
import { selectIds, type NoteSelection } from '../noteSelection';
import { describeNote } from './notesEditorController';

export interface UseNotesEditorKeyboardArgs {
  dataBlock: Parameters<typeof runOperator>[0]['fallback'];
  packet: DataPacket;
  snapUnit: number;
  picking: boolean;
  inputScope: { readonly pointerHeld: boolean };
  selectionRef: RefObject<NoteSelection>;
  rhythm: Parameters<typeof moveNotesOnRhythmRows>[3] | null;
  tuningRows: Parameters<typeof moveNotesOnRows>[3] | undefined;
  blockMeter: string;
  activeNotation: NotationId;
  activeNotationRoot: NotationRoot;
  commitDataBlockEditById: Parameters<typeof runOperator>[0]['desk']['commitDataBlockEditById'];
  latestDataBlockById: Parameters<typeof runOperator>[0]['desk']['latestDataBlockById'];
  commit: (edit: (current: DataPacket) => DataPacket) => unknown;
  setSelection: (change: (current: NoteSelection) => NoteSelection) => void;
  setAnnouncement: (text: string) => void;
  setNotice: (text: string | null) => void;
  onRevealNote: (noteId: string) => void;
}

export function useNotesEditorKeyboard({
  dataBlock,
  packet,
  snapUnit,
  picking,
  inputScope,
  selectionRef,
  rhythm,
  tuningRows,
  blockMeter,
  activeNotation,
  activeNotationRoot,
  commitDataBlockEditById,
  latestDataBlockById,
  commit,
  setSelection,
  setAnnouncement,
  setNotice,
  onRevealNote,
}: UseNotesEditorKeyboardArgs) {
  // An Alt+arrow was handled since Alt went down: its keyup must not reach the browser's menu bar.
  const altArrowHandled = useRef(false);

  /** Copy / paste from the keyboard: the registry action through the same runner as the inspector. */
  function runKeyAction(actionId: 'copy' | 'paste') {
    const outcome = runOperator({
      dataBlockId: dataBlock.id,
      fallback: dataBlock,
      actionId,
      desk: { commitDataBlockEditById, latestDataBlockById },
    });
    setNotice(outcome.status === 'committed' ? (outcome.message ?? null) : outcome.message);
  }

  /**
   * The arrow keys, in the editor's focus scope: act on the selected notes (note noteKeyboard.ts).
   * Returns whether the key was taken. A time selection takes the key and does nothing.
   */
  function runArrowKey(event: ReactKeyboardEvent): boolean {
    const edit = noteKeyEdit(
      event.key,
      { shift: event.shiftKey, alt: event.altKey, mod: event.ctrlKey || event.metaKey },
      snapUnit
    );
    if (!edit) {
      return false;
    }
    if (edit.kind === 'navigate') {
      altArrowHandled.current = true;
    }
    const held = selectionRef.current;
    if (held.kind === 'time') {
      return true;
    }
    const ids = held.ids;
    if (edit.kind === 'navigate') {
      const latest = latestDataBlockById(dataBlock.id)?.payload.packet ?? packet;
      const chosen = navigateSelection(latest, ids, edit.direction);
      if (chosen !== null) {
        setSelection(() => selectIds(latest, [chosen]));
        setAnnouncement(
          describeNote(latest, chosen, blockMeter, activeNotation, activeNotationRoot)
        );
        onRevealNote(chosen);
      }
      return true;
    }
    if (ids.length === 0) {
      return true;
    }
    if (edit.kind === 'move') {
      commit((current) => moveNotesInTime(current, ids, edit.quarters));
    } else if (edit.kind === 'pitch') {
      if (rhythm) {
        const deltaRows = Math.round(edit.midicents / 100) || Math.sign(edit.midicents);
        commit((current) => moveNotesOnRhythmRows(current, ids, { start: 0, deltaRows }, rhythm));
      } else if (tuningRows) {
        const deltaRows = Math.round(edit.midicents / 100) || Math.sign(edit.midicents);
        commit((current) => moveNotesOnRows(current, ids, { start: 0, deltaRows }, tuningRows));
      } else {
        commit((current) => moveNotesInPitch(current, ids, edit.midicents));
      }
    } else {
      commit((current) => resizeNotesByGrid(current, ids, edit.quarters, snapUnit));
    }
    return true;
  }

  function onRollKeyUp(event: ReactKeyboardEvent<HTMLDivElement>) {
    // The Alt of an Alt+arrow selection move must not go on to focus the browser's menu bar.
    if (event.key === 'Alt' && altArrowHandled.current) {
      altArrowHandled.current = false;
      event.preventDefault();
    }
  }

  function onRollKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    // Arrow keys edit the selected notes (never in a text field, during a pitch pick, under a
    // drag or lane gesture, or where a child already took the key, such as the lane splitter).
    const arrowTarget = event.target as HTMLElement;
    if (
      !event.defaultPrevented &&
      !arrowTarget.isContentEditable &&
      !['INPUT', 'TEXTAREA', 'SELECT'].includes(arrowTarget.tagName)
    ) {
      if (picking || inputScope.pointerHeld) {
        // Ignored while a pick waits or a gesture runs, but Alt+Left/Right is still the
        // browser's Back/Forward and must not navigate away mid-gesture.
        if (
          event.altKey &&
          !event.ctrlKey &&
          !event.metaKey &&
          (event.key === 'ArrowLeft' || event.key === 'ArrowRight')
        ) {
          altArrowHandled.current = true;
          event.preventDefault();
        }
      } else if (runArrowKey(event)) {
        event.preventDefault();
        return;
      }
    }
    // Ctrl/Cmd+C and V anywhere in the editor's focus scope (roll, lane, panel body), never
    // while typing in a field and not while a pitch pick waits.
    const target = event.target as HTMLElement;
    if (
      picking ||
      target.isContentEditable ||
      ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) ||
      !(event.ctrlKey || event.metaKey) ||
      event.altKey ||
      event.shiftKey
    ) {
      return;
    }
    const key = event.key.toLowerCase();
    if (key === 'c' || key === 'v') {
      event.preventDefault();
      // Holding the keys must not repeat the action (a paste per auto-repeat tick).
      if (event.repeat) {
        return;
      }
      runKeyAction(key === 'c' ? 'copy' : 'paste');
    }
  }

  return { onRollKeyUp, onRollKeyDown };
}
