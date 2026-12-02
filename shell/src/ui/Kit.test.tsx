/** Kit behaviours that are not styling: toggle role and keyboard, the row contract, density through one token set, tip delay. */
import { useState } from 'react';
import { act, fireEvent, render, screen, userEvent } from '@test-utils';
import { describe, expect, it, vi } from 'vitest';
import type { StorageLike } from '../lib/core';
import {
  CloseIconButton,
  DEFAULT_TIP_DELAY,
  DENSITY_TOKENS,
  DragGrip,
  FIXED_TOKENS,
  KitScope,
  NumberField,
  Row,
  ScrubNumber,
  Section,
  SectionGroup,
  SelectField,
  TIP_DELAY_KEY,
  TipDelayContext,
  Tip,
  Toggle,
  loadTipDelay,
  parseTipDelay,
  saveTipDelay,
  tokenStyle,
  useDensity,
} from './index';

function Controlled() {
  const [on, setOn] = useState(false);
  return (
    <Toggle pressed={on} onPressedChange={setOn}>
      Active
    </Toggle>
  );
}

describe('Toggle', () => {
  it('is a button with aria-pressed that follows state', async () => {
    const user = userEvent.setup();
    render(<Controlled />);
    const b = screen.getByRole('button', { name: 'Active' });
    expect(b).toHaveAttribute('aria-pressed', 'false');
    await user.click(b);
    expect(b).toHaveAttribute('aria-pressed', 'true');
  });

  it('toggles with Space and Enter once focused by Tab', async () => {
    const user = userEvent.setup();
    render(<Controlled />);
    await user.tab();
    const b = screen.getByRole('button', { name: 'Active' });
    expect(b).toHaveFocus();
    await user.keyboard(' ');
    expect(b).toHaveAttribute('aria-pressed', 'true');
    await user.keyboard('{Enter}');
    expect(b).toHaveAttribute('aria-pressed', 'false');
  });

  it('does nothing when disabled', async () => {
    const user = userEvent.setup();
    let calls = 0;
    render(
      <Toggle pressed={false} onPressedChange={() => (calls += 1)} disabled>
        Off
      </Toggle>
    );
    await user.click(screen.getByRole('button', { name: 'Off' }));
    expect(calls).toBe(0);
  });
});

describe('Row alignment contract', () => {
  it('puts the name before the value, and the name labels the field inside', () => {
    render(
      <>
        <Row name="Tempo">
          <NumberField value={96} onChange={() => {}} />
        </Row>
        <Row name="Mode" fill>
          <SelectField value="A" data={['A', 'B']} onChange={() => {}} fill />
        </Row>
      </>
    );
    const rows = document.querySelectorAll('[data-kit="row"]');
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      const [name, value] = Array.from(row.children);
      expect(name).toHaveAttribute('data-kit', 'row-name');
      expect(value).toHaveAttribute('data-kit', 'row-value');
      // the row carries no inline size: its height is the shared token, identical for every row
      expect(row.getAttribute('style')).toBeNull();
    }
    expect(screen.getByLabelText('Tempo')).toHaveValue('96');
    expect(screen.getByLabelText('Mode')).toHaveValue('A');
    expect(rows[1].querySelector('[data-kit="row-value"]')).toHaveAttribute('data-fill', 'true');
  });
});

describe('density', () => {
  it('writes the one token set (and the fixed tokens) as custom properties', () => {
    const style = tokenStyle('compact') as Record<string, string>;
    expect(style['--kit-row-height']).toBe('1.375rem'); // Q9
    expect(Object.keys(style)).toHaveLength(
      Object.keys(DENSITY_TOKENS.compact).length + Object.keys(FIXED_TOKENS).length
    );
  });

  it('KitScope applies the set through its table', () => {
    function Probe() {
      return <span data-testid="probe">{useDensity()}</span>;
    }
    render(
      <KitScope density="compact">
        <Probe />
      </KitScope>
    );
    const scopes = document.querySelectorAll('[data-kit-density]');
    expect(scopes).toHaveLength(1);
    expect((scopes[0] as HTMLElement).style.getPropertyValue('--kit-row-height')).toBe(
      DENSITY_TOKENS.compact.rowHeight
    );
    expect(screen.getByTestId('probe')).toHaveTextContent('compact');
  });
});

