import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useStore, useStoreSelector } from '../../lib/core/react';
import { createStore, type ReadonlyStore, type Store } from '../../lib/core/store';
import {
  commitDataBlockEdit,
  createDataBlockFromVersion,
  convertDataBlockToPitchClass,
  editDataBlockNote,
  endEditSession as endDataBlockEditSession,
  restoreDataBlockVersion,
  type PitchClassConversionResult,
  type PacketBlock,
  type DataBlockEditResult,
} from './dataBlock';
import {
  duplicateBlock,
  getDataBlockType,
  isPacketBlock,
  type StoredDataBlock,
} from './dataBlocks/registry';
import { nextDataBlockName } from './dataBlockTypes';
import {
  describeStorageError,
  enqueueDeskTask,
  loadDesk,
  requestPersistentStorage,
  writeDeskNow,
} from './deskStore';
import { recordChange, registerHistoryApplier, type HistoryChange } from './history';
import type { DataPacket } from './model';
import type { Rational } from './musicalTime';
import { useGatedStore } from './PanelParkGate';
import { compositionStateKeys } from './usePersistentState';

/** Desk writes closer together than this are one write. */
export const DESK_WRITE_DEBOUNCE_MS = 150;

/** While a gesture is coalescing edits (a drag, typing), writes wait for it to pause this long. */
export const DESK_GESTURE_WRITE_DEBOUNCE_MS = 1000;

/**
 * The desk: data-blocks set aside for reuse, kept per browser. One provider at the workbench root so
 * every node sends to, and every view reads from, the same list.
 */
