import type { PointerEvent as ReactPointerEvent } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GAIN_DB_MIN } from '../audio/audioSchema';
import { startMixerGainDrag, startMixerPanDrag, startMixerSendDrag, stepGainDb } from './mixerDrag';

const down = (el: HTMLElement) =>
  ({
    button: 0,
    pointerId: 1,
    clientX: 100,
    clientY: 100,
    currentTarget: el,
    preventDefault: vi.fn(),
    stopPropagation: vi.fn(),
  }) as unknown as ReactPointerEvent<HTMLElement>;

const wheel = (deltaY: number, init: WheelEventInit = {}) => {
  const event = new WheelEvent('wheel', { deltaY, deltaMode: 0, cancelable: true, ...init });
  window.dispatchEvent(event);
  return event;
};
const up = (el: HTMLElement) => el.dispatchEvent(new Event('pointerup'));
const move = (el: HTMLElement, clientX: number, clientY: number) =>
  el.dispatchEvent(new MouseEvent('pointermove', { clientX, clientY }));
const escape = () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

afterEach(() => {
  document.body.innerHTML = '';
});

function strip() {
  const host = document.createElement('div');
  host.dataset.kind = 'track';
  const target = document.createElement('div');
  host.append(target);
  document.body.append(host);
  return target;
}

describe('stepGainDb', () => {
  it('steps 1 dB, 0.1 dB fine, to -inf below the minimum, and up from -inf to the minimum', () => {
    expect(stepGainDb(0, 1, false)).toBe(1);
    expect(stepGainDb(0, -1, true)).toBe(-0.1);
    expect(stepGainDb(GAIN_DB_MIN, -1, false)).toBeNull();
    expect(stepGainDb(null, 1, false)).toBe(GAIN_DB_MIN);
    expect(stepGainDb(null, -1, false)).toBeNull();
    expect(stepGainDb(6, 1, false)).toBe(6);
  });
});

describe('mixer gain drag, held wheel', () => {
  it('previews each notch, commits once on release, and prevents scrolling', () => {
    const target = strip();
    const onPreview = vi.fn();
    const onCommit = vi.fn();
    startMixerGainDrag(down(target), { writable: true, startGainDb: 0, onPreview, onCommit });
    expect(wheel(-100).defaultPrevented).toBe(true);
    expect(onPreview).toHaveBeenLastCalledWith(1);
    wheel(-100, { shiftKey: true });
    expect(onPreview).toHaveBeenLastCalledWith(1.1);
    expect(onCommit).not.toHaveBeenCalled();
    up(target);
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith(1.1);
    expect(wheel(-100).defaultPrevented).toBe(false);
  });

  it('does nothing without a press and never locks the pointer', () => {
    const lock = vi.fn();
    Element.prototype.requestPointerLock = lock;
    const onPreview = vi.fn();
    expect(wheel(-100).defaultPrevented).toBe(false);
    const target = strip();
    startMixerGainDrag(down(target), {
      writable: true,
      startGainDb: 0,
      onPreview,
      onCommit: vi.fn(),
    });
    up(target);
    expect(lock).not.toHaveBeenCalled();
    expect(onPreview).not.toHaveBeenCalled();
  });

  it('Escape reverts, and wheel then drag both count', () => {
    const target = strip();
    const onPreview = vi.fn();
    const onCommit = vi.fn();
    startMixerGainDrag(down(target), { writable: true, startGainDb: -10, onPreview, onCommit });
    wheel(-100);
    move(target, 100, 90); // 10 px up at 0.3 dB per px: 3 dB more
    expect(onPreview).toHaveBeenLastCalledWith(-6);
    escape();
    expect(onPreview).toHaveBeenLastCalledWith(-10);
    up(target);
    expect(onCommit).not.toHaveBeenCalled();
    expect(wheel(-100).defaultPrevented).toBe(false);
  });

  it('steps down from the minimum to -inf', () => {
    const target = strip();
    const onCommit = vi.fn();
    startMixerGainDrag(down(target), {
      writable: true,
      startGainDb: GAIN_DB_MIN,
      onPreview: vi.fn(),
      onCommit,
    });
    wheel(100);
    up(target);
    expect(onCommit).toHaveBeenCalledWith(null);
  });
});

