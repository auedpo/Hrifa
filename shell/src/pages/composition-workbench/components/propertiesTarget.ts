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
  /** The collection the selection is, or sits in (nearest): what the Collection tab shows. Undefined when none. */
  collectionId?: string | undefined;
  /** The track the selection is, or sits on (nearest): what the Track tab shows ('master' for the master). */
  trackId?: string | undefined;
}

export function sameTarget(a: PropertiesTarget, b: PropertiesTarget): boolean {
  return (
    a.kind === b.kind &&
    a.selectedId === b.selectedId &&
    a.sceneId === b.sceneId &&
    a.collectionId === b.collectionId &&
    a.trackId === b.trackId
  );
}

/** The rows from the outermost one down to `row` itself, following `parentRowId`. */
function rowChain(rows: readonly OutlinerRow[], row: OutlinerRow | null): OutlinerRow[] {
  const chain: OutlinerRow[] = [];
  for (
    let current: OutlinerRow | undefined = row ?? undefined;
    current && !chain.includes(current);
    current = rows.find((entry) => entry.id === current?.parentRowId)
  ) {
    chain.unshift(current);
  }
  return chain;
}

export function propertiesTarget(
  allBlocks: readonly StoredDataBlock[],
  activeSceneId: string | null,
  selectedId: string | null
): PropertiesTarget {
  if (selectedId === MASTER_SELECTION_ID) {
    // The master is a track without a block: it shows on the Track tab, named by the scene's master fields.
    const { scene } = deriveSceneView(sceneViewBlocks('structure', allBlocks), activeSceneId, null);
    return {
      kind: 'master',
      selectedId: MASTER_SELECTION_ID,
      sceneId: scene?.id ?? null,
      trackId: MASTER_SELECTION_ID,
    };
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
  const chain = hasSelection ? rowChain(view.rows, selectedRow) : [];
  const nearest = (rowKind: 'collection' | 'track') =>
    chain.findLast((row) => row.kind === rowKind)?.id;
  return {
    kind,
    selectedId: hasSelection ? selected?.id : undefined,
    sceneId: scene?.id ?? null,
    collectionId: nearest('collection'),
    trackId: nearest('track'),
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
): { tab: PathKind; name: string; id?: string }[] {
  const view = deriveSceneView(sceneViewBlocks('structure', allBlocks), activeSceneId, selectedId);
  const { selected, selectedRow, scene, rows, blocks } = view;
  const steps: { tab: PathKind; name: string; id?: string }[] = [];
  if (selectedId === MASTER_SELECTION_ID) {
    if (scene) {
      steps.push({ tab: 'scene', name: scene.name });
    }
    steps.push({ tab: 'track', name: 'Master', id: MASTER_SELECTION_ID });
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
  for (const row of rowChain(rows, selectedRow)) {
    steps.push({ tab: row.kind, name: row.name, id: row.id });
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
