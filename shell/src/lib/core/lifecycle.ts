export interface Terminable {
  terminate(): void;
}

export type Disposer = Terminable | (() => void);

export const EMPTY_TERMINABLE: Terminable = Object.freeze({
  terminate() {},
});

export function toTerminable(disposer: Disposer): Terminable {
  if (typeof disposer === 'function') {
    let called = false;
    return {
      terminate() {
        if (called) {
          return;
        }
        called = true;
        disposer();
      },
    };
  }
  return disposer;
}

/**
 * Deterministic LIFO disposal bag for listeners, subscriptions, timers, and audio nodes.
 */
export class Terminator implements Terminable {
  private items: Terminable[] = [];
  private terminated = false;

  get isTerminated(): boolean {
    return this.terminated;
  }

  own<T extends Disposer>(disposer: T): T {
    const terminable = toTerminable(disposer);
    if (this.terminated) {
      terminable.terminate();
      return disposer;
    }
    this.items.push(terminable);
    return disposer;
  }

  ownAll(...disposers: Disposer[]): void {
    for (const disposer of disposers) {
      this.own(disposer);
    }
  }

  terminate(): void {
    if (this.terminated) {
      return;
    }
    this.terminated = true;
    const pending = this.items;
    this.items = [];
    for (let index = pending.length - 1; index >= 0; index -= 1) {
      pending[index].terminate();
    }
  }
}

export function listen(
  target: EventTarget,
  type: string,
  listener: EventListenerOrEventListenerObject,
  options?: boolean | AddEventListenerOptions
): Terminable {
  if (options === undefined) {
    target.addEventListener(type, listener);
  } else {
    target.addEventListener(type, listener, options);
  }
  let active = true;
  return {
    terminate() {
      if (!active) {
        return;
      }
      active = false;
      if (options === undefined) {
        target.removeEventListener(type, listener);
      } else {
        target.removeEventListener(type, listener, options);
      }
    },
  };
}
