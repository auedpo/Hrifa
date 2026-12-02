import { createContext, memo, useCallback, useContext, useState } from 'react';
import { createStore, type Store } from '../../../lib/core/store';
import { TextInput } from '../../../ui';
import type { StoredDataBlock } from '../dataBlocks/registry';
import { renameBlock, type SceneOpResult } from '../scene/sceneOps';
import { NO_DESK, useSceneActions, useSceneWritable } from './SceneEditorContext';
import classes from './ScenePanels.module.css';

/** What every Properties tab uses to commit an op: the refusal comes back as text, or null when it landed. */
export type PropertiesApply = (
  run: (list: readonly StoredDataBlock[]) => SceneOpResult,
  coalesceKey?: string
) => string | null;

/** The line under the panel belongs to the selection it was written for (derived on read, never cleared). */
export interface PropertiesNote {
  id: string | undefined;
  text: string;
}

export type PropertiesNoteStore = Store<PropertiesNote>;

const NoteContext = createContext<PropertiesNoteStore | null>(null);

/** One note store per Properties panel; tabs write it, only the status line reads it. */
export function useCreateNoteStore(): PropertiesNoteStore {
  return useState(() => createStore<PropertiesNote>({ id: undefined, text: '' }))[0];
}

export const NoteStoreProvider = NoteContext.Provider;

function useNoteStore(): PropertiesNoteStore {
  const store = useContext(NoteContext);
  if (!store) {
    throw new Error('Properties tabs must be used within a PropertiesPanel.');
  }
  return store;
}

/**
 * The actions a tab uses. `apply` and `setMessage` change identity only with the selection, so a memoized
 * section that receives them is not redrawn by anything else; `deskReason` is a string or null.
 */
export function useTabActions(selectedId: string | undefined) {
  const editor = useSceneActions();
  const store = useNoteStore();
  const writable = useSceneWritable();
  const setMessage = useCallback(
    (text: string) => {
      const current = store.get();
      if (current.id !== selectedId || current.text !== text) {
        store.set({ id: selectedId, text });
      }
    },
    [store, selectedId]
  );
  /** `coalesceKey`: repeated scrub steps with the same key are ONE undo step (until the pointer is released). */
  const apply = useCallback<PropertiesApply>(
    (run, coalesceKey) => {
      const result = editor.commit(run, coalesceKey);
      setMessage(result.ok ? '' : result.error);
      return result.ok ? null : result.error;
    },
    [editor, setMessage]
  );
  return { apply, setMessage, editor, deskReason: writable ? null : NO_DESK };
}

/** A text field that commits on Enter or blur; the reason for a refusal goes to the panel's line. */
export function CommitField({
  value,
  ariaLabel,
  disabled,
  info,
  onCommit,
}: {
  value: string;
  ariaLabel: string;
  disabled?: boolean;
  info?: string;
  /** Returns the refusal, or null when the edit landed. */
  onCommit(text: string): string | null;
}) {
  const [draft, setDraft] = useState(value);
  const [seen, setSeen] = useState(value);
  const [bad, setBad] = useState(false);
  if (seen !== value) {
    setSeen(value);
    setDraft(value);
    setBad(false);
  }
  function commit() {
    if (draft.trim() === value) {
      setBad(false);
      return;
    }
    const problem = onCommit(draft);
    setBad(problem !== null);
    if (problem === null) {
      setDraft(value);
    }
  }
  return (
    <TextInput
      className={classes.grow}
      aria-label={ariaLabel}
      value={draft}
      error={bad}
      disabled={disabled}
      data-info={info}
      onChange={(event) => setDraft(event.currentTarget.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          commit();
        } else if (event.key === 'Escape') {
          setDraft(value);
          setBad(false);
        }
      }}
    />
  );
}

/** The Name field of a block: renames it through `apply`. Disabled with no block or a desk reason. */
export const RenameField = memo(function RenameField({
  targetId,
  name,
  disabled,
  ariaLabel = 'Name',
  apply,
}: {
  targetId: string | undefined;
  name: string;
  disabled: boolean;
  ariaLabel?: string;
  apply: PropertiesApply;
}) {
  return (
    <CommitField
      ariaLabel={ariaLabel}
      value={name}
      disabled={disabled || targetId === undefined}
      onCommit={(text) =>
        targetId === undefined ? null : apply((list) => renameBlock(list, targetId, text))
      }
    />
  );
});
