import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { installNoPointerFocus } from './inputScope';

/** W-129: a mouse click on a button, toggle or number field never takes keyboard focus. */
describe('installNoPointerFocus', () => {
  let handle: { terminate(): void };

  beforeEach(() => {
    handle = installNoPointerFocus(window);
  });

  afterEach(() => {
    handle.terminate();
    document.body.innerHTML = '';
  });

  function mouseDown(target: Element): MouseEvent {
    const event = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 });
    target.dispatchEvent(event);
    return event;
  }

  it('a click on a button, a switch or a number field does not take focus', () => {
    document.body.innerHTML = `
      <button aria-label="Play"><svg><path /></svg></button>
      <div role="switch" tabindex="0">Loop</div>
      <div role="spinbutton" tabindex="0">0.50</div>`;
    const play = document.querySelector('button')!;
    expect(mouseDown(play.querySelector('path')!).defaultPrevented).toBe(true);
    expect(mouseDown(document.querySelector('[role="switch"]')!).defaultPrevented).toBe(true);
    expect(mouseDown(document.querySelector('[role="spinbutton"]')!).defaultPrevented).toBe(true);
  });

  it('a text field still takes focus, and a button click ends its text entry', () => {
    document.body.innerHTML = '<input type="text" aria-label="Name" /><button>Mute</button>';
    const input = document.querySelector('input')!;
    expect(mouseDown(input).defaultPrevented).toBe(false);
    input.focus();
    expect(document.activeElement).toBe(input);
    mouseDown(document.querySelector('button')!);
    expect(document.activeElement).not.toBe(input);
  });

  it('plain areas and draggable controls keep the default', () => {
    document.body.innerHTML =
      '<div role="grid" tabindex="0">timeline</div><div draggable="true"><button>Drag me</button></div>';
    expect(mouseDown(document.querySelector('[role="grid"]')!).defaultPrevented).toBe(false);
    expect(mouseDown(document.querySelector('[draggable] button')!).defaultPrevented).toBe(false);
  });

  it('terminate removes the listener', () => {
    handle.terminate();
    document.body.innerHTML = '<button>Play</button>';
    expect(mouseDown(document.querySelector('button')!).defaultPrevented).toBe(false);
    handle = installNoPointerFocus(window);
  });
});
