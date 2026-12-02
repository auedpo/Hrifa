import { DEFAULT_RETURN_BUSES } from './sceneOps';
import { COLLECTION_TYPE_ID, SCENE_TYPE_ID, TRACK_TYPE_ID } from './sceneTypes';

/**
 * Migration of stored return buses onto Tracks (workbench M4e half (a)). Pure: no React, no storage.
 * Works on the raw stored list, loose records in, loose records out.
 *
 * Rules, per scene block in list order:
 * - A scene with `returnsAsTracks: true` is skipped (already converted; deleted return tracks stay gone).
 * - Its returns are `data.returnBuses` when that is an array, else the built-in `DEFAULT_RETURN_BUSES`.
 * - Each return becomes a Track block `<sceneId>:return:<returnId>` (return name, copied createdAt and
 *   schema version) holding `{ isReturn: true, mute, solo, color, gainDb, pan, inserts }` (fields the
 *   return lacks are omitted; `mute` defaults to false; `reverbPreset` is dropped, nothing reads it).
 * - The new Tracks go at the END of the scene root's `memberRefs` (return order), placed right after the
 *   root collection block. A scene with no root collection gets one, `<sceneId>:root`, named like
 *   `createScene`'s ("Scene Collection"), placed right after the scene.
 * - Every Track and Collection reachable from the root has each send whose `targetBusId` is one of the
 *   scene's return ids repointed to the new Track id; other sends stay. A block reachable from two
 *   scenes is rewritten by the FIRST scene only.
 * - The scene's data loses `returnBuses` and gains `returnsAsTracks: true`.
 * Idempotent: a second run returns the same array.
 */

type Loose = Record<string, unknown>;

const isRecord = (value: unknown): value is Loose =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The data record of a stored block of `typeId`, or null for any other entry. */
function recordData(entry: unknown, typeId: string): Loose | null {
  if (!isRecord(entry) || entry.typeId !== typeId || !isRecord(entry.payload)) {
    return null;
  }
  const payload = entry.payload;
  return payload.kind === 'record' && isRecord(payload.data) ? payload.data : null;
}

const withData = (entry: Loose, data: Loose): Loose => ({
  ...entry,
  payload: { ...(entry.payload as Loose), data },
});

const idOfRef = (ref: unknown): string | null =>
  isRecord(ref) && typeof ref.id === 'string' ? ref.id : null;

const COPIED = ['color', 'gainDb', 'pan', 'inserts', 'solo'] as const;

/** Every send target on the tracks and collections reachable from `rootId` (read only). */
function sendTargetsFrom(
  rootId: string | null,
  get: (id: string) => Loose | undefined
): Set<string> {
  const targets = new Set<string>();
  const seen = new Set<string>();
  const stack = rootId === null ? [] : [rootId];
  while (stack.length > 0) {
    const id = stack.pop() as string;
    if (seen.has(id)) {
      continue;
    }
    seen.add(id);
    const block = get(id);
    const collection = block ? recordData(block, COLLECTION_TYPE_ID) : null;
    const data = collection ?? (block ? recordData(block, TRACK_TYPE_ID) : null);
    for (const send of Array.isArray(data?.sends) ? (data.sends as unknown[]) : []) {
      if (isRecord(send) && typeof send.targetBusId === 'string') {
        targets.add(send.targetBusId);
      }
    }
    const refs = Array.isArray(collection?.memberRefs) ? (collection.memberRefs as unknown[]) : [];
    for (const ref of refs) {
      const memberId = idOfRef(ref);
      if (memberId !== null) {
        stack.push(memberId);
      }
    }
  }
  return targets;
}

