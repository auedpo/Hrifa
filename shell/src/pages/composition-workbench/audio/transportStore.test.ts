import { describe, expect, it } from 'vitest';
import { memoryStorage } from '../../../lib/core/storage';
import { setReloading } from '../reloading';
import { createSavedTransportPositionStore } from './savedTransportPosition';
import { TransportStore } from './transportStore';

describe('transportStore playback owner (AUDITFIXES-6)', () => {
  it('reports hasOwner only while a toggle is registered', () => {
    const store = new TransportStore();
    expect(store.getCoarseSnapshot().hasOwner).toBe(false);
    expect(store.requestToggle()).toBe(false);

    let toggles = 0;
    const unregister = store.registerToggle(() => {
      toggles += 1;
    });
    expect(store.getCoarseSnapshot().hasOwner).toBe(true);
    expect(store.requestToggle()).toBe(true);
    expect(toggles).toBe(1);

    unregister();
    expect(store.getCoarseSnapshot().hasOwner).toBe(false);
  });

  it('the owner refusal goes away with the owner', () => {
    const store = new TransportStore();
    const owner = store.registerToggle(() => {});
    owner.setRefusal('Add an object with data to hear anything.');
    expect(store.getCoarseSnapshot().refusal).toBe('Add an object with data to hear anything.');
    owner();
    expect(store.getCoarseSnapshot().refusal).toBeNull();
    expect(store.getCoarseSnapshot().hasOwner).toBe(false);
  });

  it('publishes the owner refusal in the coarse snapshot', () => {
    const store = new TransportStore();
    store.setRefusal('Add an object with data to hear anything.');
    expect(store.getCoarseSnapshot().refusal).toBe('Add an object with data to hear anything.');
    store.setRefusal(null);
    expect(store.getCoarseSnapshot().refusal).toBeNull();
  });
});

describe('transportStore play start (fixes-2 M11)', () => {
  /** A controller like the scheduler's: its seek moves only the playhead, its stop ends playback. */
  const withController = () => {
    const store = new TransportStore();
    store.registerController({
      seek: (q) => store.setPlayheadQuarters(q),
      stop: () => store.setPlaying(false),
    });
    return store;
  };
  const playFrom = (store: TransportStore) => {
    store.setPlaying(true);
  };

  it('row 1: stop while playing returns the playhead to the play start', () => {
    const store = withController();
    store.requestSeek(2);
    playFrom(store);
    store.setPlayheadQuartersSilent(4.5);
    store.requestStop();
    expect(store.getSnapshot().playing).toBe(false);
    expect(store.getSnapshot().playheadQuarters).toBe(2);
    expect(store.getSnapshot().playStartQuarters).toBe(2);
  });

  it('row 2: pause stops where it is and moves the play start there', () => {
    const store = withController();
    store.requestSeek(2);
    playFrom(store);
    store.setPlayheadQuartersSilent(4.5);
    store.requestPause();
    expect(store.getSnapshot().playing).toBe(false);
    expect(store.getSnapshot().playheadQuarters).toBe(4.5);
    expect(store.getSnapshot().playStartQuarters).toBe(4.5);
    playFrom(store);
    store.setPlayheadQuartersSilent(6);
    store.requestStop();
    expect(store.getSnapshot().playheadQuarters).toBe(4.5);
  });

  it('row 3: a plain stop while stopped moves nothing (Export, a cancelled start); bar 1 is the Stop button', () => {
    const store = withController();
    store.requestSeek(3);
    store.requestStop();
    expect(store.getSnapshot().playheadQuarters).toBe(3);
    expect(store.getSnapshot().playStartQuarters).toBe(3);
  });

  it('row 4: a user seek moves both, while playing too', () => {
    const store = withController();
    store.requestSeek(2);
    playFrom(store);
    store.requestSeek(5);
    expect(store.getSnapshot().playStartQuarters).toBe(5);
    expect(store.getSnapshot().playheadQuarters).toBe(5);
    store.requestStop();
    expect(store.getSnapshot().playheadQuarters).toBe(5);
  });

  it('row 5: the scheduler own seek or loop wrap never moves the play start', () => {
    const store = withController();
    store.requestSeek(2);
    playFrom(store);
    store.setPlayheadQuarters(3);
    store.setPlayheadQuartersSilent(2.5);
    expect(store.getSnapshot().playStartQuarters).toBe(2);
    store.requestStop();
    expect(store.getSnapshot().playheadQuarters).toBe(2);
  });

  it('notifies the playhead listeners when the play start moves', () => {
    const store = new TransportStore();
    let calls = 0;
    store.subscribePlayhead(() => {
      calls += 1;
    });
    store.setPlayStartQuarters(4);
    expect(calls).toBe(1);
  });
});