interface DeskContextValue {
  /**
   * The data-blocks the desk shows as cards: the PACKET blocks, in desk order. Record blocks (O0) are
   * stored, undone and counted as users like any block but have no card until the Outliner (O2a), so
   * they are not in this list. Use `allDataBlocks` for everything the desk holds.
   */
  dataBlocks: PacketBlock[];
  /** Every block the desk holds, packets and records, in desk order. What save and project open use. */
  allDataBlocks: StoredDataBlock[];
  /** True until the saved desk has been read; changes are refused until then. */
  loading: boolean;
  /**
   * True once loaded when the saved desk could not be read (damaged or newer): it is empty here and
   * nothing is ever written over it.
   */
  locked: boolean;
  /**
   * Why the last desk save failed, or null. Set on any failed write (or an unreadable saved desk) and
   * cleared by the next successful write; the desk shows it as a warning.
   */
  persistError: string | null;
  /**
   * Writes any pending change now. Resolves true when the stored desk is current, false when the
   * save failed or the desk has not loaded.
   */
  flushDesk(): Promise<boolean>;
  /**
   * Replaces the whole desk (opening a saved project): every data-block and its lineage, written to
   * IndexedDB in one transaction. Not an undo step (opening a project reloads the page). Refused
   * while the desk is loading or locked; on any failure (write error, another tab changed the desk)
   * nothing is stored and the desk on screen is unchanged, and the reason comes back.
   */
  replaceDesk(
    dataBlocks: StoredDataBlock[],
    options?: ReplaceDeskOptions
  ): Promise<{ ok: true } | { ok: false; error: string }>;
  /**
   * Ends the data-block's hand-edit session so its next edit starts a new version (an editor calls this
   * when it closes or another data-block becomes its target). Idle time and a different operator end a
   * session too.
   */
  endEditSession(dataBlockId: string): void;
  /** Adds any registered block (packet or record) at the end of the desk. One undo step. */
  addDataBlock(dataBlock: StoredDataBlock): void;
  /**
   * Adds a new empty data-block of a registered type (see dataBlockTypes.ts) at the end of the desk, named
   * "New data-block", "New data-block 2", and so on. One undo step. Returns the data-block, or null when the desk
   * refused it (loading or locked) or the type is unknown.
   */
  addBlankDataBlock(
    typeId: string,
    length: Rational,
    options?: { timeSignature?: string; subdivision?: number | null }
  ): PacketBlock | null;
  removeDataBlock(id: string): void;
  renameDataBlock(id: string, name: string): void;
  setDataBlockNote(id: string, note: string): void;
  /** Adds a copy named `<name> (variation)` directly after the original. */
  duplicateDataBlockById(id: string): void;
  /**
   * Adds a pitch-class copy (in the given EDO) directly after the original. Returns the conversion
   * result: `ok` when the copy was added, a refusal, or `needsSnap` when pitches are off the EDO
   * grid and `snap` was not set. The original is never changed.
   */
  convertToPitchClassById(
    id: string,
    options: { edo: number; snap?: boolean }
  ): PitchClassConversionResult;
  /**
   * The edit contract: replace the data-block's packet in place (same id, name and position), adding an
   * operator provenance step to each added or modified item. One global undo step per gesture. A packet
   * deeply equal to the current one changes nothing (`ok`, no history entry); an invalid packet or
   * an unknown id is refused and the desk is untouched. A `coalesceKey` makes a gesture's edits one
   * undo step (undo is per gesture; versions are per edit session, see `commitDataBlockEdit`).
   */
  commitDataBlockEditById(
    id: string,
    newPacket: DataPacket,
    operation: string,
    options?: { coalesceKey?: string; handEdit?: boolean }
  ): DataBlockEditResult;
  /**
   * The PACKET data-block as it is on the desk right now (not as last rendered), for an edit that must
   * start from the latest packet at the moment it commits. A record id gives undefined.
   */
  latestDataBlockById(id: string): PacketBlock | undefined;
  /** The whole desk list as it is right now (not as last rendered): what a `RefsProject` is built from. */
  latestDataBlockList(): StoredDataBlock[];
  /**
   * Replaces the desk list with the one a `RefsProject` operation returned (delete, make single user,
   * remap, purge): one undo step. Refused (false) while the desk is loading or locked, so a caller
   * applying instances in the same `recordGroup` can skip them. The same list changes nothing and is `true`.
   */
  applyDataBlockList(
    next: StoredDataBlock[],
    options?: { coalesce?: boolean; coalesceKey?: string }
  ): boolean;
  /** Moves the data-block back (or forward) to a kept version; same data-block, one undo step. */
  restoreDataBlockVersionById(id: string, versionId: string): DataBlockEditResult;
  /** Adds a new data-block made from a version, directly after the original. Returns it. */
  createDataBlockFromVersionById(id: string, versionId: string): DataBlockEditResult;
}

export interface ReplaceDeskOptions {
  /**
   * The page is about to reload from storage: write the desk but leave the one on screen alone, and
   * stop all later desk writes (debounce, pagehide, unmount) so nothing can overwrite it.
   */
  reloading?: boolean;
  /**
   * Put storage back to a desk (after a failed open): written even though a `reloading` write froze
   * the desk, which then writes again.
   */
  restore?: boolean;
}

const DeskContext = createContext<DeskContextValue | undefined>(undefined);

/**
 * One undo step's worth of desk change: the data-blocks that changed (by id, null when absent on that
 * side) and the order. Unchanged data-blocks are not copied, so a step costs what it changed.
 */
interface DeskSide {
  order: string[];
  dataBlocks: Record<string, StoredDataBlock | null>;
}

let deskStepCount = 0;

