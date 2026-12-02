import { createStore } from '../../../lib/core';
import type { PersistedStore } from '../../../lib/core/store';
import { isReloading } from '../reloading';
import { savedTransportPosition, type SavedTransportPosition } from './savedTransportPosition';

export interface LoopRegion {
  enabled: boolean;
  startQuarters: number;
  endQuarters: number;
}

export interface TransportSnapshot {
  playing: boolean;
  playheadQuarters: number;
  /** Where Play starts and Stop returns to (fixes-2 M11); equals the playhead while stopped. */
  playStartQuarters: number;
  loop: LoopRegion;
  activeSceneId: string | null;
}

export interface CoarseTransportSnapshot {
  playing: boolean;
  /** Why the owning controller would refuse to start (null when it can start). */
  refusal: string | null;
  /** True while a playback owner (the Arranger's scene playback) has registered a toggle. */
  hasOwner: boolean;
  loop: LoopRegion;
  activeSceneId: string | null;
}

export interface PlayheadAnchor {
  audioTime: number;
  quarters: number;
  secPerQuarter: number;
  minQ: number;
  maxQ: number;
  playing: boolean;
}

export interface TransportController {
  seek(quarters: number): void;
  stop(): void;
}

/** Unregisters a toggle owner when called; `setRefusal` publishes that owner's refusal. */
export type ToggleRegistration = (() => void) & { setRefusal(refusal: string | null): void };

interface ToggleOwner {
  handler: () => void;
  refusal: string | null;
}

const MIN_LOOP_QUARTERS = 0.0625;

const defaultLoop = (): LoopRegion => ({
  enabled: false,
  startQuarters: 0,
  endQuarters: 4,
});

const defaultSnapshot = (): TransportSnapshot => ({
  playing: false,
  playheadQuarters: 0,
  playStartQuarters: 0,
  loop: defaultLoop(),
  activeSceneId: null,
});

const defaultCoarse = (): CoarseTransportSnapshot => ({
  playing: false,
  refusal: null,
  hasOwner: false,
  loop: defaultLoop(),
  activeSceneId: null,
});

function sanitizeQuarters(value: number, fallback = 0): number {
  if (!Number.isFinite(value)) {
    return fallback;
  }
  return Math.max(0, value);
}

/**
 * External transport state outside undo history (`W-7`) for `useSyncExternalStore`.
 * Splits coarse React state (`playing`, `loop`, `activeSceneId`) from the 40 Hz / 60 fps
 * imperative playhead clock (`W-102`) so playback never triggers full-workbench React re-renders.
 */
export class TransportStore {
  private store = createStore<TransportSnapshot>(defaultSnapshot);
  private coarseStore = createStore<CoarseTransportSnapshot>(defaultCoarse);
  private playheadListeners = new Set<() => void>();
  private anchor: PlayheadAnchor | null = null;
  private controller: TransportController | null = null;
  private owners: ToggleOwner[] = [];
  private refusal: string | null = null;

  /**
   * Where the loop and the playhead are remembered (fixes-2 M9). Only the app's own store has one; a
   * store made without it (tests) never touches storage.
   */
  constructor(private readonly position?: PersistedStore<SavedTransportPosition>) {}

  /** Reads the remembered loop and playhead into this store; called once when the page mounts, before the first play. */
  hydrateSaved(): void {
    if (!this.position) {
      return;
    }
    const saved = this.position.reload();
    this.store.set((prev) => ({
      ...prev,
      playheadQuarters: saved.playheadQuarters,
      playStartQuarters: saved.playheadQuarters,
      loop: { ...saved.loop },
    }));
    this.syncCoarse();
    this.notifyPlayhead();
  }

  /** Writes the loop and playhead when they differ from what is saved. Never called per frame or per drag move. */
  saveNow(): void {
    // While a project open reloads the page, a stop here would write the old project's loop over the opened one's
    // (M9 review; like every other workbench writer).
    if (!this.position || isReloading()) {
      return;
    }
    // The stored `playheadQuarters` field holds the PLAY START (where Space returns to), not the moving playhead.
    const { loop, playStartQuarters: playheadQuarters } = this.store.get();
    const saved = this.position.get();
    if (
      saved.playheadQuarters === playheadQuarters &&
      saved.loop.enabled === loop.enabled &&
      saved.loop.startQuarters === loop.startQuarters &&
      saved.loop.endQuarters === loop.endQuarters
    ) {
      return;
    }
    this.position.set({ loop: { ...loop }, playheadQuarters });
  }

