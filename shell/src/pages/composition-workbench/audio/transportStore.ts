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
  private snapshot: TransportSnapshot = defaultSnapshot();
  private listeners = new Set<() => void>();

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): TransportSnapshot => {
    return this.snapshot;
  };

  setPlaying(playing: boolean): void {
    if (this.snapshot.playing === playing) {
      return;
    }
    this.snapshot = { ...this.snapshot, playing };
    this.notify();
  }

  setPlayheadQuarters(quarters: number): void {
    const next = sanitizeQuarters(quarters, this.snapshot.playheadQuarters);
    if (this.snapshot.playheadQuarters === next) {
      return;
    }
    this.snapshot = { ...this.snapshot, playheadQuarters: next };
    this.notify();
  }

  setLoop(patch: Partial<LoopRegion>): void {
    const prev = this.snapshot.loop;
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
      return;
    }
    this.snapshot = {
      ...this.snapshot,
      loop: { enabled, startQuarters, endQuarters },
    };
    this.notify();
  }

  toggleLoop(): void {
    this.setLoop({ enabled: !this.snapshot.loop.enabled });
  }

  setActiveSceneId(activeSceneId: string | null): void {
    if (this.snapshot.activeSceneId === activeSceneId) {
      return;
    }
    this.snapshot = { ...this.snapshot, activeSceneId };
    this.notify();
  }

  reset(): void {
    this.snapshot = defaultSnapshot();
    this.notify();
  }

  private notify(): void {
    this.listeners.forEach((listener) => listener());
  }
}

export function createTransportStore(): TransportStore {
  return new TransportStore();
}

export const transportStore = new TransportStore();