function deskStep(before: StoredDataBlock[], after: StoredDataBlock[]): HistoryChange {
  const was = new Map(before.map((dataBlock) => [dataBlock.id, dataBlock]));
  const now = new Map(after.map((dataBlock) => [dataBlock.id, dataBlock]));
  const previous: DeskSide = { order: before.map((dataBlock) => dataBlock.id), dataBlocks: {} };
  const next: DeskSide = { order: after.map((dataBlock) => dataBlock.id), dataBlocks: {} };
  new Set([...was.keys(), ...now.keys()]).forEach((id) => {
    if (was.get(id) !== now.get(id)) {
      previous.dataBlocks[id] = was.get(id) ?? null;
      next.dataBlocks[id] = now.get(id) ?? null;
    }
  });
  deskStepCount += 1;
  return {
    key: compositionStateKeys.desk,
    // Not a stored string: the desk lives in IndexedDB. The tokens only mark that the step changed.
    previous: `desk-${deskStepCount - 1}`,
    next: `desk-${deskStepCount}`,
    virtual: true,
    previousValue: previous,
    nextValue: next,
    mergeValues(existing, incoming) {
      const earlier = existing.previousValue as DeskSide;
      const later = incoming.previousValue as DeskSide;
      // What each data-block was before the whole burst: the earliest side wins.
      Object.entries(later.dataBlocks).forEach(([id, dataBlock]) => {
        if (!(id in earlier.dataBlocks)) {
          earlier.dataBlocks[id] = dataBlock;
        }
      });
      const final = incoming.nextValue as DeskSide;
      const merged = existing.nextValue as DeskSide;
      existing.nextValue = {
        order: final.order,
        dataBlocks: { ...merged.dataBlocks, ...final.dataBlocks },
      };
    },
  };
}

