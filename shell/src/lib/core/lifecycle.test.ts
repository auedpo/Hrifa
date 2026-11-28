import { describe, expect, it, vi } from 'vitest';
import { EMPTY_TERMINABLE, Terminator, listen, toTerminable } from './lifecycle';

describe('lifecycle', () => {
  it('EMPTY_TERMINABLE is a safe no-op', () => {
    expect(() => EMPTY_TERMINABLE.terminate()).not.toThrow();
  });

  it('toTerminable wraps a function and invokes it at most once', () => {
    const fn = vi.fn();
    const term = toTerminable(fn);
    term.terminate();
    term.terminate();
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('Terminator disposes owned items in LIFO order and is idempotent', () => {
    const order: string[] = [];
    const bag = new Terminator();
    bag.own(() => order.push('first'));
    bag.own({ terminate: () => order.push('second') });
    bag.ownAll(
      () => order.push('third'),
      () => order.push('fourth')
    );

    expect(bag.isTerminated).toBe(false);
    bag.terminate();
    expect(bag.isTerminated).toBe(true);
    expect(order).toEqual(['fourth', 'third', 'second', 'first']);

    bag.terminate();
    expect(order).toEqual(['fourth', 'third', 'second', 'first']);
  });

  it('Terminator immediately disposes items owned after termination', () => {
    const bag = new Terminator();
    bag.terminate();
    const late = vi.fn();
    bag.own(late);
    expect(late).toHaveBeenCalledTimes(1);
  });

  it('listen attaches and detaches once on terminate', () => {
    const target = new EventTarget();
    const handler = vi.fn();
    const sub = listen(target, 'ping', handler);

    target.dispatchEvent(new Event('ping'));
    expect(handler).toHaveBeenCalledTimes(1);

    sub.terminate();
    sub.terminate();
    target.dispatchEvent(new Event('ping'));
    expect(handler).toHaveBeenCalledTimes(1);
  });
});
