import { blockRefs, type StoredDataBlock } from '../dataBlocks/registry';
import { outlinerRows, type OutlinerRow } from './outlinerRows';
import {
  COLLECTION_TYPE_ID,
  OBJECT_TYPE_ID,
  SCENE_TYPE_ID,
  TRACK_TYPE_ID,
  isLibraryObject,
  objectDataOf,
  sceneDataOf,
} from './sceneTypes';

/**
 * What each scene panel reads of the desk (M4d), pure. A panel selects a VIEW of the desk list: only the
 * blocks it shows, with the fields it does not show cut away, and with each unchanged block keeping its
 * object identity. The view array keeps its identity while no shown block changes, so a panel that
 * selects it redraws only for its own data:
 * - `structure`: the scene, collection, track and object records of the whole desk (names, order,
 *   mute and solo, placement) and the data-blocks the objects use, directly or through other data-blocks' references, without any audio mix field
 *   (Outliner, Objects, Properties).
 * - `arranger`: the same, keeping `gainDb` (the lane and band headers show it).
 * - `mixer`: the scene, collection and track records only, with every mix field.
 */
export type SceneViewKind = 'structure' | 'arranger' | 'mixer';

type Fields = Record<string, unknown>;

const ARRANGER_CUT = ['pan', 'inserts', 'sends', 'synthPatch', 'returnBuses', 'masterGainDb'];
const STRUCTURE_CUT = [...ARRANGER_CUT, 'gainDb'];
const MIX_TYPES = new Set([SCENE_TYPE_ID, COLLECTION_TYPE_ID, TRACK_TYPE_ID]);

function isRecord(block: StoredDataBlock): boolean {
  return block.payload.kind === 'record';
}

function recordFields(block: StoredDataBlock): Fields {
  return block.payload.kind === 'record' ? (block.payload.data as Fields) : {};
}

function shallowFieldsEqual(a: Fields, b: Fields): boolean {
  const keysA = Object.keys(a);
  if (keysA.length !== Object.keys(b).length) {
    return false;
  }
  return keysA.every((key) => Object.is(a[key], b[key]));
}

function cutFields(block: StoredDataBlock, cut: readonly string[]): StoredDataBlock {
  if (!isRecord(block) || !MIX_TYPES.has(block.typeId)) {
    return block;
  }
  const data = recordFields(block);
  if (!cut.some((key) => data[key] !== undefined)) {
    return block;
  }
  const kept: Fields = {};
  for (const [key, value] of Object.entries(data)) {
    if (!cut.includes(key)) {
      kept[key] = value;
    }
  }
  return { ...block, payload: { kind: 'record', data: kept } } as StoredDataBlock;
}

function sameCutBlock(a: StoredDataBlock, b: StoredDataBlock): boolean {
  return (
    a === b ||
    (a.id === b.id &&
      a.typeId === b.typeId &&
      a.name === b.name &&
      a.note === b.note &&
      a.lineage === b.lineage &&
      a.origin === b.origin &&
      a.schemaVersion === b.schemaVersion &&
      a.createdAt === b.createdAt &&
      a.payload.kind === 'record' &&
      b.payload.kind === 'record' &&
      shallowFieldsEqual(recordFields(a), recordFields(b)))
  );
}

/**
 * The ids of the data-blocks the objects use (their primary data and their modifiers' references) and,
 * transitively, every data-block those reference (`blockRefs`, the registry's own reader), so a block
 * reached only through another block is in the view too. A visited set ends cycles.
 */
function usedDataIds(blocks: readonly StoredDataBlock[]): Set<string> {
  const used = new Set<string>();
  const byId = new Map(blocks.map((block) => [block.id, block]));
  const pending: string[] = [];
  const reach = (id: string) => {
    if (!used.has(id)) {
      used.add(id);
      pending.push(id);
    }
  };
  for (const block of blocks) {
    const data = objectDataOf(block);
    if (!data) {
      continue;
    }
    if (data.primaryDataRef) {
      reach(data.primaryDataRef.id);
    }
    for (const modifier of data.modifiers) {
      for (const ref of Object.values(modifier.refs)) {
        if (ref) {
          reach(ref.id);
        }
      }
    }
  }
  for (let id = pending.pop(); id !== undefined; id = pending.pop()) {
    const reached = byId.get(id);
    if (reached) {
      for (const { ref } of blockRefs(reached)) {
        reach(ref.id);
      }
    }
  }
  return used;
}

export function sameBlockList(a: readonly StoredDataBlock[], b: readonly StoredDataBlock[]) {
  return a === b || (a.length === b.length && a.every((block, index) => block === b[index]));
}

