import { useState } from 'react';
import { Collapse, UnstyledButton } from '@mantine/core';
import { Button, Section } from '../../../ui';
import { duplicateObject, duplicateObjectLinked } from '../scene/sceneOps';
import { ShareLinkIcon } from './ArrangerTrackHeader';
import { newSceneEnv, useSceneEditor } from './SceneEditorContext';
import tabsClasses from './PropertiesTabs.module.css';
import classes from './ScenePanels.module.css';

/** Top banner shown in Properties when the selected Object is a linked Alias (W-121). */
export function SharedAliasStrip({
  uses,
  disabled,
  onMakeUnique,
}: {
  uses: number;
  disabled: boolean;
  onMakeUnique: () => void;
}) {
  return (
    <div className={classes.sharedStrip} data-testid="properties-shared-strip" role="status">
      <span className={classes.sharedStripLabel}>
        <ShareLinkIcon />
        {`Shared Object · ${uses} ${uses === 1 ? 'use' : 'uses'}`}
      </span>
      <Button
        variant="default"
        disabled={disabled}
        data-info="Copy shared fields onto this Object and detach it from the Library Object."
        onClick={onMakeUnique}
      >
        Make Unique
      </Button>
    </div>
  );
}

/**
 * Duplicate Object (independent: its own copy of the data-block) and Duplicate Linked (shares the
 * data-block), Blender's Shift+D and Alt+D.
 */
function DuplicateButtons({
  objectId,
  deskReason,
}: {
  objectId: string;
  deskReason: string | null;
}) {
  const editor = useSceneEditor();
  const { updateSession } = editor;
  const duplicate = (linked: boolean) => {
    const result = editor.commit((list) =>
      linked
        ? duplicateObjectLinked(list, newSceneEnv(), objectId)
        : duplicateObject(list, newSceneEnv(), objectId)
    );
    if (result.ok && result.created[0]) {
      updateSession({ selectedId: result.created[0] });
    }
  };
  return (
    <div className={classes.bar}>
      <Button
        variant="default"
        disabled={deskReason !== null}
        data-info={
          deskReason ?? 'Copy this object with its own copy of the data. It lands right after it.'
        }
        onClick={() => duplicate(false)}
      >
        Duplicate Object
      </Button>
      <Button
        variant="default"
        disabled={deskReason !== null}
        data-info={
          deskReason ?? 'Copy this object but share its data: an edit to the data shows in both.'
        }
        onClick={() => duplicate(true)}
      >
        Duplicate Linked
      </Button>
    </div>
  );
}

/** Duplicate Object and Duplicate Linked in a Section that is folded until opened. */
export function DuplicateSection({
  objectId,
  deskReason,
}: {
  objectId: string;
  deskReason: string | null;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Section
      heading="Duplicate"
      aside={
        <UnstyledButton
          className={tabsClasses.foldToggle}
          aria-expanded={open}
          aria-label="Duplicate section"
          data-info={open ? 'Hide the duplicate buttons.' : 'Show the duplicate buttons.'}
          onClick={() => setOpen(!open)}
        >
          {open ? '▾' : '▸'}
        </UnstyledButton>
      }
    >
      <Collapse expanded={open} transitionDuration={0}>
        <DuplicateButtons objectId={objectId} deskReason={deskReason} />
      </Collapse>
    </Section>
  );
}
