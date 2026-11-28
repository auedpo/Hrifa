import { useRef, useSyncExternalStore } from 'react';
import type { ReadonlyStore } from './store';

export function useStore<T>(store: ReadonlyStore<T>): T {
  return useSyncExternalStore(store.subscribeReact, store.get);
}

export function useStoreSelector<T, S>(
  store: ReadonlyStore<T>,
  selector: (state: T) => S,
  isEqual: (prev: S, next: S) => boolean = Object.is
): S {
  const cacheRef = useRef<{ hasValue: boolean; state: T; slice: S } | null>(null);

  return useSyncExternalStore(store.subscribeReact, () => {
    const state = store.get();
    const cached = cacheRef.current;
    if (cached && cached.hasValue && Object.is(cached.state, state)) {
      return cached.slice;
    }
    const nextSlice = selector(state);
    if (cached && cached.hasValue && isEqual(cached.slice, nextSlice)) {
      cached.state = state;
      return cached.slice;
    }
    cacheRef.current = { hasValue: true, state, slice: nextSlice };
    return nextSlice;
  });
}
