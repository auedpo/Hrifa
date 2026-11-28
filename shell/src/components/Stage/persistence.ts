/**
 * Layout storage helper for the Stage. Delegates browser localStorage access to `src/lib/core`.
 */
import { browserStorage as coreBrowserStorage, type StorageLike } from '../../lib/core';

export type StageStorage = Pick<StorageLike, 'getItem' | 'setItem'>;

/** The browser's localStorage, or undefined when it cannot be reached. */
export function browserStorage(): StageStorage | undefined {
  return coreBrowserStorage();
}