  /** The playback owner (the Arranger's scene playback; AUDITFIXES-6). */
  private activeOwner(): ToggleOwner | undefined {
    return this.owners[this.owners.length - 1];
  }

  subscribe = (listener: () => void): (() => void) => {
    return this.store.subscribeReact(listener);
  };

  getSnapshot = (): TransportSnapshot => {
    return this.store.get();
  };

  /**
   * Coarse React subscription: fires ONLY when `playing`, `loop`, or `activeSceneId` changes,
   * never on playhead ticks (`W-102`).
   */
  subscribeCoarse = (listener: () => void): (() => void) => {
    return this.coarseStore.subscribeReact(listener);
  };

  getCoarseSnapshot = (): CoarseTransportSnapshot => {
    return this.coarseStore.get();
  };

  subscribePlayhead = (listener: () => void): (() => void) => {
    this.playheadListeners.add(listener);
    return () => {
      this.playheadListeners.delete(listener);
    };
  };

  private notifyPlayhead(): void {
    for (const listener of [...this.playheadListeners]) {
      if (this.playheadListeners.has(listener)) {
        listener();
      }
    }
  }

  private syncCoarse(): void {
    const snap = this.store.get();
    const cur = this.coarseStore.get();
    const owner = this.activeOwner();
    const hasOwner = owner !== undefined;
    const refusal = owner ? owner.refusal : this.refusal;
    if (
      cur.playing === snap.playing &&
      cur.activeSceneId === snap.activeSceneId &&
      cur.refusal === refusal &&
      cur.hasOwner === hasOwner &&
      cur.loop.enabled === snap.loop.enabled &&
      cur.loop.startQuarters === snap.loop.startQuarters &&
      cur.loop.endQuarters === snap.loop.endQuarters
    ) {
      return;
    }
    this.coarseStore.set({
      playing: snap.playing,
      refusal,
      hasOwner,
      loop: snap.loop,
      activeSceneId: snap.activeSceneId,
    });
  }

  /** Refusal shown while no toggle owner is registered (owners publish through their registration). */
  setRefusal(refusal: string | null): void {
    this.refusal = refusal;
    this.syncCoarse();
  }

  registerController(controller: TransportController | null): void {
    this.controller = controller;
  }

  registerToggle(handler: () => void): ToggleRegistration {
    const owner: ToggleOwner = { handler, refusal: null };
    this.owners.push(owner);
    this.syncCoarse();
    const unregister = () => {
      const idx = this.owners.lastIndexOf(owner);
      if (idx >= 0) {
        this.owners.splice(idx, 1);
        this.syncCoarse();
      }
    };
    return Object.assign(unregister, {
      setRefusal: (refusal: string | null) => {
        owner.refusal = refusal;
        this.syncCoarse();
      },
    });
  }

  requestToggle(): boolean {
    const owner = this.activeOwner();
    if (!owner) {
      return false;
    }
    owner.handler();
    return true;
  }

  /**
   * A USER seek (ruler click, typed position, editor ruler, Stop while stopped): the play start and the playhead
   * both go there. The scheduler's own seek and loop wrap call `setPlayheadQuarters` and never move the play start.
   */
  requestSeek(quarters: number): void {
    this.setPlayStartQuarters(quarters);
    if (this.controller) {
      this.controller.seek(quarters);
    } else {
      this.setPlayheadQuarters(quarters);
    }
  }

  /**
   * Stop while playing: the playhead returns to the play start (fixes-2 M11). While stopped it does nothing:
   * "Stop again goes to bar 1" belongs to the Stop button alone (`TransportBar`), never to the Export dialog
   * or a cancelled start, which also call this (M11 review).
   */
  requestStop(): void {
    if (!this.store.get().playing) {
      return;
    }
    if (this.controller) {
      this.controller.stop();
    } else {
      this.setPlaying(false);
    }
    this.setPlayheadQuarters(this.store.get().playStartQuarters);
  }

  /** Pause: stop where the playhead is, and the play start moves there (fixes-2 M11). */
  requestPause(): void {
    const snap = this.store.get();
    if (!snap.playing) {
      return;
    }
    this.store.set({ ...snap, playStartQuarters: snap.playheadQuarters });
    this.requestStop();
  }

