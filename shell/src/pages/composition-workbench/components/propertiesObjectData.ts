import { useMemo } from 'react';
import { useDataBlockInstances } from '../dataBlockOps';
import { dataBlockUsers, type UserEntry } from '../dataBlocks/dataBlockRefs';
import type { StoredDataBlock } from '../dataBlocks/registry';
import { useDeskSelector } from '../desk';
import { aliasesOfSource, sharedEditTargetId } from '../scene/libraryOps';
import { useSceneSessionSelector } from '../scene/sceneSession';
import {
  isAliasObject,
  isLibraryObject,
  objectDataOf,
  resolvedObjectFields,
} from '../scene/sceneTypes';
import { deepEqualData, propertiesScope } from '../scene/sceneViews';
import { sharedUsersTable, type SharedUserRow } from '../scene/sharedUsersTable';
import { useSceneView } from './SceneEditorContext';

const NO_USERS: { users: UserEntry[]; userRows: SharedUserRow[] } = { users: [], userRows: [] };

/**
 * What the Object, Modifiers and Data tabs read of the selected object: the structure view (every object,
 * for the parent picker, aliases and the library test), the effective object (an alias reads its Library
 * Object), its data-block and who uses it. Only a tab that shows an object mounts this, so a hidden tab
 * never subscribes. `withUserRows`: also build the users table (the Data tab, when it is open).
 */
export function useObjectSelection(sceneId: string | null, withUserRows: boolean) {
  const { blocks, rows, scene, selected, selectedRow } = useSceneView('structure', propertiesScope);
  const instances = useDataBlockInstances();
  // Only the Data tab shows the users table, so only it redraws when the table opens or closes.
  const usersOpen = useSceneSessionSelector((session) => withUserRows && session.usersOpen);

  const byId = useMemo(() => new Map(blocks.map((block) => [block.id, block])), [blocks]);
  const object = objectDataOf(selected);
  const isLibrary =
    object !== null && selected !== undefined && isLibraryObject(blocks, selected.id);
  const isAlias = object !== null && isAliasObject(object);
  const resolved = object ? resolvedObjectFields(object, byId) : null;
  const effectiveObject = resolved?.effective ?? object;
  const sourceBlock = resolved?.sourceBlock ?? null;
  const id = selected?.id ?? '';
  const sharedTargetId = object ? sharedEditTargetId(blocks, id) : id;
  const aliasUses = isAlias && sourceBlock ? aliasesOfSource(blocks, sourceBlock.id) : [];
  const libraryAliases = isLibrary ? aliasesOfSource(blocks, id) : [];
  const primary: StoredDataBlock | undefined = effectiveObject?.primaryDataRef
    ? blocks.find((b) => b.id === effectiveObject.primaryDataRef?.id)
    : undefined;
  const primaryId = primary?.id;

  // Who uses the data-block: read from the desk by selector, so the tab redraws only when this
  // data-block's users change (not on every desk change, as a rendered project would).
  const { users, userRows } = useDeskSelector((snapshot) => {
    if (primaryId === undefined) {
      return NO_USERS;
    }
    const project = { dataBlocks: snapshot.allDataBlocks, instances };
    return {
      users: dataBlockUsers(project, primaryId),
      userRows:
        withUserRows && usersOpen && sceneId !== null
          ? sharedUsersTable(project, primaryId, sceneId)
          : [],
    };
  }, deepEqualData);
  const mine = users.find((user) => user.ownerId === sharedTargetId && user.slot === 'data');

  return {
    blocks,
    rows,
    scene,
    selected,
    selectedRow,
    object,
    id,
    isLibrary,
    isAlias,
    effectiveObject,
    sourceBlock,
    sharedTargetId,
    aliasUses,
    libraryAliases,
    primary,
    users,
    userRows,
    mine,
    usersOpen,
  };
}

export type ObjectSelection = ReturnType<typeof useObjectSelection>;