describe('transportStore remembers the loop and playhead (fixes-2 M9)', () => {
  const makePair = (storage = memoryStorage()) => {
    const writes: string[] = [];
    const counting = {
      getItem: (key: string) => storage.getItem(key),
      setItem: (key: string, value: string) => {
        writes.push(value);
        storage.setItem(key, value);
      },
      removeItem: (key: string) => storage.removeItem(key),
    };
    return { storage: counting, writes };
  };

  it('a new store hydrated from the same storage gets the loop and playhead back', () => {
    const { storage } = makePair();
    const first = new TransportStore(createSavedTransportPositionStore(storage));
    first.toggleLoop();
    first.setLoop({ startQuarters: 2, endQuarters: 6 });
    first.requestSeek(3.5);
    first.saveNow();

    const second = new TransportStore(createSavedTransportPositionStore(storage));
    expect(second.getSnapshot().loop.enabled).toBe(false);
    second.hydrateSaved();
    expect(second.getSnapshot().playheadQuarters).toBe(3.5);
    expect(second.getSnapshot().loop).toEqual({ enabled: true, startQuarters: 2, endQuarters: 6 });
    expect(second.getCoarseSnapshot().loop.enabled).toBe(true);
  });

  it('a project without the key hydrates to the defaults', () => {
    const second = new TransportStore(createSavedTransportPositionStore(memoryStorage()));
    second.hydrateSaved();
    expect(second.getSnapshot().loop).toEqual({ enabled: false, startQuarters: 0, endQuarters: 4 });
    expect(second.getSnapshot().playheadQuarters).toBe(0);
  });

  it('the per-frame playhead and loop edits write nothing; stop writes once', () => {
    const { storage, writes } = makePair();
    const store = new TransportStore(createSavedTransportPositionStore(storage));
    store.requestSeek(2);
    expect(writes).toHaveLength(1);
    store.setPlaying(true);
    for (let i = 1; i <= 100; i += 1) {
      store.setPlayheadQuartersSilent(i / 10);
    }
    for (let i = 1; i <= 5; i += 1) {
      store.setLoop({ endQuarters: 4 + i });
    }
    expect(writes).toHaveLength(1);
    // The stop ends with the play start saved (2), not the stop point (10): nothing new to write.
    store.requestStop();
    expect(writes).toHaveLength(2);
    expect(JSON.parse(writes[1] ?? '{}')).toMatchObject({ playheadQuarters: 2 });
  });

  it('M11 row 6: a pause saves the place it stopped at, a Space-stop the play start', () => {
    const { storage, writes } = makePair();
    const store = new TransportStore(createSavedTransportPositionStore(storage));
    store.requestSeek(2);
    store.setPlaying(true);
    store.setPlayheadQuartersSilent(4.5);
    store.requestStop();
    expect(JSON.parse(writes[writes.length - 1] ?? '{}')).toMatchObject({ playheadQuarters: 2 });
    store.setPlaying(true);
    store.setPlayheadQuartersSilent(4.5);
    store.requestPause();
    expect(JSON.parse(writes[writes.length - 1] ?? '{}')).toMatchObject({ playheadQuarters: 4.5 });
  });

  it('writes nothing while a project open reloads the page (M9 review)', () => {
    const { storage, writes } = makePair();
    const store = new TransportStore(createSavedTransportPositionStore(storage));
    store.setPlaying(true);
    store.setPlayheadQuartersSilent(7);
    setReloading(true);
    try {
      store.setPlaying(false);
      store.setPlayheadQuarters(2);
      store.toggleLoop();
      expect(writes).toHaveLength(0);
    } finally {
      setReloading(false);
    }
  });

  it('a seek and the Loop toggle each write once; reset and a store without storage never touch it', () => {
    const { storage, writes } = makePair();
    const store = new TransportStore(createSavedTransportPositionStore(storage));
    store.requestSeek(2);
    expect(writes).toHaveLength(1);
    store.toggleLoop();
    expect(writes).toHaveLength(2);
    store.reset();
    expect(writes).toHaveLength(2);
    expect(store.getSnapshot().loop.enabled).toBe(false);
    expect(store.getSnapshot().playheadQuarters).toBe(0);

    const plain = new TransportStore();
    plain.toggleLoop();
    plain.setPlayheadQuarters(1);
    plain.setPlaying(false);
    expect(writes).toHaveLength(2);
  });
});