export function migrateReturnTracks<T>(entries: readonly T[]): T[] {
  const taken = new Set<string>();
  for (const entry of entries) {
    if (isRecord(entry) && typeof entry.id === 'string') {
      taken.add(entry.id);
    }
  }
  const current = new Map<string, Loose>(); // latest version of each changed block
  const insertAfter = new Map<string, Loose[]>(); // block id -> blocks placed right after it
  const claimed = new Set<string>(); // blocks a scene already walked
  const latest = new Map<string, Loose>();
  for (const entry of entries) {
    if (isRecord(entry) && typeof entry.id === 'string') {
      latest.set(entry.id, entry);
    }
  }
  const get = (id: string): Loose | undefined => current.get(id) ?? latest.get(id);
  const addAfter = (id: string, blocks: Loose[]) =>
    insertAfter.set(id, [...(insertAfter.get(id) ?? []), ...blocks]);

  for (const entry of entries) {
    const scene = recordData(entry, SCENE_TYPE_ID);
    if (
      !scene ||
      !isRecord(entry) ||
      typeof entry.id !== 'string' ||
      scene.returnsAsTracks === true
    ) {
      continue;
    }
    const sceneId = entry.id;
    // Stored returns all convert. Built-in defaults (a scene that stored none) become a track only when
    // a send reachable from the scene's root targets their id: a new scene has no returns of its own.
    const storedReturns = Array.isArray(scene.returnBuses);
    const wanted = storedReturns ? null : sendTargetsFrom(idOfRef(scene.rootCollectionRef), get);
    const returns = (storedReturns ? (scene.returnBuses as unknown[]) : DEFAULT_RETURN_BUSES)
      .filter((item): item is Loose => isRecord(item) && typeof item.id === 'string')
      .map((item) => item as Loose)
      .filter((item) => wanted === null || wanted.has(item.id as string));

    const newId = (returnId: string) => `${sceneId}:return:${returnId}`;
    const tracks: Loose[] = [];
    for (const item of returns) {
      const id = newId(item.id as string);
      if (taken.has(id)) {
        continue;
      }
      taken.add(id);
      const data: Loose = { isReturn: true, mute: item.mute === true };
      for (const key of COPIED) {
        if (item[key] !== undefined) {
          data[key] = item[key];
        }
      }
      tracks.push({
        schemaVersion: entry.schemaVersion,
        id,
        typeId: TRACK_TYPE_ID,
        name: item.name,
        createdAt: entry.createdAt,
        payload: { kind: 'record', data },
      });
    }
    const trackRefs = tracks.map((track) => ({ id: track.id }));

    // The root collection: the stored one, or a new one made like `createScene` does.
    const rootId = idOfRef(scene.rootCollectionRef);
    const rootEntry = rootId === null ? undefined : get(rootId);
    let nextScene: Loose = { ...scene };
    delete nextScene.returnBuses;
    nextScene.returnsAsTracks = true;
    let walkRoot: string | null = null;
    if (rootEntry && recordData(rootEntry, COLLECTION_TYPE_ID)) {
      const data = recordData(rootEntry, COLLECTION_TYPE_ID) as Loose;
      const refs = Array.isArray(data.memberRefs) ? (data.memberRefs as unknown[]) : [];
      current.set(
        rootEntry.id as string,
        withData(rootEntry, { ...data, memberRefs: [...refs, ...trackRefs] })
      );
      addAfter(rootEntry.id as string, tracks);
      walkRoot = rootEntry.id as string;
    } else {
      const newRootId = `${sceneId}:root`;
      if (!taken.has(newRootId)) {
        taken.add(newRootId);
        const root: Loose = {
          schemaVersion: entry.schemaVersion,
          id: newRootId,
          typeId: COLLECTION_TYPE_ID,
          name: 'Scene Collection',
          createdAt: entry.createdAt,
          payload: { kind: 'record', data: { memberRefs: trackRefs, mute: false } },
        };
        nextScene = { ...nextScene, rootCollectionRef: { id: newRootId } };
        addAfter(sceneId, [root, ...tracks]);
        current.set(newRootId, root);
        walkRoot = newRootId;
      }
    }
    current.set(sceneId, withData(entry, nextScene));

    // Repoint sends on everything reachable from the root that no earlier scene walked.
    const map = new Map(returns.map((item) => [item.id as string, newId(item.id as string)]));
    const stack = walkRoot === null ? [] : [walkRoot];
    while (stack.length > 0) {
      const id = stack.pop() as string;
      if (claimed.has(id)) {
        continue;
      }
      claimed.add(id);
      const block = get(id);
      if (!block) {
        continue;
      }
      const collection = recordData(block, COLLECTION_TYPE_ID);
      const data = collection ?? recordData(block, TRACK_TYPE_ID);
      if (!data) {
        continue;
      }
      if (Array.isArray(data.sends)) {
        let changed = false;
        const sends = (data.sends as unknown[]).map((send) => {
          if (isRecord(send) && typeof send.targetBusId === 'string' && map.has(send.targetBusId)) {
            changed = true;
            return { ...send, targetBusId: map.get(send.targetBusId) };
          }
          return send;
        });
        if (changed) {
          current.set(id, withData(block, { ...data, sends }));
        }
      }
      if (collection && Array.isArray(collection.memberRefs)) {
        for (const ref of collection.memberRefs as unknown[]) {
          const memberId = idOfRef(ref);
          if (memberId !== null) {
            stack.push(memberId);
          }
        }
      }
    }
  }

  if (current.size === 0) {
    return entries as T[];
  }
  const result: unknown[] = [];
  for (const entry of entries) {
    const id = isRecord(entry) && typeof entry.id === 'string' ? entry.id : null;
    result.push(id !== null && current.has(id) ? current.get(id) : entry);
    if (id !== null && insertAfter.has(id)) {
      result.push(...(insertAfter.get(id) as Loose[]));
    }
  }
  return result as T[];
}