describe('mixer pan drag, held wheel', () => {
  it('steps 1% per notch (0.1% fine), commits once, drag adds, Escape reverts', () => {
    const target = strip();
    const onPreview = vi.fn();
    const onCommit = vi.fn();
    startMixerPanDrag(down(target), { writable: true, initialPan: 0, onPreview, onCommit });
    expect(wheel(-100).defaultPrevented).toBe(true);
    expect(onPreview).toHaveBeenLastCalledWith(0.01);
    wheel(-100, { shiftKey: true });
    expect(onPreview).toHaveBeenLastCalledWith(0.011);
    up(target);
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith(0.011);

    const second = strip();
    const preview2 = vi.fn();
    startMixerPanDrag(down(second), {
      writable: true,
      initialPan: 0.5,
      onPreview: preview2,
      onCommit,
    });
    wheel(-100);
    move(second, 107, 100); // 7 px of 70, times 2: +0.2
    expect(preview2).toHaveBeenLastCalledWith(0.71);
    escape();
    expect(preview2).toHaveBeenLastCalledWith(0.5);
    expect(wheel(-100).defaultPrevented).toBe(false);
  });
});

describe('mixer send drag, held wheel', () => {
  it('steps 1% per notch, commits once, drag adds, Escape reverts', () => {
    const target = strip();
    const onPreview = vi.fn();
    const onCommit = vi.fn();
    startMixerSendDrag(down(target), { writable: true, initialPct: 20, onPreview, onCommit });
    expect(wheel(-100).defaultPrevented).toBe(true);
    expect(onPreview).toHaveBeenLastCalledWith(21);
    wheel(-100, { shiftKey: true });
    expect(onPreview).toHaveBeenLastCalledWith(21.1);
    up(target);
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith(21.1);

    const second = strip();
    const preview2 = vi.fn();
    startMixerSendDrag(down(second), {
      writable: true,
      initialPct: 20,
      onPreview: preview2,
      onCommit,
    });
    wheel(-100);
    move(second, 107, 100); // 7 px of 70: +10%
    expect(preview2).toHaveBeenLastCalledWith(31);
    escape();
    expect(preview2).toHaveBeenLastCalledWith(20);
    expect(wheel(-100).defaultPrevented).toBe(false);
  });
});

describe('mixer held wheel ends with every kind of press end (M10)', () => {
  const gainOpts = () => ({
    writable: true,
    startGainDb: 0,
    onPreview: vi.fn(),
    onCommit: vi.fn(),
  });
  const free = () => {
    const event = new WheelEvent('wheel', { deltaY: -100, deltaMode: 0, cancelable: true });
    window.dispatchEvent(event);
    return !event.defaultPrevented;
  };

  it('pointercancel removes the wheel listener', () => {
    const target = strip();
    const opts = gainOpts();
    startMixerGainDrag(down(target), opts);
    expect(free()).toBe(false);
    target.dispatchEvent(new Event('pointercancel'));
    expect(free()).toBe(true);
    expect(opts.onCommit).not.toHaveBeenCalled();
  });

  it('lostpointercapture removes the wheel listener', () => {
    const target = strip();
    const opts = gainOpts();
    startMixerGainDrag(down(target), opts);
    target.dispatchEvent(new Event('lostpointercapture'));
    expect(free()).toBe(true);
  });

  it('a strip removed mid-press still ends on a release anywhere', () => {
    const target = strip();
    const opts = gainOpts();
    startMixerGainDrag(down(target), opts);
    target.parentElement?.remove();
    expect(free()).toBe(false);
    const release = new Event('pointerup', { bubbles: true });
    Object.defineProperty(release, 'pointerId', { value: 1 });
    document.body.dispatchEvent(release);
    expect(free()).toBe(true);
    expect(opts.onCommit).not.toHaveBeenCalled();
  });

  it('a wheel with no press is not prevented for pan and send', () => {
    expect(free()).toBe(true);
    const target = strip();
    const pan = vi.fn();
    const send = vi.fn();
    startMixerPanDrag(down(target), {
      writable: false,
      initialPan: 0,
      onPreview: pan,
      onCommit: pan,
    });
    startMixerSendDrag(down(target), {
      writable: false,
      initialPct: 0,
      onPreview: send,
      onCommit: send,
    });
    expect(free()).toBe(true);
    expect(pan).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });
});
