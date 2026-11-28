import { describe, expect, it, vi } from 'vitest';
import { memoryStorage, type StorageLike } from './storage';
import { createPersistedStore, createStore } from './store';

describe('createStore', () => {
  it('holds state, skips identical updates, and resets', () => {
    const store = createStore(() => ({ count: 0 }));
    const listener = vi.fn();
    const sub = store.subscribe(listener);

    expect(store.get()).toEqual({ count: 0 });
    const sameRef = store.get();
    store.set(sameRef);
    expect(listener).not.toHaveBeenCalled();

    store.set((prev) => ({ count: prev.count + 1 }));
    expect(store.get()).toEqual({ count: 1 });
    expect(listener).toHaveBeenCalledTimes(1);

    store.reset();
    expect(store.get()).toEqual({ count: 0 });
    expect(listener).toHaveBeenCalledTimes(2);

    sub.terminate();
    store.set({ count: 5 });
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('does not skip subsequent listeners when a listener unsubscribes during notify', () => {
    const store = createStore(0);
    const second = vi.fn();
    const sub1 = store.subscribe(() => {
      sub1.terminate();
    });
    store.subscribe(second);

    store.set(1);
    expect(second).toHaveBeenCalledTimes(1);
  });
});

describe('createPersistedStore', () => {
  const parseCount = (raw: unknown): number =>
    typeof raw === 'number' && Number.isFinite(raw) ? raw : 42;

  it('loads valid stored state and persists updates', () => {
    const storage = memoryStorage({ 'hrifa.test.v1': '10' });
    const store = createPersistedStore({
      key: 'hrifa.test.v1',
      defaultValue: 42,
      parse: parseCount,
      storage,
    });

    expect(store.get()).toBe(10);
    store.set(25);
    expect(storage.getItem('hrifa.test.v1')).toBe('25');

    storage.setItem('hrifa.test.v1', '99');
    expect(store.reload()).toBe(99);
    expect(store.get()).toBe(99);

    store.clear();
    expect(storage.getItem('hrifa.test.v1')).toBeNull();
    expect(store.get()).toBe(42);
  });

  it('falls back to defaultValue on corrupt JSON or parser error', () => {
    const storage = memoryStorage({ 'hrifa.bad.v1': '{not-json' });
    const store = createPersistedStore({
      key: 'hrifa.bad.v1',
      defaultValue: 7,
      parse: (raw) => {
        if (typeof raw !== 'number') {
          throw new Error('invalid');
        }
        return raw;
      },
      storage,
    });

    expect(store.get()).toBe(7);

    storage.setItem('hrifa.bad.v1', '"wrong-type"');
    expect(store.reload()).toBe(7);
  });

  it('reports write errors via onPersistError without throwing', () => {
    const quotaError = new Error('QuotaExceededError');
    const brokenStorage: StorageLike = {
      getItem: () => null,
      setItem: () => {
        throw quotaError;
      },
      removeItem: () => {
        throw quotaError;
      },
    };
    const onPersistError = vi.fn();
    const store = createPersistedStore({
      key: 'hrifa.err.v1',
      defaultValue: 0,
      parse: parseCount,
      storage: brokenStorage,
      onPersistError,
    });

    store.set(5);
    expect(store.get()).toBe(5);
    expect(onPersistError).toHaveBeenCalledWith(quotaError);
  });

  it('syncs external storage mutations on get() while keeping reference stability', () => {
    const storage = memoryStorage();
    const store = createPersistedStore({
      key: 'hrifa.ext.v1',
      defaultValue: () => ({ count: 1 }),
      parse: (raw) => {
        if (typeof raw === 'object' && raw !== null && 'count' in raw) {
          const count = (raw as { count: unknown }).count;
          if (typeof count === 'number') {
            return { count };
          }
        }
        return { count: 1 };
      },
      storage,
    });

    const first = store.get();
    expect(first).toEqual({ count: 1 });
    expect(Object.is(store.get(), first)).toBe(true);

    storage.setItem('hrifa.ext.v1', JSON.stringify({ count: 9 }));
    const updated = store.get();
    expect(updated).toEqual({ count: 9 });
    expect(Object.is(store.get(), updated)).toBe(true);

    storage.removeItem('hrifa.ext.v1');
    expect(store.get()).toEqual({ count: 1 });
  });
});
