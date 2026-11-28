export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function browserStorage(): StorageLike | undefined {
  try {
    if (typeof globalThis.localStorage === 'undefined') {
      return undefined;
    }
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

export function memoryStorage(initial?: Record<string, string>): StorageLike {
  const entries = new Map<string, string>(initial ? Object.entries(initial) : []);
  return {
    getItem(key: string): string | null {
      return entries.get(key) ?? null;
    },
    setItem(key: string, value: string): void {
      entries.set(key, value);
    },
    removeItem(key: string): void {
      entries.delete(key);
    },
  };
}

export function readStorageItem(storage: StorageLike | undefined, key: string): string | null {
  if (!storage) {
    return null;
  }
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

export function writeStorageItem(
  storage: StorageLike | undefined,
  key: string,
  value: string
): { ok: true } | { ok: false; error: unknown } {
  if (!storage) {
    return { ok: false, error: new Error('Storage unavailable') };
  }
  try {
    storage.setItem(key, value);
    return { ok: true };
  } catch (error) {
    return { ok: false, error };
  }
}

export function removeStorageItem(storage: StorageLike | undefined, key: string): boolean {
  if (!storage) {
    return false;
  }
  try {
    storage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}
