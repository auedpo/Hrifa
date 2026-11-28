import type { Terminable } from './lifecycle';
import {
  browserStorage,
  readStorageItem,
  removeStorageItem,
  writeStorageItem,
  type StorageLike,
} from './storage';

export type StoreListener = () => void;

export interface ReadonlyStore<T> {
  get(): T;
  subscribe(listener: StoreListener): Terminable;
  subscribeReact(listener: StoreListener): () => void;
}

export interface Store<T> extends ReadonlyStore<T> {
  set(next: T | ((prev: T) => T)): void;
  reset(): void;
}

function resolveInitial<T>(initial: T | (() => T)): T {
  return typeof initial === 'function' ? (initial as () => T)() : initial;
}

function resolveNext<T>(prev: T, next: T | ((prev: T) => T)): T {
  return typeof next === 'function' ? (next as (current: T) => T)(prev) : next;
}

export function createStore<T>(initial: T | (() => T)): Store<T> {
  let state = resolveInitial(initial);
  const listeners = new Set<StoreListener>();

  const notify = (): void => {
    for (const listener of [...listeners]) {
      if (listeners.has(listener)) {
        listener();
      }
    }
  };

  const subscribeReact = (listener: StoreListener): (() => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };

  return {
    get(): T {
      return state;
    },
    set(next: T | ((prev: T) => T)): void {
      const updated = resolveNext(state, next);
      if (Object.is(state, updated)) {
        return;
      }
      state = updated;
      notify();
    },
    reset(): void {
      const updated = resolveInitial(initial);
      if (Object.is(state, updated)) {
        return;
      }
      state = updated;
      notify();
    },
    subscribe(listener: StoreListener): Terminable {
      const unsubscribe = subscribeReact(listener);
      return { terminate: unsubscribe };
    },
    subscribeReact,
  };
}

export interface PersistedStoreOptions<T> {
  key: string;
  defaultValue: T | (() => T);
  parse: (raw: unknown) => T;
  serialize?: (value: T) => string;
  storage?: StorageLike | (() => StorageLike | undefined);
  onPersistError?: (error: unknown) => void;
}

export interface PersistedStore<T> extends Store<T> {
  readonly key: string;
  reload(): T;
  clear(): void;
}

function resolveStorage(
  storage: StorageLike | (() => StorageLike | undefined) | undefined
): StorageLike | undefined {
  if (typeof storage === 'function') {
    return storage();
  }
  return storage ?? browserStorage();
}

export function createPersistedStore<T>(options: PersistedStoreOptions<T>): PersistedStore<T> {
  const { key, defaultValue, parse, serialize, storage, onPersistError } = options;
  const listeners = new Set<StoreListener>();

  const parseRaw = (raw: string | null): T => {
    if (raw === null) {
      return resolveInitial(defaultValue);
    }
    try {
      const decoded: unknown = JSON.parse(raw);
      return parse(decoded);
    } catch {
      return resolveInitial(defaultValue);
    }
  };

  let lastRaw = readStorageItem(resolveStorage(storage), key);
  let current = parseRaw(lastRaw);

  const notify = (): void => {
    for (const listener of [...listeners]) {
      if (listeners.has(listener)) {
        listener();
      }
    }
  };

  const persist = (value: T): void => {
    const target = resolveStorage(storage);
    let encoded: string;
    try {
      encoded = serialize ? serialize(value) : JSON.stringify(value);
    } catch (error) {
      onPersistError?.(error);
      return;
    }
    const result = writeStorageItem(target, key, encoded);
    if (!result.ok) {
      onPersistError?.(result.error);
    }
  };

  const subscribeReact = (listener: StoreListener): (() => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };

  const get = (): T => {
    const raw = readStorageItem(resolveStorage(storage), key);
    if (raw !== lastRaw) {
      lastRaw = raw;
      current = parseRaw(raw);
    }
    return current;
  };

  return {
    key,
    get,
    set(next: T | ((prev: T) => T)): void {
      const prev = get();
      const updated = resolveNext(prev, next);
      if (Object.is(prev, updated)) {
        return;
      }
      persist(updated);
      current = updated;
      lastRaw = readStorageItem(resolveStorage(storage), key);
      notify();
    },
    reset(): void {
      const updated = resolveInitial(defaultValue);
      persist(updated);
      const changed = !Object.is(current, updated);
      current = updated;
      lastRaw = readStorageItem(resolveStorage(storage), key);
      if (changed) {
        notify();
      }
    },
    reload(): T {
      const prev = current;
      lastRaw = readStorageItem(resolveStorage(storage), key);
      current = parseRaw(lastRaw);
      if (!Object.is(prev, current)) {
        notify();
      }
      return current;
    },
    clear(): void {
      removeStorageItem(resolveStorage(storage), key);
      lastRaw = readStorageItem(resolveStorage(storage), key);
      const updated = resolveInitial(defaultValue);
      const changed = !Object.is(current, updated);
      current = updated;
      if (changed) {
        notify();
      }
    },
    subscribe(listener: StoreListener): Terminable {
      const unsubscribe = subscribeReact(listener);
      return { terminate: unsubscribe };
    },
    subscribeReact,
  };
}
