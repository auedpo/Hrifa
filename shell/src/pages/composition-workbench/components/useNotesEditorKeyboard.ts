import {
  useEffect,
  useRef,
  type FocusEvent as ReactFocusEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
} from 'react';
import { commandRouter, type KeyChord, type KeyEventLike } from '../../../lib/commands';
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

export const NOTES_EDITOR_PANEL_ID = 'notes-editor';

const IGNORED_ARROW_CONTROL_SELECTOR =
  '[role="separator"], [role="slider"], [role="tablist"], [role="menu"], [role="menuitem"], [data-accordion-control], .mantine-Accordion-control';

function isNativeControlArrowTarget(event: KeyEventLike): boolean {
  const target = event.target as HTMLElement | null;
  if (!target) {
    return false;
  }
  return Boolean(
    target.closest?.(IGNORED_ARROW_CONTROL_SELECTOR) ||
    target.isContentEditable ||
    target.tagName === 'INPUT' ||
    target.tagName === 'TEXTAREA' ||
    target.tagName === 'SELECT'
  );
}

const ARROW_CHORDS: readonly KeyChord[] = [
  { key: 'ArrowLeft' },
  { key: 'ArrowLeft', shift: true },
  { key: 'ArrowLeft', alt: true },
  { key: 'ArrowLeft', mod: true },
  { key: 'ArrowRight' },
  { key: 'ArrowRight', shift: true },
  { key: 'ArrowRight', alt: true },
  { key: 'ArrowRight', mod: true },
  { key: 'ArrowUp' },
  { key: 'ArrowUp', shift: true },
  { key: 'ArrowDown' },
  { key: 'ArrowDown', shift: true },
];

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

