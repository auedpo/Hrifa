import { describe, expect, it } from 'vitest';
import { INSERT_FX_REGISTRY, INSERT_FX_TYPES } from '../insertFxRegistry';
import { getWorkletFxSpec, WORKLET_FX_TYPE_IDS } from '../workletFxCatalog';

describe('worklet catalog parity', () => {
  it('catalog keys equal the registry worklet ids', () => {
    const registryWorkletIds = INSERT_FX_TYPES.filter(
      (id) => INSERT_FX_REGISTRY[id].backend === 'worklet'
    );
    expect([...WORKLET_FX_TYPE_IDS].sort()).toEqual([...registryWorkletIds].sort());
  });

  it('has a spec exactly for the registry worklet ids', () => {
    for (const id of INSERT_FX_TYPES) {
      const isWorklet = INSERT_FX_REGISTRY[id].backend === 'worklet';
      const hasSpec = getWorkletFxSpec(id) !== undefined;
      expect({ id, hasSpec }).toEqual({ id, hasSpec: isWorklet });
    }
  });

  it('has unique moduleKey and processorName values', () => {
    const specs = INSERT_FX_TYPES.map((id) => getWorkletFxSpec(id)).filter((s) => s !== undefined);
    expect(specs.length).toBeGreaterThan(0);
    expect(new Set(specs.map((s) => s.moduleKey)).size).toBe(specs.length);
    expect(new Set(specs.map((s) => s.processorName)).size).toBe(specs.length);
  });
});
