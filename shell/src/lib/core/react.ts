import { useRef, useSyncExternalStore } from 'react';
import type { ReadonlyStore } from './store';

export function useStore<T>(store: ReadonlyStore<T>): T {
  return useSyncExternalStore(store.subscribeReact, store.get);
}

/**
 * A slice of the store. The cache is keyed on the store state AND the selector, so a selector that
 * reads a prop (an id that changes) never keeps returning the old slice. An inline arrow is a new
 * selector every render: it is re-run once per render, and `isEqual` keeps the previous slice
 * identity while the result is equal, so no extra re-render follows. Store notices still call the
 * last rendered selector, which is cached per state.
 */
export function useStoreSelector<T, S>(
  store: ReadonlyStore<T>,
  selector: (state: T) => S,
  isEqual: (prev: S, next: S) => boolean = Object.is
): S {
  const cacheRef = useRef<{
    state: T;
    selector: (state: T) => S;
    slice: S;
  } | null>(null);

  return useSyncExternalStore(store.subscribeReact, () => {
    const state = store.get();
    const cached = cacheRef.current;
    if (cached && Object.is(cached.state, state) && cached.selector === selector) {
      return cached.slice;
    }
    const next = selector(state);
    const slice = cached && isEqual(cached.slice, next) ? cached.slice : next;
    cacheRef.current = { state, selector, slice };
    return slice;
  });
}
