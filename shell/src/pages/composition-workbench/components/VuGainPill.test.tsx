import { fireEvent, render, screen } from '@test-utils';
import { describe, expect, it, vi } from 'vitest';
import { GAIN_DB_MIN } from '../audio/audioSchema';
import { VuGainPill } from './VuGainPill';

vi.mock('../audio/AudioEngineProvider', () => ({ useAudioEngine: () => ({}) }));

const pill = () => screen.getByRole('slider', { name: 'Gain Lead' });
const wheel = (deltaY: number, init: WheelEventInit = {}) => {
  const event = new WheelEvent('wheel', { deltaY, deltaMode: 0, cancelable: true, ...init });
  fireEvent(window, event);
  return event;
};
const press = () => fireEvent.pointerDown(pill(), { button: 0, clientX: 10, clientY: 100 });

describe('VuGainPill held wheel (M10)', () => {
  it('previews each notch, commits once on release, and prevents scrolling', () => {
    const onPreview = vi.fn();
    const onChange = vi.fn();
    render(
      <VuGainPill busId="t" label="Lead" gainDb={0} onPreview={onPreview} onChange={onChange} />
    );
    press();
    expect(wheel(-100).defaultPrevented).toBe(true);
    expect(onPreview).toHaveBeenLastCalledWith(1);
    wheel(-100, { shiftKey: true }); // M10 (c): a Shift notch is 0.2 dB
    expect(onPreview).toHaveBeenLastCalledWith(1.2);
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.pointerUp(pill());
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith(1.2);
    expect(wheel(-100).defaultPrevented).toBe(false);
  });

  it('does nothing without a press and never locks the pointer', () => {
    const lock = vi.fn();
    Element.prototype.requestPointerLock = lock;
    const onChange = vi.fn();
    render(
      <VuGainPill busId="t" label="Lead" gainDb={0} onPreview={vi.fn()} onChange={onChange} />
    );
    expect(wheel(-100).defaultPrevented).toBe(false);
    press();
    fireEvent.pointerUp(pill());
    expect(lock).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('Escape reverts the preview, and wheel then drag both count', () => {
    const onPreview = vi.fn();
    const onChange = vi.fn();
    render(
      <VuGainPill busId="t" label="Lead" gainDb={-10} onPreview={onPreview} onChange={onChange} />
    );
    press();
    wheel(-100);
    fireEvent.pointerMove(pill(), { clientX: 10, clientY: 50 }); // 50 px up at 0.28 dB per px: +14 dB, from -9
    expect(onPreview).toHaveBeenLastCalledWith(5);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onPreview).toHaveBeenLastCalledWith(-10);
    fireEvent.pointerUp(pill());
    expect(onChange).not.toHaveBeenCalled();
    expect(wheel(-100).defaultPrevented).toBe(false);
  });

  it('steps down from the minimum to -inf', () => {
    const onChange = vi.fn();
    render(
      <VuGainPill
        busId="t"
        label="Lead"
        gainDb={GAIN_DB_MIN}
        onPreview={vi.fn()}
        onChange={onChange}
      />
    );
    press();
    wheel(100);
    fireEvent.pointerUp(pill());
    expect(onChange).toHaveBeenCalledWith(null);
  });

  it('without a preview path each notch commits, as the drag does', () => {
    const onChange = vi.fn();
    render(<VuGainPill busId="t" label="Lead" gainDb={0} onChange={onChange} />);
    press();
    wheel(-100);
    expect(onChange).toHaveBeenCalledWith(1);
  });
});

describe('VuGainPill held wheel ends with every kind of press end (M10)', () => {
  const free = () =>
    fireEvent(
      document.body,
      new WheelEvent('wheel', { deltaY: -100, deltaMode: 0, bubbles: true, cancelable: true })
    );

  it('pointercancel and unmount each remove the wheel listener', () => {
    const ends: Array<(unmount: () => void) => void> = [
      () => fireEvent.pointerCancel(pill()),
      (unmount) => unmount(),
    ];
    for (const end of ends) {
      const onPreview = vi.fn();
      const onChange = vi.fn();
      const { unmount } = render(
        <VuGainPill busId="t" label="Lead" gainDb={0} onPreview={onPreview} onChange={onChange} />
      );
      press();
      expect(free()).toBe(false);
      onPreview.mockClear();
      end(unmount);
      expect(free()).toBe(true);
      expect(onPreview.mock.calls.every((call) => call[0] === 0)).toBe(true);
      expect(onChange).not.toHaveBeenCalled();
      unmount();
    }
  });
});

describe('VuGainPill Shift drag (M10 c)', () => {
  it('needs 5 times the distance: 10 px plain = 50 px with Shift', () => {
    const plainPreview = vi.fn();
    const first = render(
      <VuGainPill busId="t" label="Lead" gainDb={0} onPreview={plainPreview} onChange={vi.fn()} />
    );
    press();
    fireEvent.pointerMove(pill(), { clientX: 10, clientY: 90 });
    const plainDb = plainPreview.mock.calls.at(-1)?.[0] as number;
    fireEvent.pointerUp(pill());
    first.unmount();
    const finePreview = vi.fn();
    render(
      <VuGainPill busId="t" label="Lead" gainDb={0} onPreview={finePreview} onChange={vi.fn()} />
    );
    press();
    fireEvent.pointerMove(pill(), { clientX: 10, clientY: 50, shiftKey: true });
    expect(finePreview.mock.calls.at(-1)?.[0]).toBe(plainDb);
    fireEvent.pointerUp(pill());
  });
});