function createViewProjector(kind: SceneViewKind) {
  const cut = kind === 'structure' ? STRUCTURE_CUT : kind === 'arranger' ? ARRANGER_CUT : [];
  let lastSource: readonly StoredDataBlock[] | null = null;
  let lastView: readonly StoredDataBlock[] = [];
  let lastById = new Map<string, StoredDataBlock>();

  return (blocks: readonly StoredDataBlock[]): readonly StoredDataBlock[] => {
    if (blocks === lastSource) {
      return lastView;
    }
    const used = kind === 'mixer' ? null : usedDataIds(blocks);
    const out: StoredDataBlock[] = [];
    const byId = new Map<string, StoredDataBlock>();
    for (const block of blocks) {
      const rec = isRecord(block);
      const shown =
        kind === 'mixer'
          ? rec && MIX_TYPES.has(block.typeId)
          : (rec && (MIX_TYPES.has(block.typeId) || block.typeId === OBJECT_TYPE_ID)) ||
            used?.has(block.id) === true;
      if (!shown) {
        continue;
      }
      const stripped = cutFields(block, cut);
      const prior = lastById.get(block.id);
      const chosen = prior && sameCutBlock(prior, stripped) ? prior : stripped;
      out.push(chosen);
      byId.set(block.id, chosen);
    }
    lastSource = blocks;
    lastById = byId;
    if (!sameBlockList(lastView, out)) {
      lastView = out;
    }
    return lastView;
  };
}

const projectors: Record<SceneViewKind, ReturnType<typeof createViewProjector>> = {
  structure: createViewProjector('structure'),
  arranger: createViewProjector('arranger'),
  mixer: createViewProjector('mixer'),
};

/** The view of the desk list for one panel kind. Same input list, same output; unchanged blocks keep identity. */
export function sceneViewBlocks(
  kind: SceneViewKind,
  blocks: readonly StoredDataBlock[]
): readonly StoredDataBlock[] {
  return projectors[kind](blocks);
}

/** A narrower cut of a view for one panel, given the selected id (see `propertiesScope`). Must be a stable function. */
export type SceneViewScope = (
  blocks: readonly StoredDataBlock[],
  selectedId: string | null
) => readonly StoredDataBlock[];

/**
 * What the Properties panel reads of the `structure` view for its selection. An object selection reads every
 * object (the parent picker, aliases, the library test, its data), so it keeps the view whole. Any other
 * selection (a scene, a collection, a track, nothing) reads the scene, collection and track records, and for a
 * track only the objects on it (the object count its strip shows); so a clip dropped on another track, or the
 * data-block it uses, leaves the cut unchanged and the panel does not redraw.
 */
export const propertiesScope: SceneViewScope = (blocks, selectedId) => {
  const selected =
    selectedId === null ? undefined : blocks.find((block) => block.id === selectedId);
  if (selected !== undefined && objectDataOf(selected) !== null) {
    return blocks;
  }
  return blocks.filter(
    (block) =>
      (isRecord(block) && MIX_TYPES.has(block.typeId)) ||
      (selectedId !== null && objectDataOf(block)?.trackRef?.id === selectedId)
  );
};

/** Every scene block, in desk order (`blocks` unchanged gives the same array). */
const scenesCache = new WeakMap<readonly StoredDataBlock[], StoredDataBlock[]>();
export function scenesOf(blocks: readonly StoredDataBlock[]): StoredDataBlock[] {
  let scenes = scenesCache.get(blocks);
  if (!scenes) {
    scenes = blocks.filter((block) => sceneDataOf(block));
    scenesCache.set(blocks, scenes);
  }
  return scenes;
}

const rowsCache = new WeakMap<readonly StoredDataBlock[], Map<string, OutlinerRow[]>>();
const NO_ROWS: OutlinerRow[] = [];
/** The Outliner rows of the scene, computed once per view list. */
export function sceneRows(
  blocks: readonly StoredDataBlock[],
  sceneId: string | null
): OutlinerRow[] {
  if (sceneId === null) {
    return NO_ROWS;
  }
  let bySceneId = rowsCache.get(blocks);
  if (!bySceneId) {
    bySceneId = new Map();
    rowsCache.set(blocks, bySceneId);
  }
  let rows = bySceneId.get(sceneId);
  if (!rows) {
    rows = outlinerRows(blocks, sceneId);
    bySceneId.set(sceneId, rows);
  }
  return rows;
}

export interface SceneView {
  blocks: readonly StoredDataBlock[];
  scenes: StoredDataBlock[];
  scene: StoredDataBlock | null;
  rows: OutlinerRow[];
  selectedRow: OutlinerRow | null;
  selected: StoredDataBlock | undefined;
}

/** The scene, its rows and the selection, derived from a view list (cheap: rows are cached per list). */
export function deriveSceneView(
  blocks: readonly StoredDataBlock[],
  activeSceneId: string | null,
  selectedId: string | null
): SceneView {
  const scenes = scenesOf(blocks);
  const scene = scenes.find((block) => block.id === activeSceneId) ?? null;
  const rows = sceneRows(blocks, scene?.id ?? null);
  const selectedRow = rows.find((row) => row.id === selectedId) ?? null;
  const selected = selectedRow
    ? blocks.find((block) => block.id === selectedRow.id)
    : selectedId !== null && isLibraryObject(blocks, selectedId)
      ? blocks.find((block) => block.id === selectedId)
      : undefined;
  return { blocks, scenes, scene, rows, selectedRow, selected };
}

/** Structural equality of plain data (identical references are equal at once). */
export function deepEqualData(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) {
    return true;
  }
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) {
    return false;
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((item, index) => deepEqualData(item, b[index]))
    );
  }
  const keysA = Object.keys(a);
  const recordB = b as Record<string, unknown>;
  return (
    keysA.length === Object.keys(b).length &&
    keysA.every(
      (key) =>
        Object.hasOwn(b, key) && deepEqualData((a as Record<string, unknown>)[key], recordB[key])
    )
  );
}
