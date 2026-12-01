import type { ReadonlyStore } from '../../lib/core/store';

/**
 * Whether a dock panel is parked (an inactive tab, a collapsed or narrow-hidden docker, a `keepMounted`
 * panel outside the screenset), as the dock marks it on the panel's host (`data-parked`, parking.ts).
 * Pure: the React side (`PanelParkGate.tsx`) reads the mark and calls `set`.
 */
export interface ParkGate {
  isParked(): boolean;
  set(parked: boolean): void;
  /** Called each time the panel is shown again. Returns the unsubscribe. */
  onUnpark(listener: () => void): () => void;
}

export function createParkGate(): ParkGate {
  let parked = false;
  const listeners = new Set<() => void>();
  return {
    isParked: () => parked,
    set(next) {
      if (next === parked) {
        return;
      }
      parked = next;
      if (!parked) {
        [...listeners].forEach((listener) => listener());
      }
    },
    onUnpark(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/**
 * The same store, but a change notice while the panel is parked is held back: the reader does not
 * redraw. When the panel is shown the reader is told once and reads the current state. A store read
 * (`get`) is never gated, so any other render still shows current data.
 */
export function gateStore<T>(store: ReadonlyStore<T>, gate: ParkGate): ReadonlyStore<T> {
  const subscribeReact = (listener: () => void) => {
    const stop = store.subscribeReact(() => {
      if (!gate.isParked()) {
        listener();
      }
    });
    const stopUnpark = gate.onUnpark(listener);
    return () => {
      stop();
      stopUnpark();
    };
  };
  return {
    get: store.get,
    subscribe: (listener) => ({ terminate: subscribeReact(listener) }),
    subscribeReact,
  };
}
