import { describe, expect, it, vi } from 'vitest';
import { formatChord, matchesChord } from './match';
import { CommandRouter } from './router';
import type { KeyEventLike } from './types';
import { isEditableTarget } from './typing';

function keyEvent(overrides: Partial<KeyEventLike> = {}): KeyEventLike {
  let prevented = false;
  return {
    key: ' ',
    code: 'Space',
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    repeat: false,
    get defaultPrevented() {
      return prevented;
    },
    target: null,
    preventDefault() {
      prevented = true;
    },
    stopPropagation() {},
    ...overrides,
  };
}

describe('matchesChord & formatChord', () => {
  it('matches plain keys, Space code, and platform mod modifier', () => {
    expect(matchesChord(keyEvent(), { code: 'Space' })).toBe(true);
    expect(matchesChord(keyEvent({ ctrlKey: true }), { code: 'Space' })).toBe(false);

    expect(
      matchesChord(keyEvent({ key: 'Z', code: 'KeyZ', ctrlKey: true }), { key: 'z', mod: true })
    ).toBe(true);
    expect(
      matchesChord(keyEvent({ key: 'z', code: 'KeyZ', metaKey: true }), { key: 'z', mod: true })
    ).toBe(true);
    expect(
      matchesChord(keyEvent({ key: 'z', code: 'KeyZ', ctrlKey: true, shiftKey: true }), {
        key: 'z',
        mod: true,
        shift: true,
      })
    ).toBe(true);
    expect(
      matchesChord(keyEvent({ key: 'y', code: 'KeyY', metaKey: true }), {
        key: 'y',
        ctrl: true,
        meta: false,
      })
    ).toBe(false);
  });

  it('formats shortcuts for Windows/Linux and macOS', () => {
    expect(formatChord({ key: 'z', mod: true, shift: true })).toBe('Ctrl+Shift+Z');
    expect(formatChord({ key: 'z', mod: true, shift: true }, true)).toBe('⌘⇧Z');
    expect(formatChord({ code: 'Space' })).toBe('Space');
    expect(formatChord({ key: 'Escape' })).toBe('Esc');
  });
});

describe('isEditableTarget', () => {
  it('detects input tags, contentEditable, and textbox/combobox ancestors', () => {
    expect(isEditableTarget(null)).toBe(false);
    expect(isEditableTarget({ tagName: 'INPUT' } as unknown as EventTarget)).toBe(true);
    expect(isEditableTarget({ tagName: 'textarea' } as unknown as EventTarget)).toBe(true);
    expect(
      isEditableTarget({ tagName: 'DIV', isContentEditable: true } as unknown as EventTarget)
    ).toBe(true);
    expect(
      isEditableTarget({
        tagName: 'SPAN',
        closest: (selector: string) => (selector.includes('combobox') ? {} : null),
      } as unknown as EventTarget)
    ).toBe(true);
    expect(
      isEditableTarget({
        tagName: 'DIV',
        closest: () => null,
      } as unknown as EventTarget)
    ).toBe(false);
  });
});

describe('CommandRouter', () => {
  it('enforces modal > focused panel > global priority and LIFO within scope', () => {
    const router = new CommandRouter();
    const order: string[] = [];

    router.register({
      id: 'global.first',
      label: 'Global 1',
      scope: 'global',
      chords: [{ key: 'a' }],
      run: () => {
        order.push('global.first');
      },
    });
    router.register({
      id: 'global.second',
      label: 'Global 2',
      scope: 'global',
      chords: [{ key: 'a' }],
      run: () => {
        order.push('global.second');
        return false;
      },
    });
    router.register({
      id: 'panel.roll',
      label: 'Panel Roll',
      scope: 'panel',
      panelId: 'roll',
      chords: [{ key: 'a' }],
      run: () => {
        order.push('panel.roll');
      },
    });
    router.register({
      id: 'modal.dialog',
      label: 'Modal',
      scope: 'modal',
      chords: [{ key: 'a' }],
      run: () => {
        order.push('modal');
      },
    });

    const ev1 = keyEvent({ key: 'a', code: 'KeyA' });
    expect(router.dispatch(ev1)).toBe(true);
    expect(ev1.defaultPrevented).toBe(true);
    expect(order).toEqual(['modal']);

    const modalBinding = router.listBindings('modal')[0];
    expect(modalBinding.id).toBe('modal.dialog');
  });

  it('routes panel bindings only when that panel is focused and falls through on false', () => {
    const router = new CommandRouter();
    const calls: string[] = [];

    const subRoll = router.register({
      id: 'panel.roll',
      label: 'Roll A',
      scope: 'panel',
      panelId: 'roll',
      chords: [{ key: 'a' }],
      run: () => {
        calls.push('roll');
      },
    });
    router.register({
      id: 'global.one',
      label: 'Global 1',
      scope: 'global',
      chords: [{ key: 'a' }],
      run: () => {
        calls.push('global.one');
      },
    });
    router.register({
      id: 'global.fallthrough',
      label: 'Global Fallthrough',
      scope: 'global',
      chords: [{ key: 'a' }],
      run: () => {
        calls.push('global.fallthrough');
        return false;
      },
    });

    router.setFocusedPanel('arranger');
    expect(router.dispatch(keyEvent({ key: 'a', code: 'KeyA' }))).toBe(true);
    expect(calls).toEqual(['global.fallthrough', 'global.one']);

    calls.length = 0;
    router.setFocusedPanel('roll');
    expect(router.dispatch(keyEvent({ key: 'a', code: 'KeyA' }))).toBe(true);
    expect(calls).toEqual(['roll']);

    calls.length = 0;
    subRoll.terminate();
    expect(router.dispatch(keyEvent({ key: 'a', code: 'KeyA' }))).toBe(true);
    expect(calls).toEqual(['global.fallthrough', 'global.one']);
  });

  it('guards editable targets and repeats unless opted in', () => {
    const router = new CommandRouter();
    const play = vi.fn();
    const undo = vi.fn();

    router.registerAll([
      {
        id: 'transport.play',
        label: 'Play',
        scope: 'global',
        chords: [{ code: 'Space' }],
        run: play,
      },
      {
        id: 'history.undo',
        label: 'Undo',
        scope: 'global',
        chords: [{ key: 'z', mod: true }],
        allowInInputs: true,
        allowRepeat: true,
        run: undo,
      },
    ]);

    const inputTarget = { tagName: 'INPUT' } as unknown as EventTarget;
    expect(router.dispatch(keyEvent({ target: inputTarget }))).toBe(false);
    expect(play).not.toHaveBeenCalled();

    expect(router.dispatch(keyEvent({ repeat: true }))).toBe(false);
    expect(play).not.toHaveBeenCalled();

    expect(
      router.dispatch(
        keyEvent({ key: 'z', code: 'KeyZ', ctrlKey: true, repeat: true, target: inputTarget })
      )
    ).toBe(true);
    expect(undo).toHaveBeenCalledTimes(1);
  });

  it('ref-counts attach() listeners per target and phase', () => {
    const router = new CommandRouter();
    const target = new EventTarget();
    const addSpy = vi.spyOn(target, 'addEventListener');
    const removeSpy = vi.spyOn(target, 'removeEventListener');

    const a1 = router.attach(target);
    const a2 = router.attach(target);
    expect(addSpy).toHaveBeenCalledTimes(1);

    a1.terminate();
    a1.terminate();
    expect(removeSpy).not.toHaveBeenCalled();

    a2.terminate();
    expect(removeSpy).toHaveBeenCalledTimes(1);
  });
});
