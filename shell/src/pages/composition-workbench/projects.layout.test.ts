import { describe, expect, it } from 'vitest';
import { restoreWorkbenchState, WORKBENCH_LAYOUT_KEYS } from './projects';
import { compositionStateKeys } from './stateKeys';

function makeMemoryStorage(initial: Record<string, string> = {}) {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    get length() {
      return map.size;
    },
    key(index: number) {
      return [...map.keys()][index] ?? null;
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
    removeItem(key: string) {
      map.delete(key);
    },
  };
}

describe('project layout preservation', () => {
  it('preserves screen layout keys by default when restoring a project', () => {
    const storage = makeMemoryStorage({
      [compositionStateKeys.workspaces]: '{"active":"custom"}',
      [compositionStateKeys.inspectorOpen]: 'true',
      [compositionStateKeys.settingsOpen]: 'false',
      [compositionStateKeys.activeView]: 'desk',
      'hrifa.composition-workbench.settings.v1': '{"edo":12}',
    });

    restoreWorkbenchState(
      {
        [compositionStateKeys.workspaces]: '{"active":"saved"}',
        [compositionStateKeys.inspectorOpen]: 'false',
        'hrifa.composition-workbench.settings.v1': '{"edo":31}',
      },
      { includeSettings: true },
      storage
    );

    expect(storage.getItem(compositionStateKeys.workspaces)).toBe('{"active":"custom"}');
    expect(storage.getItem(compositionStateKeys.inspectorOpen)).toBe('true');
    expect(storage.getItem(compositionStateKeys.settingsOpen)).toBe('false');
    expect(storage.getItem(compositionStateKeys.activeView)).toBe('desk');
    expect(storage.getItem('hrifa.composition-workbench.settings.v1')).toBe('{"edo":31}');
  });

  it('replaces screen layout keys when includeLayout is true', () => {
    const storage = makeMemoryStorage({
      [compositionStateKeys.workspaces]: '{"active":"custom"}',
      [compositionStateKeys.inspectorOpen]: 'true',
    });

    restoreWorkbenchState(
      {
        [compositionStateKeys.workspaces]: '{"active":"saved"}',
      },
      { includeSettings: true, includeLayout: true },
      storage
    );

    expect(storage.getItem(compositionStateKeys.workspaces)).toBe('{"active":"saved"}');
    expect(storage.getItem(compositionStateKeys.inspectorOpen)).toBeNull();
    expect(WORKBENCH_LAYOUT_KEYS.has(compositionStateKeys.workspaces)).toBe(true);
  });
});