  /**
   * A lane click or a clip selection (fixes-2 M11 rows 7 to 9): while stopped it is a seek (play start and
   * playhead); while playing only the play start moves, playback goes on and the next stop returns there.
   */
  requestPlayStart(quarters: number): void {
    if (!this.store.get().playing) {
      this.requestSeek(quarters);
      return;
    }
    this.setPlayStartQuarters(quarters);
    this.saveNow();
  }

  /** Moves the play start marker only; the caller moves the playhead (a seek does both). */
  setPlayStartQuarters(quarters: number): void {
    const prev = this.store.get();
    const next = sanitizeQuarters(quarters, prev.playStartQuarters);
    if (prev.playStartQuarters === next) {
      return;
    }
    this.store.set({ ...prev, playStartQuarters: next });
    this.notifyPlayhead();
  }

  setPlayheadAnchor(anchor: PlayheadAnchor | null): void {
    this.anchor = anchor;
  }

  getInterpolatedPlayheadQuarters(audioNow?: number): number {
    const a = this.anchor;
    if (
      a &&
      a.playing &&
      audioNow !== undefined &&
      Number.isFinite(audioNow) &&
      a.secPerQuarter > 0
    ) {
      const dt = audioNow - a.audioTime;
      const candidate = a.quarters + dt / a.secPerQuarter;
      return Math.max(a.minQ, Math.min(a.maxQ, candidate));
    }
    return this.store.get().playheadQuarters;
  }

  setPlaying(playing: boolean): void {
    this.store.set((prev) => (prev.playing === playing ? prev : { ...prev, playing }));
    if (!playing) {
      this.anchor = null;
    }
    this.syncCoarse();
    this.notifyPlayhead();
    if (!playing) {
      this.saveNow();
    }
  }

  /**
   * Updates `playheadQuarters` for imperative playhead readers without triggering `coarseStore`
   * React re-renders (`W-102`). Still updates `store` snapshot for `getSnapshot()` callers.
   */
  setPlayheadQuartersSilent(quarters: number): void {
    const prev = this.store.get();
    const next = sanitizeQuarters(quarters, prev.playheadQuarters);
    if (prev.playheadQuarters === next) {
      return;
    }
    this.store.set({ ...prev, playheadQuarters: next });
    this.notifyPlayhead();
  }

  setPlayheadQuarters(quarters: number): void {
    const prev = this.store.get();
    const next = sanitizeQuarters(quarters, prev.playheadQuarters);
    this.anchor = null;
    if (prev.playheadQuarters === next) {
      this.notifyPlayhead();
      this.saveNow();
      return;
    }
    this.store.set({ ...prev, playheadQuarters: next });
    this.notifyPlayhead();
    this.saveNow();
  }

  setLoop(patch: Partial<LoopRegion>): void {
    this.store.set((prevSnapshot) => {
      const prev = prevSnapshot.loop;
      const startQuarters =
        patch.startQuarters !== undefined
          ? sanitizeQuarters(patch.startQuarters, prev.startQuarters)
          : prev.startQuarters;
      const rawEnd =
        patch.endQuarters !== undefined
          ? sanitizeQuarters(patch.endQuarters, prev.endQuarters)
          : prev.endQuarters;
      const endQuarters = Math.max(startQuarters + MIN_LOOP_QUARTERS, rawEnd);
      const enabled = patch.enabled ?? prev.enabled;
      if (
        prev.enabled === enabled &&
        prev.startQuarters === startQuarters &&
        prev.endQuarters === endQuarters
      ) {
        return prevSnapshot;
      }
      return {
        ...prevSnapshot,
        loop: { enabled, startQuarters, endQuarters },
      };
    });
    this.syncCoarse();
  }

  toggleLoop(): void {
    this.setLoop({ enabled: !this.store.get().loop.enabled });
    this.saveNow();
  }

  setActiveSceneId(activeSceneId: string | null): void {
    this.store.set((prev) =>
      prev.activeSceneId === activeSceneId ? prev : { ...prev, activeSceneId }
    );
    this.syncCoarse();
  }

  reset(): void {
    this.anchor = null;
    this.controller = null;
    this.owners = [];
    this.refusal = null;
    this.store.reset();
    this.coarseStore.reset();
    this.notifyPlayhead();
  }
}

export function createTransportStore(
  position?: PersistedStore<SavedTransportPosition>
): TransportStore {
  return new TransportStore(position);
}

export const transportStore = new TransportStore(savedTransportPosition);
