import type { InsertFxSlot } from './audioSchema';
import type { InsertFxInstance } from './insertFxFactory';

/** True when both chains hold the same slots (id and type) in the same order. */
export function sameInsertStructure(
  prev: readonly InsertFxSlot[],
  next: readonly InsertFxSlot[]
): boolean {
  if (prev.length !== next.length) {
    return false;
  }
  return prev.every((slot, i) => slot.id === next[i].id && slot.type === next[i].type);
}

/** Pushes changed bypass, mix and params of a same-structure chain onto its live instances. */
export function applyInsertDiffs(
  nodes: { insertInstances: readonly InsertFxInstance[] },
  prev: readonly InsertFxSlot[],
  next: readonly InsertFxSlot[],
  rampSeconds: number
): void {
  for (let i = 0; i < next.length; i += 1) {
    const prevSlot = prev[i];
    const nextSlot = next[i];
    const instance = nodes.insertInstances[i];
    if (!instance) {
      continue;
    }
    if (nextSlot.enabled !== prevSlot.enabled) {
      instance.setEnabled(nextSlot.enabled, rampSeconds);
    }
    if (nextSlot.mix !== prevSlot.mix && nextSlot.mix !== undefined) {
      instance.setParam('mix', nextSlot.mix, rampSeconds);
    }
    for (const [key, value] of Object.entries(nextSlot.params)) {
      if (prevSlot.params[key] !== value) {
        instance.setParam(key, value, rampSeconds);
      }
    }
  }
}

/** Routes an `insert:<slotId>:<param>` path to a stored slot and its live instance. */
export function routeInsertSlotParam(
  slots: InsertFxSlot[],
  instances: readonly InsertFxInstance[],
  paramPath: string,
  value: number | boolean,
  rampSeconds: number,
  atAudioTime?: number
): void {
  const rest = paramPath.slice(7);
  const sep = rest.indexOf(':');
  if (sep <= 0) {
    return;
  }
  const slotId = rest.slice(0, sep);
  const paramKey = rest.slice(sep + 1);
  const slot = slots.find((s) => s.id === slotId);
  if (slot) {
    if (paramKey === 'enabled' && typeof value === 'boolean') {
      slot.enabled = value;
    } else if (typeof value === 'number') {
      slot.params[paramKey] = value;
    }
  }
  const instance = instances.find((ins) => ins.id === slotId);
  if (!instance) {
    return;
  }
  if (paramKey === 'enabled' && typeof value === 'boolean') {
    instance.setEnabled(value, rampSeconds);
  } else if (typeof value === 'number') {
    instance.setParam(paramKey, value, rampSeconds, atAudioTime);
  }
}