export function useNotesEditorKeyboard(args: UseNotesEditorKeyboardArgs) {
  // An Alt+arrow was handled since Alt went down: its keyup must not reach the browser's menu bar.
  const altArrowHandled = useRef(false);
  const latestRef = useRef(args);
  latestRef.current = args;

  function runKeyAction(actionId: 'copy' | 'paste') {
    const cur = latestRef.current;
    const outcome = runOperator({
      dataBlockId: cur.dataBlock.id,
      fallback: cur.dataBlock,
      actionId,
      desk: {
        commitDataBlockEditById: cur.commitDataBlockEditById,
        latestDataBlockById: cur.latestDataBlockById,
      },
    });
    cur.setNotice(outcome.status === 'committed' ? (outcome.message ?? null) : outcome.message);
  }

  function runArrowKey(event: KeyEventLike): boolean {
    const cur = latestRef.current;
    const edit = noteKeyEdit(
      event.key,
      { shift: event.shiftKey, alt: event.altKey, mod: event.ctrlKey || event.metaKey },
      cur.snapUnit
    );
    if (!edit) {
      return false;
    }
    if (edit.kind === 'navigate') {
      altArrowHandled.current = true;
    }
    const held = cur.selectionRef.current;
    if (held.kind === 'time') {
      return true;
    }
    const ids = held.ids;
    if (edit.kind === 'navigate') {
      const latest = cur.latestDataBlockById(cur.dataBlock.id)?.payload.packet ?? cur.packet;
      const chosen = navigateSelection(latest, ids, edit.direction);
      if (chosen !== null) {
        cur.setSelection(() => selectIds(latest, [chosen]));
        cur.setAnnouncement(
          describeNote(latest, chosen, cur.blockMeter, cur.activeNotation, cur.activeNotationRoot)
        );
        cur.onRevealNote(chosen);
      }
      return true;
    }
    if (ids.length === 0) {
      return true;
    }
    if (edit.kind === 'move') {
      cur.commit((current) => moveNotesInTime(current, ids, edit.quarters));
    } else if (edit.kind === 'pitch') {
      if (cur.rhythm) {
        const deltaRows = Math.round(edit.midicents / 100) || Math.sign(edit.midicents);
        cur.commit((current) =>
          moveNotesOnRhythmRows(current, ids, { start: 0, deltaRows }, cur.rhythm!)
        );
      } else if (cur.tuningRows) {
        const deltaRows = Math.round(edit.midicents / 100) || Math.sign(edit.midicents);
        cur.commit((current) =>
          moveNotesOnRows(current, ids, { start: 0, deltaRows }, cur.tuningRows!)
        );
      } else {
        cur.commit((current) => moveNotesInPitch(current, ids, edit.midicents));
      }
    } else {
      cur.commit((current) => resizeNotesByGrid(current, ids, edit.quarters, cur.snapUnit));
    }
    return true;
  }

  useEffect(() => {
    const regs = commandRouter.registerAll([
      {
        id: 'notes-editor.arrow-alt-guard',
        label: 'Prevent browser Back/Forward on Alt+Arrow during gesture',
        scope: 'panel',
        panelId: NOTES_EDITOR_PANEL_ID,
        allowRepeat: true,
        chords: [
          { key: 'ArrowLeft', alt: true },
          { key: 'ArrowRight', alt: true },
        ],
        when: (event) =>
          (latestRef.current.picking || latestRef.current.inputScope.pointerHeld) &&
          !isNativeControlArrowTarget(event),
        run: () => {
          altArrowHandled.current = true;
        },
      },
      {
        id: 'notes-editor.arrow-edit',
        label: 'Nudge, resize, or navigate notes',
        scope: 'panel',
        panelId: NOTES_EDITOR_PANEL_ID,
        allowRepeat: true,
        chords: ARROW_CHORDS,
        when: (event) =>
          !latestRef.current.picking &&
          !latestRef.current.inputScope.pointerHeld &&
          !isNativeControlArrowTarget(event),
        run: (event) => runArrowKey(event),
      },
      {
        id: 'notes-editor.copy',
        label: 'Copy selected notes',
        scope: 'panel',
        panelId: NOTES_EDITOR_PANEL_ID,
        allowRepeat: true,
        chords: [{ key: 'c', mod: true }],
        when: () => !latestRef.current.picking,
        run: (event) => {
          if (!event.repeat) {
            runKeyAction('copy');
          }
        },
      },
      {
        id: 'notes-editor.paste',
        label: 'Paste notes',
        scope: 'panel',
        panelId: NOTES_EDITOR_PANEL_ID,
        allowRepeat: true,
        chords: [{ key: 'v', mod: true }],
        when: () => !latestRef.current.picking,
        run: (event) => {
          if (!event.repeat) {
            runKeyAction('paste');
          }
        },
      },
    ]);
    return () => {
      regs.terminate();
      if (commandRouter.getFocusedPanel() === NOTES_EDITOR_PANEL_ID) {
        commandRouter.setFocusedPanel(null);
      }
    };
  }, []);

  function onRollFocusCapture() {
    commandRouter.setFocusedPanel(NOTES_EDITOR_PANEL_ID);
  }

  function onRollBlurCapture(event: ReactFocusEvent<HTMLDivElement>) {
    if (
      !event.currentTarget.contains(event.relatedTarget as Node | null) &&
      commandRouter.getFocusedPanel() === NOTES_EDITOR_PANEL_ID
    ) {
      commandRouter.setFocusedPanel(null);
    }
  }

  function onRollKeyUp(event: ReactKeyboardEvent<HTMLDivElement>) {
    // The Alt of an Alt+arrow selection move must not go on to focus the browser's menu bar.
    if (event.key === 'Alt' && altArrowHandled.current) {
      altArrowHandled.current = false;
      event.preventDefault();
    }
  }

  function onRollKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    commandRouter.setFocusedPanel(NOTES_EDITOR_PANEL_ID);
    commandRouter.dispatch(event.nativeEvent);
  }

  return { onRollFocusCapture, onRollBlurCapture, onRollKeyUp, onRollKeyDown };
}
