import type { StoredDataBlock } from '../dataBlocks/registry';
import type { OutlinerRow } from '../scene/outlinerRows';
import { MASTER_SELECTION_ID, type PropertiesKind } from '../scene/sceneSession';
import {
  collectionDataOf,
  isLibraryObject,
  objectDataOf,
  resolvedObjectFields,
  trackDataOf,
} from '../scene/sceneTypes';
import { deriveSceneView, sceneViewBlocks } from '../scene/sceneViews';
import type { PathKind } from './PropertiesTabs';

/**
 * What the Properties shell needs to choose a tab: the kind of the selection, its id, and the active scene's
 * id. Small and compared by value, so the shell redraws only when one of the three changes (never for an edit
 * of the selected block itself). Each tab reads its own data.
 */
export interface PropertiesTarget {
  kind: PropertiesKind;
  /** The selected block's id, or undefined when nothing the panel can show is selected. */
  selectedId: string | undefined;
  /** The active scene's id, or null when there is none. */
  sceneId: string | null;
}

export function sameTarget(a: PropertiesTarget, b: PropertiesTarget): boolean {
  return a.kind === b.kind && a.selectedId === b.selectedId && a.sceneId === b.sceneId;
}

export function propertiesTarget(
  allBlocks: readonly StoredDataBlock[],
  activeSceneId: string | null,
  selectedId: string | null
): PropertiesTarget {
  if (selectedId === MASTER_SELECTION_ID) {
    // The master is a track without a block: it shows on the Track tab, named by the scene's master fields.
    const { scene } = deriveSceneView(sceneViewBlocks('structure', allBlocks), activeSceneId, null);
    return { kind: 'master', selectedId: MASTER_SELECTION_ID, sceneId: scene?.id ?? null };
  }
  const view = deriveSceneView(sceneViewBlocks('structure', allBlocks), activeSceneId, selectedId);
  const { selected, selectedRow, scene } = view;
  const object = objectDataOf(selected);
  const collection = collectionDataOf(selected);
  const track = trackDataOf(selected);
  const isLibrary =
    object !== null && selected !== undefined && isLibraryObject(view.blocks, selected.id);
  const hasSelection =
    selected !== undefined &&
    (isLibrary ||
      (selectedRow !== null && (object !== null || collection !== null || track !== null)));
  const kind: PropertiesKind = !hasSelection
    ? 'none'
    : object !== null
      ? 'object'
      : track
        ? 'track'
        : 'collection';
  return {
    kind,
    selectedId: hasSelection ? selected?.id : undefined,
    sceneId: scene?.id ?? null,
  };
}

/**
 * The scene, then the rows the selection is listed under, then the selection itself. A library Object has
 * no Track or Scene path, so it is just its own name. Plain data, compared by value by the caller.
 */
export function propertiesPathSteps(
  allBlocks: readonly StoredDataBlock[],
  activeSceneId: string | null,
  selectedId: string | null
): { tab: PathKind; name: string }[] {
  const view = deriveSceneView(sceneViewBlocks('structure', allBlocks), activeSceneId, selectedId);
  const { selected, selectedRow, scene, rows, blocks } = view;
  const steps: { tab: PathKind; name: string }[] = [];
  if (selectedId === MASTER_SELECTION_ID) {
    if (scene) {
      steps.push({ tab: 'scene', name: scene.name });
    }
    steps.push({ tab: 'track', name: 'Master' });
    return steps;
  }
  if (
    selected !== undefined &&
    objectDataOf(selected) !== null &&
    isLibraryObject(blocks, selected.id)
  ) {
    steps.push({ tab: 'object', name: selected.name });
    return steps;
  }
  if (scene) {
    steps.push({ tab: 'scene', name: scene.name });
  }
  if (selectedRow) {
    const chain: OutlinerRow[] = [];
    for (
      let row: OutlinerRow | undefined = selectedRow;
      row;
      row = rows.find((entry) => entry.id === row?.parentRowId)
    ) {
      chain.unshift(row);
    }
    for (const row of chain) {
      steps.push({ tab: row.kind, name: row.name });
    }
  }
  return steps;
}

/**
 * The block holding the selected object's data: its own primary data, or its Library Object's when it is an
 * alias (the effective object). Undefined when nothing is linked.
 */
export function primaryBlockOf(
  allBlocks: readonly StoredDataBlock[],
  selectedId: string | undefined
): StoredDataBlock | undefined {
  if (selectedId === undefined) {
    return undefined;
  }
  const selected = allBlocks.find((block) => block.id === selectedId);
  const object = objectDataOf(selected);
  if (!object) {
    return undefined;
  }
  const sourceId = object.sourceObjectRef?.id;
  const source = sourceId ? allBlocks.find((block) => block.id === sourceId) : undefined;
  const effective = resolvedObjectFields(
    object,
    new Map(source ? [[source.id, source]] : [])
  ).effective;
  const primaryId = effective.primaryDataRef?.id;
  return primaryId === undefined ? undefined : allBlocks.find((block) => block.id === primaryId);
}
