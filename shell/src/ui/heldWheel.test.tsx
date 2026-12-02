import { describe, expect, it, vi } from 'vitest';
import { listenHeldWheel } from './heldWheel';

const wheel = (deltaY: number, init: WheelEventInit = {}) => {
  const event = new WheelEvent('wheel', { deltaY, deltaMode: 0, cancelable: true, ...init });
  window.dispatchEvent(event);
  return event;
};

describe('listenHeldWheel', () => {
  it('one mouse notch up is +1, down is -1, and the event is prevented', () => {
    const onNotches = vi.fn();
    const stop = listenHeldWheel(onNotches);
    expect(wheel(-100).defaultPrevented).toBe(true);
    expect(onNotches).toHaveBeenLastCalledWith(1, false);
    wheel(100);
    expect(onNotches).toHaveBeenLastCalledWith(-1, false);
    stop();
  });

  it('small trackpad deltas add up to one notch per 32 px', () => {
    const onNotches = vi.fn();
    const stop = listenHeldWheel(onNotches);
    wheel(-10);
    wheel(-10);
    expect(onNotches).not.toHaveBeenCalled();
    wheel(-14);
    expect(onNotches).toHaveBeenCalledTimes(1);
    expect(onNotches).toHaveBeenCalledWith(1, false);
    stop();
  });

  it('reports Shift as fine', () => {
    const onNotches = vi.fn();
    const stop = listenHeldWheel(onNotches);
    wheel(-100, { shiftKey: true });
    expect(onNotches).toHaveBeenCalledWith(1, true);
    stop();
  });

  it('stop removes the listener', () => {
    const onNotches = vi.fn();
    const stop = listenHeldWheel(onNotches);
    stop();
    expect(wheel(-100).defaultPrevented).toBe(false);
    expect(onNotches).not.toHaveBeenCalled();
  });
});