describe('tooltip delay option', () => {
  type TipStorage = Pick<StorageLike, 'getItem' | 'setItem'>;
  const store = (): TipStorage & { data: Map<string, string> } => {
    const data = new Map<string, string>();
    return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
  };

  it('defaults to 330 and clamps or rejects bad values', () => {
    expect(DEFAULT_TIP_DELAY).toBe(330);
    expect(parseTipDelay(null)).toBe(330);
    expect(parseTipDelay('abc')).toBe(330);
    expect(parseTipDelay('')).toBe(330);
    expect(parseTipDelay('150.4')).toBe(150);
    expect(parseTipDelay(-5)).toBe(0);
    expect(parseTipDelay(99999)).toBe(2000);
  });

  it('round trips under the hrifa.stage. prefix and survives broken storage', () => {
    const s = store();
    expect(saveTipDelay(s, 500)).toBe(true);
    expect([...s.data.keys()]).toEqual([TIP_DELAY_KEY]);
    expect(TIP_DELAY_KEY.startsWith('hrifa.stage.')).toBe(true);
    expect(loadTipDelay(s)).toBe(500);
    const broken: TipStorage = {
      getItem: () => {
        throw new Error('x');
      },
      setItem: () => {
        throw new Error('x');
      },
    };
    expect(loadTipDelay(broken)).toBe(330);
    expect(saveTipDelay(broken, 100)).toBe(false);
    expect(loadTipDelay(undefined)).toBe(330);
  });
});

