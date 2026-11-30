import { describe, expect, it } from 'vitest';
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