export function DeskProvider({ children }: { children: ReactNode }) {
  // The store is the single source of truth for the list and status. Every change writes it
  // synchronously (the setters below), and this provider's own state and `useDesk()` derive from it,
  // so no reader, effect or guard can see two different lists in one commit.
  const [store] = useState(() =>
    createStore<DeskSnapshot>({
      dataBlocks: [],
      allDataBlocks: [],
      loading: true,
      locked: false,
      persistError: null,
    })
  );
  const snapshot = useStore(store);
  const { allDataBlocks, dataBlocks, persistError, locked } = snapshot;
  const loaded = !snapshot.loading;
  /** Writes a patch to the store at once. The cards (packets) keep their array while unchanged. */
  const publish = useCallback(
    (patch: Partial<Omit<DeskSnapshot, 'dataBlocks'>>) => {
      store.set((prev) => {
        const all = patch.allDataBlocks ?? prev.allDataBlocks;
        let packets = prev.dataBlocks;
        if (all !== prev.allDataBlocks) {
          const next = all.filter(isPacketBlock);
          if (next.length !== packets.length || !next.every((block, i) => block === packets[i])) {
            packets = next;
          }
        }
        const merged: DeskSnapshot = { ...prev, ...patch, dataBlocks: packets };
        return merged.allDataBlocks === prev.allDataBlocks &&
          merged.loading === prev.loading &&
          merged.locked === prev.locked &&
          merged.persistError === prev.persistError
          ? prev
          : merged;
      });
    },
    [store]
  );
  const setDataBlocks = useCallback(
    (next: StoredDataBlock[]) => publish({ allDataBlocks: next }),
    [publish]
  );
  const setPersistError = useCallback(
    (error: string | null) => publish({ persistError: error }),
    [publish]
  );
  // Undo and redo are workbench-wide (history.ts); the desk only records through it. The refs let
  // several changes in one event see each other.
  const dataBlocksRef = useRef<StoredDataBlock[]>([]);
  const loadedRef = useRef(false);
  // False when the stored desk could not be read: it is left alone, nothing is ever written over it.
  const writableRef = useRef(false);
  // The data-blocks as last written (by reference), and the list that was current then.
  const storedRef = useRef<Map<string, unknown>>(new Map());
  const settledRef = useRef<StoredDataBlock[] | null>(null);
  // The store's rev as this tab last read or wrote it; a write is refused if another tab moved it.
  const revRef = useRef(0);
  const timerRef = useRef<number | undefined>(undefined);
  // Whether the latest change belongs to a gesture (it waits longer before writing).
  const gestureRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    void loadDesk().then((result) => {
      if (cancelled) {
        return;
      }
      dataBlocksRef.current = result.dataBlocks;
      storedRef.current = result.stored;
      revRef.current = result.rev;
      settledRef.current = result.dataBlocks;
      writableRef.current = result.writable;
      loadedRef.current = true;
      publish({
        allDataBlocks: result.dataBlocks,
        locked: !result.writable,
        persistError: result.error ?? null,
        loading: false,
      });
      requestPersistentStorage();
    });
    return () => {
      cancelled = true;
    };
  }, [publish]);

  /** Queues a write of the latest desk. Serialised with every other desk read and write. */
  const flushNow = useCallback((): Promise<boolean> => {
    window.clearTimeout(timerRef.current);
    timerRef.current = undefined;
    if (!loadedRef.current || !writableRef.current) {
      return Promise.resolve(false);
    }
    return enqueueDeskTask(async () => {
      const target = dataBlocksRef.current;
      if (!writableRef.current) {
        return false;
      }
      if (target === settledRef.current) {
        return true;
      }
      try {
        revRef.current = await writeDeskNow({
          dataBlocks: target,
          stored: storedRef.current,
          expectedRev: revRef.current,
        });
        storedRef.current = new Map(target.map((dataBlock) => [dataBlock.id, dataBlock]));
        settledRef.current = target;
        setPersistError(null);
        return true;
      } catch (error) {
        setPersistError(describeStorageError(error));
        return false;
      }
    });
  }, [setPersistError]);

  // Any change after load is written, lightly debounced. The first effect run after load finds the
  // list already settled, so loading never writes.
  useEffect(() => {
    if (!loaded || allDataBlocks === settledRef.current) {
      return;
    }
    window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(
      () => void flushNow(),
      gestureRef.current ? DESK_GESTURE_WRITE_DEBOUNCE_MS : DESK_WRITE_DEBOUNCE_MS
    );
  }, [loaded, allDataBlocks, flushNow]);

  // Leaving (unmount or closing the page) writes what is pending.
  useEffect(() => {
    const onHide = () => void flushNow();
    window.addEventListener('pagehide', onHide);
    return () => {
      window.removeEventListener('pagehide', onHide);
      void flushNow();
    };
  }, [flushNow]);

  // Undo and redo hand a step's side back here.
  useEffect(
    () =>
      registerHistoryApplier(compositionStateKeys.desk, (_raw, value) => {
        const side = value as DeskSide | undefined;
        if (!side || !loadedRef.current || !writableRef.current) {
          return false;
        }
        const live = new Map(dataBlocksRef.current.map((dataBlock) => [dataBlock.id, dataBlock]));
        const next: StoredDataBlock[] = [];
        for (const id of side.order) {
          const dataBlock = id in side.dataBlocks ? side.dataBlocks[id] : live.get(id);
          if (!dataBlock) {
            return false;
          }
          next.push(dataBlock);
        }
        dataBlocksRef.current = next;
        setDataBlocks(next);
        return true;
      }),
    [setDataBlocks]
  );

  /**
   * The single path for every desk change. `updater` returns the next list, or the same array to
   * change nothing (no history entry). A real change records a data-block-level step in the shared
   * history. Refused while the saved desk is still loading, so it can never be overwritten.
   */
  const applyChange = useCallback(
    (
      updater: (current: StoredDataBlock[]) => StoredDataBlock[],
      options: { coalesce?: boolean; coalesceKey?: string } = {}
    ): boolean => {
      // A locked desk (unreadable saved desk) or one frozen for a project open never saves, so an
      // edit there would be lost on reload: refuse it.
      if (!loadedRef.current || !writableRef.current) {
        return false;
      }
      const current = dataBlocksRef.current;
      const next = updater(current);
      if (next === current) {
        return false;
      }
      dataBlocksRef.current = next;
      gestureRef.current = options.coalesce ?? false;
      setDataBlocks(next);
      recordChange(deskStep(current, next), {
        coalesce: options.coalesce ?? false,
        coalesceKey: options.coalesceKey,
      });
      return true;
    },
    [setDataBlocks]
  );

  /** The refusal for an edit that cannot land, checked before anything records an edit session. */
  const refusal = useCallback((): DataBlockEditResult | null => {
    if (!loadedRef.current) {
      return {
        ok: false,
        error: 'The desk is still loading, so the data-block cannot be edited yet.',
      };
    }
    if (!writableRef.current) {
      return { ok: false, error: 'The desk is not accepting changes right now.' };
    }
    return null;
  }, []);

  const addDataBlock = useCallback(
    (dataBlock: StoredDataBlock) => {
      applyChange((current) => [...current, dataBlock]);
    },
    [applyChange]
  );
  const addBlankDataBlock = useCallback(
    (
      typeId: string,
      length: Rational,
      options?: { timeSignature?: string; subdivision?: number | null }
    ): PacketBlock | null => {
      const type = getDataBlockType(typeId);
      if (!type) {
        return null;
      }
      const dataBlock = type.createBlank({
        id: newDataBlockId(),
        createdAt: new Date().toISOString(),
        name: nextDataBlockName(dataBlocksRef.current),
        length,
        timeSignature: options?.timeSignature,
        subdivision: options?.subdivision,
      });
      // New data-block creates packet types only; a record type is created by its own flow (O1).
      if (!isPacketBlock(dataBlock)) {
        return null;
      }
      return applyChange((current) => [...current, dataBlock]) ? dataBlock : null;
    },
    [applyChange]
  );
  const removeDataBlock = useCallback(
    (id: string) =>
      applyChange((current) => {
        const next = current.filter((dataBlock) => dataBlock.id !== id);
        return next.length === current.length ? current : next;
      }),
    [applyChange]
  );
  const renameDataBlock = useCallback(
    (id: string, name: string) =>
      applyChange((current) =>
        current.some((dataBlock) => dataBlock.id === id && dataBlock.name !== name)
          ? current.map((dataBlock) => (dataBlock.id === id ? { ...dataBlock, name } : dataBlock))
          : current
      ),
    [applyChange]
  );
  const setDataBlockNote = useCallback(
    (id: string, note: string) =>
      applyChange((current) => {
        const target = current.find((dataBlock) => dataBlock.id === id);
        if (!target) {
          return current;
        }
        const edited = editDataBlockNote(target, note);
        return edited.note === target.note
          ? current
          : current.map((dataBlock) => (dataBlock.id === id ? edited : dataBlock));
      }),
    [applyChange]
  );
  const duplicateDataBlockById = useCallback(
    (id: string) => {
      const request = { id: newDataBlockId(), createdAt: new Date().toISOString() };
      applyChange((current) => {
        const index = current.findIndex((dataBlock) => dataBlock.id === id);
        if (index < 0) {
          return current;
        }
        const next = [...current];
        next.splice(index + 1, 0, duplicateBlock(current[index], request));
        return next;
      });
    },
    [applyChange]
  );
  const convertToPitchClassById = useCallback(
    (id: string, options: { edo: number; snap?: boolean }): PitchClassConversionResult => {
      const source = dataBlocksRef.current.find((dataBlock) => dataBlock.id === id);
      if (!source || !isPacketBlock(source)) {
        return { ok: false, error: 'That data-block is no longer on the desk.' };
      }
      const result = convertDataBlockToPitchClass(source, {
        id: newDataBlockId(),
        createdAt: new Date().toISOString(),
        ...options,
      });
      if (!result.ok) {
        return result;
      }
      applyChange((current) => {
        const index = current.findIndex((dataBlock) => dataBlock.id === id);
        if (index < 0) {
          return current;
        }
        const next = [...current];
        next.splice(index + 1, 0, result.dataBlock);
        return next;
      });
      return result;
    },
    [applyChange]
  );
  const latestDataBlockById = useCallback((id: string) => {
    const found = dataBlocksRef.current.find((dataBlock) => dataBlock.id === id);
    return found && isPacketBlock(found) ? found : undefined;
  }, []);

  const latestDataBlockList = useCallback(() => dataBlocksRef.current, []);
  const applyDataBlockList = useCallback(
    (next: StoredDataBlock[], options?: { coalesce?: boolean; coalesceKey?: string }): boolean => {
      if (!loadedRef.current || !writableRef.current) {
        return false;
      }
      const current = dataBlocksRef.current;
      const same = next.length === current.length && next.every((block, i) => block === current[i]);
      if (same) {
        return true;
      }
      applyChange(() => next, options);
      return true;
    },
    [applyChange]
  );

  const commitDataBlockEditById = useCallback(
    (
      id: string,
      newPacket: DataPacket,
      operation: string,
      options?: { coalesceKey?: string; handEdit?: boolean }
    ): DataBlockEditResult => {
      const target = dataBlocksRef.current.find((dataBlock) => dataBlock.id === id);
      if (!target || !isPacketBlock(target)) {
        return { ok: false, error: 'That data-block is no longer on the desk.' };
      }
      const refused = refusal();
      if (refused) {
        return refused;
      }
      const result = commitDataBlockEdit(target, newPacket, operation, {
        handEdit: options?.handEdit,
      });
      if (!result.ok) {
        return result;
      }
      if (result.dataBlock === target) {
        return result;
      }
      applyChange(
        (current) =>
          current.some((dataBlock) => dataBlock.id === id)
            ? current.map((dataBlock) => (dataBlock.id === id ? result.dataBlock : dataBlock))
            : current,
        { coalesce: options?.coalesceKey !== undefined, coalesceKey: options?.coalesceKey }
      );
      return result;
    },
    [applyChange, refusal]
  );
  const restoreDataBlockVersionById = useCallback(
    (id: string, versionId: string): DataBlockEditResult => {
      const target = dataBlocksRef.current.find((dataBlock) => dataBlock.id === id);
      if (!target || !isPacketBlock(target)) {
        return { ok: false, error: 'That data-block is no longer on the desk.' };
      }
      const refused = refusal();
      if (refused) {
        return refused;
      }
      const result = restoreDataBlockVersion(target, versionId);
      if (!result.ok || result.dataBlock === target) {
        return result;
      }
      applyChange((current) =>
        current.some((dataBlock) => dataBlock.id === id)
          ? current.map((dataBlock) => (dataBlock.id === id ? result.dataBlock : dataBlock))
          : current
      );
      return result;
    },
    [applyChange, refusal]
  );
  const createDataBlockFromVersionById = useCallback(
    (id: string, versionId: string): DataBlockEditResult => {
      const source = dataBlocksRef.current.find((dataBlock) => dataBlock.id === id);
      if (!source || !isPacketBlock(source)) {
        return { ok: false, error: 'That data-block is no longer on the desk.' };
      }
      const refused = refusal();
      if (refused) {
        return refused;
      }
      const result = createDataBlockFromVersion(source, versionId, {
        id: newDataBlockId(),
        createdAt: new Date().toISOString(),
      });
      if (!result.ok) {
        return result;
      }
      applyChange((current) => {
        const index = current.findIndex((dataBlock) => dataBlock.id === id);
        if (index < 0) {
          return current;
        }
        const next = [...current];
        next.splice(index + 1, 0, result.dataBlock);
        return next;
      });
      return result;
    },
    [applyChange, refusal]
  );
  const replaceDesk = useCallback(
    (
      next: StoredDataBlock[],
      options: ReplaceDeskOptions = {}
    ): Promise<{ ok: true } | { ok: false; error: string }> => {
      if (!loadedRef.current) {
        return Promise.resolve({ ok: false, error: 'The desk is still loading.' });
      }
      if (!writableRef.current && !options.restore) {
        return Promise.resolve({
          ok: false,
          error: 'The saved desk could not be read, so it cannot be replaced.',
        });
      }
      return enqueueDeskTask(async () => {
        try {
          revRef.current = await writeDeskNow({
            dataBlocks: next,
            stored: storedRef.current,
            expectedRev: revRef.current,
          });
        } catch (error) {
          if (options.restore) {
            // Storage still holds the project's desk; the desk on screen writes over it on the next
            // change (the rev is current), so it must be writable again and unsettled.
            writableRef.current = true;
            settledRef.current = null;
          }
          return { ok: false as const, error: describeStorageError(error) };
        }
        storedRef.current = new Map(next.map((dataBlock) => [dataBlock.id, dataBlock]));
        settledRef.current = next;
        if (options.reloading) {
          // The page is about to reload from storage: leave what is on screen alone (replacing it
          // would republish nodes and fire resets on the old page) and write nothing more.
          window.clearTimeout(timerRef.current);
          timerRef.current = undefined;
          writableRef.current = false;
        } else if (options.restore) {
          // Storage is back to the desk that is on screen, and the page keeps running.
          writableRef.current = true;
        } else {
          dataBlocksRef.current = next;
          setDataBlocks(next);
        }
        setPersistError(null);
        return { ok: true as const };
      });
    },
    [setDataBlocks, setPersistError]
  );
  const endEditSession = useCallback(
    (dataBlockId: string) => endDataBlockEditSession(dataBlockId),
    []
  );
  const value = useMemo(
    () => ({
      dataBlocks,
      allDataBlocks,
      loading: !loaded,
      locked,
      persistError,
      flushDesk: flushNow,
      replaceDesk,
      endEditSession,
      addDataBlock,
      addBlankDataBlock,
      removeDataBlock,
      renameDataBlock,
      setDataBlockNote,
      duplicateDataBlockById,
      convertToPitchClassById,
      commitDataBlockEditById,
      latestDataBlockById,
      latestDataBlockList,
      applyDataBlockList,
      restoreDataBlockVersionById,
      createDataBlockFromVersionById,
    }),
    [
      dataBlocks,
      allDataBlocks,
      loaded,
      locked,
      persistError,
      flushNow,
      replaceDesk,
      endEditSession,
      addDataBlock,
      addBlankDataBlock,
      removeDataBlock,
      renameDataBlock,
      setDataBlockNote,
      duplicateDataBlockById,
      convertToPitchClassById,
      commitDataBlockEditById,
      latestDataBlockById,
      latestDataBlockList,
      applyDataBlockList,
      restoreDataBlockVersionById,
      createDataBlockFromVersionById,
    ]
  );
  // Every callback below has stable identity (their deps are stable refs), so this never changes.
  const actions = useMemo<DeskActions>(
    () => ({
      flushDesk: flushNow,
      replaceDesk,
      endEditSession,
      addDataBlock,
      addBlankDataBlock,
      removeDataBlock,
      renameDataBlock,
      setDataBlockNote,
      duplicateDataBlockById,
      convertToPitchClassById,
      commitDataBlockEditById,
      latestDataBlockById,
      latestDataBlockList,
      applyDataBlockList,
      restoreDataBlockVersionById,
      createDataBlockFromVersionById,
    }),
    [
      flushNow,
      replaceDesk,
      endEditSession,
      addDataBlock,
      addBlankDataBlock,
      removeDataBlock,
      renameDataBlock,
      setDataBlockNote,
      duplicateDataBlockById,
      convertToPitchClassById,
      commitDataBlockEditById,
      latestDataBlockById,
      latestDataBlockList,
      applyDataBlockList,
      restoreDataBlockVersionById,
      createDataBlockFromVersionById,
    ]
  );
  return (
    <DeskStoreContext.Provider value={store}>
      <DeskActionsContext.Provider value={actions}>
        <DeskContext.Provider value={value}>{children}</DeskContext.Provider>
      </DeskActionsContext.Provider>
    </DeskStoreContext.Provider>
  );
}