describe('Tip delay is applied', () => {
  it('opens only after the delay from TipDelayContext', async () => {
    vi.useFakeTimers();
    try {
      render(
        <TipDelayContext.Provider value={700}>
          <Tip term="Snap" text="Jumps to grid.">
            hover me
          </Tip>
        </TipDelayContext.Provider>
      );
      fireEvent.mouseEnter(screen.getByRole('button', { name: 'hover me' }));
      await act(async () => {
        vi.advanceTimersByTime(600);
      });
      expect(screen.queryByText('Jumps to grid.')).toBeNull();
      await act(async () => {
        vi.advanceTimersByTime(200);
      });
      expect(screen.getByText('Jumps to grid.')).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('ScrubNumber', () => {
  it('switches to textbox on single click, commits on Enter, and steps with arrows', () => {
    const onChange = vi.fn();
    render(
      <KitScope>
        <ScrubNumber
          aria-label="Rotate"
          value={4}
          clamp={[-10, 10]}
          defaultValue={0}
          onChange={onChange}
        />
      </KitScope>
    );
    const spin = screen.getByRole('spinbutton', { name: 'Rotate' });
    expect(document.querySelector('[aria-hidden="true"]')).toBeNull();
    fireEvent.keyDown(spin, { key: 'ArrowUp' });
    expect(onChange).toHaveBeenCalledWith(5);

    fireEvent.pointerDown(spin, { button: 0, clientX: 10 });
    fireEvent.pointerUp(spin, { button: 0, clientX: 10, ctrlKey: true });
    const input = screen.getByRole('textbox', { name: 'Rotate' });
    fireEvent.change(input, { target: { value: '7' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onChange).toHaveBeenCalledWith(7);
    expect(screen.getByRole('spinbutton', { name: 'Rotate' })).toBeInTheDocument();
  });

  it('opens typing only on Ctrl+click or Meta+click, never on plain click, Enter or Space', () => {
    const onChange = vi.fn();
    render(
      <KitScope>
        <ScrubNumber
          aria-label="Pan"
          value={4}
          clamp={[-10, 10]}
          defaultValue={0}
          onChange={onChange}
        />
      </KitScope>
    );
    const spin = screen.getByRole('spinbutton', { name: 'Pan' });
    const none = () => expect(screen.queryByRole('textbox', { name: 'Pan' })).toBeNull();

    fireEvent.pointerDown(spin, { button: 0, clientX: 10, pointerId: 1 });
    fireEvent.pointerUp(spin, { button: 0, clientX: 10, pointerId: 1 });
    none();
    fireEvent.keyDown(spin, { key: 'Enter' });
    fireEvent.keyDown(spin, { key: ' ' });
    none();

    // Ctrl+drag scrubs and does not open typing.
    fireEvent.pointerDown(spin, {
      button: 0,
      clientX: 50,
      clientY: 50,
      pointerId: 2,
      ctrlKey: true,
    });
    fireEvent.pointerMove(spin, { clientX: 50, clientY: 32, pointerId: 2, ctrlKey: true });
    expect(onChange).toHaveBeenLastCalledWith(7);
    fireEvent.pointerUp(spin, { button: 0, clientX: 50, clientY: 32, pointerId: 2, ctrlKey: true });
    none();

    // Double-click still resets.
    fireEvent.doubleClick(spin);
    expect(onChange).toHaveBeenLastCalledWith(0);
    none();

    // The second click of a Ctrl+double-click (detail 2) does not open typing either.
    fireEvent.pointerDown(spin, { button: 0, clientX: 10, pointerId: 4, ctrlKey: true });
    fireEvent.pointerUp(spin, { button: 0, clientX: 10, pointerId: 4, ctrlKey: true, detail: 2 });
    none();

    fireEvent.pointerDown(spin, { button: 0, clientX: 10, pointerId: 3 });
    fireEvent.pointerUp(spin, { button: 0, clientX: 10, pointerId: 3, metaKey: true });
    expect(screen.getByRole('textbox', { name: 'Pan' })).toBeInTheDocument();
  });

  it('draws a bipolar fill from zero for signed ranges and unipolar from 0% otherwise', () => {
    const { container, rerender } = render(
      <KitScope>
        <ScrubNumber aria-label="Bipolar" value={0} range={[-4, 4]} onChange={() => {}} />
      </KitScope>
    );
    let fill = container.querySelector('[aria-hidden="true"]') as HTMLElement;
    expect(fill.style.left).toBe('50%');
    expect(fill.style.width).toBe('0%');

    rerender(
      <KitScope>
        <ScrubNumber aria-label="Bipolar" value={-2} range={[-4, 4]} onChange={() => {}} />
      </KitScope>
    );
    fill = container.querySelector('[aria-hidden="true"]') as HTMLElement;
    expect(fill.style.left).toBe('25%');
    expect(fill.style.width).toBe('25%');

    rerender(
      <KitScope>
        <ScrubNumber aria-label="Unipolar" value={3} range={[1, 5]} onChange={() => {}} />
      </KitScope>
    );
    fill = container.querySelector('[aria-hidden="true"]') as HTMLElement;
    expect(fill.style.left).toBe('0%');
    expect(fill.style.width).toBe('50%');
  });

  it('scrubs values on horizontal or vertical drag (up increases, down decreases)', () => {
    const onChange = vi.fn();
    render(
      <KitScope>
        <ScrubNumber aria-label="Gain" value={10} clamp={[0, 100]} onChange={onChange} />
      </KitScope>
    );
    const spin = screen.getByRole('spinbutton', { name: 'Gain' });

    // Drag up 18px (+3 steps)
    fireEvent.pointerDown(spin, { button: 0, clientX: 50, clientY: 50 });
    fireEvent.pointerMove(spin, { clientX: 50, clientY: 32 });
    expect(onChange).toHaveBeenLastCalledWith(13);
    // Drag down 12px from start (-2 steps)
    fireEvent.pointerMove(spin, { clientX: 50, clientY: 62 });
    expect(onChange).toHaveBeenLastCalledWith(8);
    fireEvent.pointerUp(spin, { button: 0, clientX: 50, clientY: 62 });
    // Dragging does not open text input
    expect(screen.queryByRole('textbox', { name: 'Gain' })).toBeNull();
  });

  it('keeps incremental Shift precision without jumping back and reverts on Escape', () => {
    const onChange = vi.fn();
    let current = 10;
    const handleChange = (next: number) => {
      current = next;
      onChange(next);
    };
    const { rerender } = render(
      <KitScope>
        <ScrubNumber aria-label="Level" value={current} clamp={[0, 100]} onChange={handleChange} />
      </KitScope>
    );
    const spin = screen.getByRole('spinbutton', { name: 'Level' });

    // Move +60px normally -> +10 steps -> value becomes 20
    fireEvent.pointerDown(spin, { button: 0, clientX: 50, clientY: 100, pointerId: 1 });
    fireEvent.pointerMove(spin, { clientX: 50, clientY: 40, pointerId: 1 });
    expect(current).toBe(20);
    rerender(
      <KitScope>
        <ScrubNumber aria-label="Level" value={current} clamp={[0, 100]} onChange={handleChange} />
      </KitScope>
    );

    // Press Shift mid-drag and move 6px more: must advance slightly, never jump back near 11!
    fireEvent.pointerMove(spin, { clientX: 50, clientY: 34, shiftKey: true, pointerId: 1 });
    expect(current).toBeGreaterThanOrEqual(20);

    // Press Escape during drag -> reverts to start value (10)
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(current).toBe(10);
    expect(onChange).toHaveBeenLastCalledWith(10);
  });

  it('supports perceptual scale="log" fills/drags and custom formatters while editing raw numbers', () => {
    const onChange = vi.fn();
    const fmt = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(2)} kHz` : `${Math.round(v)} Hz`);
    const { container } = render(
      <KitScope>
        <ScrubNumber
          aria-label="Cutoff"
          value={600}
          range={[20, 18000]}
          step={1}
          scale="log"
          format={fmt}
          onChange={onChange}
        />
      </KitScope>
    );
    const spin = screen.getByRole('spinbutton', { name: 'Cutoff' });
    expect(spin).toHaveTextContent('600 Hz');
    expect(spin).toHaveAttribute('aria-valuetext', '600 Hz');

    // Geo-mean of 20 and 18000 is 600 -> fill must sit cleanly at 50% (vs ~3% linear!)
    const fill = container.querySelector('[aria-hidden="true"]') as HTMLElement;
    expect(parseFloat(fill.style.width)).toBeCloseTo(50, 0);

    // Single click still edits raw numeric value
    fireEvent.pointerDown(spin, { button: 0, clientX: 10, clientY: 10, pointerId: 2 });
    fireEvent.pointerUp(spin, { button: 0, clientX: 10, clientY: 10, pointerId: 2, ctrlKey: true });
    const input = screen.getByRole('textbox', { name: 'Cutoff' }) as HTMLInputElement;
    expect(input.value).toBe('600');
  });

  it('streams onPreview during drag and commits onChange once on pointerup (or reverts on Escape)', () => {
    const onPreview = vi.fn();
    const onChange = vi.fn();
    render(
      <KitScope>
        <ScrubNumber
          aria-label="Threshold"
          value={-24}
          range={[-60, 0]}
          step={1}
          suffix=" dB"
          onPreview={onPreview}
          onChange={onChange}
        />
      </KitScope>
    );
    const spin = screen.getByRole('spinbutton', { name: 'Threshold' });

    fireEvent.pointerDown(spin, { button: 0, clientX: 50, clientY: 50, pointerId: 3 });
    fireEvent.pointerMove(spin, { clientX: 50, clientY: 32, pointerId: 3 }); // +3 -> -21
    fireEvent.pointerMove(spin, { clientX: 50, clientY: 20, pointerId: 3 }); // +2 -> -19
    expect(onPreview).toHaveBeenCalledTimes(2);
    expect(onPreview).toHaveBeenLastCalledWith(-19);
    expect(onChange).toHaveBeenCalledTimes(0);
    expect(spin).toHaveTextContent('-19 dB');
    expect(spin).toHaveAttribute('aria-valuenow', '-19');

    // Escape mid-drag reverts audio preview without calling onChange
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onPreview).toHaveBeenLastCalledWith(-24);
    expect(onChange).toHaveBeenCalledTimes(0);
    expect(spin).toHaveTextContent('-24 dB');

    // Full drag -> single commit on pointerup
    onPreview.mockClear();
    fireEvent.pointerDown(spin, { button: 0, clientX: 50, clientY: 50, pointerId: 4 });
    fireEvent.pointerMove(spin, { clientX: 50, clientY: 32, pointerId: 4 }); // -21
    fireEvent.pointerMove(spin, { clientX: 50, clientY: 26, pointerId: 4 }); // -20
    expect(onChange).toHaveBeenCalledTimes(0);
    fireEvent.pointerUp(spin, { button: 0, clientX: 50, clientY: 26, pointerId: 4 });
    expect(onPreview).toHaveBeenCalledTimes(2);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith(-20);
  });

  it('applies magnetic detent during normal drag, bypasses with Shift, cleans up on lostpointercapture, locks the pointer for the whole drag, and steps focused wheel', () => {
    const onPreview = vi.fn();
    const onChange = vi.fn();
    render(
      <KitScope>
        <ScrubNumber
          aria-label="Pan"
          value={0.2}
          range={[-1, 1]}
          step={0.05}
          detent={{ value: 0, threshold: 0.08 }}
          onPreview={onPreview}
          onChange={onChange}
        />
      </KitScope>
    );
    const spin = screen.getByRole('spinbutton', { name: 'Pan' });

    // Normal drag near 0 snaps to magnetic detent 0
    fireEvent.pointerDown(spin, { button: 0, clientX: 50, clientY: 50, pointerId: 10 });
    fireEvent.pointerMove(spin, { clientX: 26, clientY: 50, pointerId: 10 }); // -4 steps (-0.2) -> 0
    expect(onPreview).toHaveBeenLastCalledWith(0);
    // Unexpected capture loss clears dragging and commits last previewed value once
    fireEvent.lostPointerCapture(spin, { pointerId: 10 });
    expect(spin).not.toHaveAttribute('data-dragging');
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenLastCalledWith(0);

    // Shift+drag near 0 bypasses detent (allows 0.05 without sticking to 0)
    onPreview.mockClear();
    onChange.mockClear();
    fireEvent.pointerDown(spin, { button: 0, clientX: 50, clientY: 50, pointerId: 11 });
    fireEvent.pointerMove(spin, { clientX: 26, clientY: 50, pointerId: 11 }); // 0
    fireEvent.pointerMove(spin, { clientX: 62, clientY: 50, shiftKey: true, pointerId: 11 }); // fine off-zero (0.05 inside 0.08 threshold)
    expect(onPreview).toHaveBeenLastCalledWith(0.05);
    fireEvent.pointerUp(spin, { button: 0, clientX: 62, clientY: 50, pointerId: 11 });

    // M10 (human 2026-12-02): never a pointer lock (Chrome's Esc notice); a wheel while the button is held
    // steps the value: one notch = one step (a tenth with Shift), preview while held, one commit on release.
    const reqLock = vi.fn();
    Object.defineProperty(spin, 'requestPointerLock', { value: reqLock, configurable: true });
    /** Dispatches a wheel event on the field; returns true when the page would scroll (not prevented). */
    const wheel = (deltaY: number, shiftKey = false) =>
      fireEvent(
        spin,
        new WheelEvent('wheel', { deltaY, deltaMode: 0, shiftKey, bubbles: true, cancelable: true })
      );
    const press = (pointerId: number) =>
      fireEvent.pointerDown(spin, { button: 0, clientX: 50, clientY: 50, pointerId });
    const release = (pointerId: number, init: Record<string, unknown> = {}) =>
      fireEvent.pointerUp(spin, { button: 0, clientX: 50, clientY: 50, pointerId, ...init });

    onPreview.mockClear();
    onChange.mockClear();
    press(13); // a drag far from any edge never locks
    fireEvent.pointerMove(spin, { clientX: 62, clientY: 50, pointerId: 13 });
    expect(onPreview).toHaveBeenLastCalledWith(0.3);
    release(13);
    expect(onChange).toHaveBeenLastCalledWith(0.3);

    onPreview.mockClear();
    onChange.mockClear();
    press(14); // held wheel: Chrome notch (deltaY 100) = one step, the panel does not scroll
    expect(wheel(-100)).toBe(false);
    expect(onPreview).toHaveBeenLastCalledWith(0.25);
    expect(wheel(-100)).toBe(false);
    expect(onPreview).toHaveBeenLastCalledWith(0.3);
    expect(onChange).not.toHaveBeenCalled();
    release(14, { ctrlKey: true }); // one commit; a release after the wheel is not a click
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenLastCalledWith(0.3);
    expect(screen.queryByRole('textbox', { name: 'Pan' })).toBeNull();
    onPreview.mockClear();
    expect(wheel(-100)).toBe(true); // released: the wheel scrolls again and changes nothing
    expect(onPreview).not.toHaveBeenCalled();

    onChange.mockClear();
    press(15); // Shift: a tenth of a step per notch; Escape undoes the hold
    wheel(-100, true);
    expect(onPreview).toHaveBeenLastCalledWith(0.205);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onPreview).toHaveBeenLastCalledWith(0.2);
    expect(spin).not.toHaveAttribute('data-dragging');
    release(15);
    expect(onChange).not.toHaveBeenCalled();

    press(16); // trackpad: small deltas add up to one notch (32 px)
    wheel(-10);
    wheel(-10);
    wheel(-10);
    expect(onPreview).toHaveBeenLastCalledWith(0.2);
    wheel(-10);
    expect(onPreview).toHaveBeenLastCalledWith(0.25);
    release(16);
    expect(onChange).toHaveBeenLastCalledWith(0.25);

    press(17); // wheel and drag in one press both count: +1 notch, then +2 drag steps
    wheel(-100);
    fireEvent.pointerMove(spin, { clientX: 62, clientY: 50, pointerId: 17 });
    expect(onPreview).toHaveBeenLastCalledWith(0.35);
    release(17);
    expect(onChange).toHaveBeenLastCalledWith(0.35);
    expect(reqLock).not.toHaveBeenCalled();

    // Wheel adjusts value only when focused (with adaptive coarse normalization)
    onChange.mockClear();
    fireEvent.wheel(spin, { deltaY: -48, deltaMode: 0 });
    expect(onChange).not.toHaveBeenCalled();
    spin.focus();
    fireEvent.wheel(spin, { deltaY: -48, deltaMode: 0 });
    expect(onChange).toHaveBeenCalledWith(0.24);
  });
});

describe('M6 collapsible Section, SectionGroup, propertySplit Row, and ActionGlyphs', () => {
  it('toggles collapsible Section on click, solo-expands on Ctrl+click, and inherits propertySplit layout', () => {
    const onClose = vi.fn();
    render(
      <KitScope propertySplit>
        <SectionGroup>
          <Section heading="Placement" collapsible defaultOpen>
            <Row name="Start">
              <span>1.1</span>
            </Row>
          </Section>
          <Section
            heading="Register"
            collapsible
            defaultOpen={false}
            aside={
              <>
                <CloseIconButton label="Remove item" onClick={onClose} />
                <DragGrip axis="horizontal" data-testid="grip-h" />
              </>
            }
          >
            <Row name="Low">
              <span>4800</span>
            </Row>
          </Section>
        </SectionGroup>
      </KitScope>
    );

    const rows = document.querySelectorAll('[data-kit="row"]');
    expect(rows[0]).toHaveAttribute('data-layout', 'split');

    const placementBtn = screen.getByRole('button', { name: 'Placement' });
    const registerBtn = screen.getByRole('button', { name: 'Register' });
    expect(placementBtn).toHaveAttribute('aria-expanded', 'true');
    expect(registerBtn).toHaveAttribute('aria-expanded', 'false');

    // Click toggles normally.
    fireEvent.click(registerBtn);
    expect(registerBtn).toHaveAttribute('aria-expanded', 'true');
    expect(placementBtn).toHaveAttribute('aria-expanded', 'true');

    // Ctrl+click solo-expands Register and collapses Placement.
    fireEvent.click(registerBtn, { ctrlKey: true });
    expect(registerBtn).toHaveAttribute('aria-expanded', 'true');
    expect(placementBtn).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(screen.getByRole('button', { name: 'Remove item' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('grip-h')).toHaveAttribute('data-axis', 'horizontal');
  });
});

describe('ScrubNumber held wheel ends with every kind of press end (M10)', () => {
  it('pointercancel, lostpointercapture and unmount each remove the wheel listener', () => {
    const wheelFree = (el: Element) =>
      fireEvent(
        el,
        new WheelEvent('wheel', { deltaY: -100, deltaMode: 0, bubbles: true, cancelable: true })
      );
    const ends: Array<(el: Element, unmount: () => void) => void> = [
      (el) => fireEvent.pointerCancel(el, { pointerId: 5 }),
      (el) => fireEvent.lostPointerCapture(el, { pointerId: 5 }),
      (_el, unmount) => unmount(),
    ];
    for (const end of ends) {
      const onPreview = vi.fn();
      const onChange = vi.fn();
      const { unmount } = render(
        <KitScope>
          <ScrubNumber aria-label="Held" value={0} onChange={onChange} onPreview={onPreview} />
        </KitScope>
      );
      const spin = screen.getByRole('spinbutton', { name: 'Held' });
      fireEvent.pointerDown(spin, { button: 0, clientX: 50, clientY: 50, pointerId: 5 });
      expect(wheelFree(spin)).toBe(false); // held: prevented
      end(spin, unmount);
      onPreview.mockClear(); // the end itself may revert; what follows must change nothing
      onChange.mockClear();
      expect(wheelFree(spin)).toBe(true); // ended: not prevented
      expect(wheelFree(document.body)).toBe(true);
      expect(onPreview).not.toHaveBeenCalled();
      expect(onChange).not.toHaveBeenCalled();
      unmount();
    }
  });
});
