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

function sanitizeQuarters(value: number, fallback = 0): number {
  if (!Number.isFinite(value)) {
    return fallback;
  }
  return Math.max(0, value);
}

/**
 * External transport state outside undo history (`W-7`) for `useSyncExternalStore`.
 * Holds `playing`, `playheadQuarters`, `loop`, and `activeSceneId`.
 */
export class TransportStore {
  private store = createStore<TransportSnapshot>(defaultSnapshot);

  subscribe = (listener: () => void): (() => void) => {
    return this.store.subscribeReact(listener);
  };

  getSnapshot = (): TransportSnapshot => {
    return this.store.get();
  };

  setPlaying(playing: boolean): void {
    this.store.set((prev) => (prev.playing === playing ? prev : { ...prev, playing }));
  }

  setPlayheadQuarters(quarters: number): void {
    this.store.set((prev) => {
      const next = sanitizeQuarters(quarters, prev.playheadQuarters);
      return prev.playheadQuarters === next ? prev : { ...prev, playheadQuarters: next };
    });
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
  }

  toggleLoop(): void {
    this.setLoop({ enabled: !this.store.get().loop.enabled });
  }

  setActiveSceneId(activeSceneId: string | null): void {
    this.store.set((prev) =>
      prev.activeSceneId === activeSceneId ? prev : { ...prev, activeSceneId }
    );
  }

  reset(): void {
    this.store.reset();
  }
}

export function createTransportStore(): TransportStore {
  return new TransportStore();
}

export const transportStore = new TransportStore();