export type DeskSnapshot = Pick<
  DeskContextValue,
  'dataBlocks' | 'allDataBlocks' | 'loading' | 'locked' | 'persistError'
>;
export type DeskActions = Omit<DeskContextValue, keyof DeskSnapshot>;

const DeskStoreContext = createContext<Store<DeskSnapshot> | undefined>(undefined);
const DeskActionsContext = createContext<DeskActions | undefined>(undefined);

function useDeskStoreValue(): Store<DeskSnapshot> {
  const store = useContext(DeskStoreContext);
  if (!store) {
    throw new Error('The desk hooks must be used within a DeskProvider.');
  }
  return store;
}

/** The desk store itself, ungated (for a derived store such as the scene evaluation). */
export function useDeskStore(): ReadonlyStore<DeskSnapshot> {
  return useDeskStoreValue();
}

/** A slice of the desk; redraws only when the slice changes (`isEqual`, default `Object.is`). */
export function useDeskSelector<S>(
  select: (snapshot: DeskSnapshot) => S,
  isEqual: (prev: S, next: S) => boolean = Object.is
): S {
  return useStoreSelector(useGatedStore(useDeskStoreValue()), select, isEqual);
}

/**
 * The packet block with this id, or undefined (also with no provider or a null id). Redraws only
 * when that block object changes: blocks are replaced, never mutated.
 */
