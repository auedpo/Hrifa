import { createStore } from '../../../lib/core';

export interface LoopRegion {
  enabled: boolean;
  startQuarters: number;
  endQuarters: number;
}

export interface TransportSnapshot {
  playing: boolean;
  playheadQuarters: number;
  loop: LoopRegion;
  activeSceneId: string | null;
}

export interface CoarseTransportSnapshot {
  playing: boolean;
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

const MIN_LOOP_QUARTERS = 0.0625;

const defaultLoop = (): LoopRegion => ({
  enabled: false,
  startQuarters: 0,
  endQuarters: 4,
});

const defaultSnapshot = (): TransportSnapshot => ({
  playing: false,
  playheadQuarters: 0,
  loop: defaultLoop(),
  activeSceneId: null,
});

const defaultCoarse = (): CoarseTransportSnapshot => ({
  playing: false,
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
  private toggleHandlers: Array<() => void> = [];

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
    if (
      cur.playing === snap.playing &&
      cur.activeSceneId === snap.activeSceneId &&
      cur.loop.enabled === snap.loop.enabled &&
      cur.loop.startQuarters === snap.loop.startQuarters &&
      cur.loop.endQuarters === snap.loop.endQuarters
    ) {
      return;
    }
    this.coarseStore.set({
      playing: snap.playing,
      loop: snap.loop,
      activeSceneId: snap.activeSceneId,
    });
  }

  registerController(controller: TransportController | null): void {
    this.controller = controller;
  }

  registerToggle(handler: () => void): () => void {
    this.toggleHandlers.push(handler);
    return () => {
      const idx = this.toggleHandlers.lastIndexOf(handler);
      if (idx >= 0) {
        this.toggleHandlers.splice(idx, 1);
      }
    };
  }

  requestToggle(): boolean {
    const handler = this.toggleHandlers[this.toggleHandlers.length - 1];
    if (!handler) {
      return false;
    }
    handler();
    return true;
  }

  requestSeek(quarters: number): void {
    if (this.controller) {
      this.controller.seek(quarters);
    } else {
      this.setPlayheadQuarters(quarters);
    }
  }

  requestStop(): void {
    if (this.controller) {
      this.controller.stop();
    } else {
      this.setPlaying(false);
    }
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
      return;
    }
    this.store.set({ ...prev, playheadQuarters: next });
    this.notifyPlayhead();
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
    this.toggleHandlers = [];
    this.store.reset();
    this.coarseStore.reset();
    this.notifyPlayhead();
  }
}

export function createTransportStore(): TransportStore {
  return new TransportStore();
}

export const transportStore = new TransportStore();