export function useDeskBlock(id: string | null | undefined): PacketBlock | undefined {
  const store = useGatedStore(useContext(DeskStoreContext) ?? emptyDeskStore);
  return useStoreSelector(
    store,
    (snapshot) =>
      id === null || id === undefined
        ? undefined
        : snapshot.dataBlocks.find((block) => block.id === id),
    Object.is
  );
}

// What a reader outside a provider sees: an empty, loaded desk.
const emptyDeskStore = createStore<DeskSnapshot>({
  dataBlocks: [],
  allDataBlocks: [],
  loading: false,
  locked: false,
  persistError: null,
});

function sameStatus(a: DeskStatus, b: DeskStatus): boolean {
  return a.loading === b.loading && a.locked === b.locked;
}

export interface DeskStatus {
  loading: boolean;
  locked: boolean;
}

/** Whether the desk is still loading or locked; redraws only when one of them changes. */
export function useDeskStatus(): DeskStatus {
  return useDeskSelector(
    (snapshot) => ({ loading: snapshot.loading, locked: snapshot.locked }),
    sameStatus
  );
}

const selectLoading = (snapshot: DeskSnapshot) => snapshot.loading;

/** `useDeskStatus().loading`, or false outside a provider (the project menu may render alone). */
export function useOptionalDeskLoading(): boolean {
  const store = useGatedStore(useContext(DeskStoreContext) ?? emptyDeskStore);
  return useStoreSelector(store, selectLoading, Object.is);
}

/**
 * A stable function that reads the whole desk (list, status and actions) as it is at the moment of
 * the call, or undefined outside a provider. For handlers (Save, Open) that need the desk only when
 * they run, so the reader never redraws on a desk change.
 */
export function useOptionalDeskNow(): (() => DeskSnapshot & DeskActions) | undefined {
  const store = useContext(DeskStoreContext);
  const actions = useContext(DeskActionsContext);
  return useMemo(
    () => (store && actions ? () => ({ ...store.get(), ...actions }) : undefined),
    [store, actions]
  );
}

/** The desk's actions: stable, never redraws on a desk change. */
export function useDeskActions(): DeskActions {
  const actions = useContext(DeskActionsContext);
  if (!actions) {
    throw new Error('useDeskActions must be used within a DeskProvider.');
  }
  return actions;
}

export function useDesk() {
  const value = useContext(DeskContext);
  if (!value) {
    throw new Error('useDesk must be used within a DeskProvider.');
  }
  return value;
}

/** Whether a desk provider is above (the project menu may render outside one). Never redraws. */
export function useHasDesk(): boolean {
  return useContext(DeskStoreContext) !== undefined;
}

export function newDataBlockId() {
  return `data-block-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}
