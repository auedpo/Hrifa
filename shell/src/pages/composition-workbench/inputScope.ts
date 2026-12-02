/**
 * The input scope of the workbench (design one-stage 7.2): one window-level pointer tracker and the
 * "is the pointer or the focus in an editing panel" test, shared by the data-block editor session, the
 * chord session and the roll. It was inside `NotesEditor` until M4b.
 *
 * Scope attributes: `data-note-editor-scope` (the data-block editor panel, the actions panel, the picker
 * host) and `data-chord-scope` (the chord picker frame and any non-Notes host that wants the keyboard
 * workflow). The helper treats the two as one scope.
 */
import { listen } from '../../lib/core';

export const NOTE_EDITOR_SCOPE = '[data-note-editor-scope]';
// Not chordSession.ts's own CHORD_SCOPE (its picker frame plus this attribute): only the attribute.
export const CHORD_SCOPE_ATTR_SELECTOR = '[data-chord-scope]';
export const INPUT_SCOPE_SELECTOR = `${NOTE_EDITOR_SCOPE}, ${CHORD_SCOPE_ATTR_SELECTOR}`;

/**
 * Whether a key event's target is in the input scope: inside a scope element, or (with `orBody`)
 * nowhere in particular (the page body or the window).
 */
export function inInputScope(target: EventTarget | null, orBody = false): boolean {
  if (!(target instanceof Element)) {
    return orBody;
  }
  return (
    !!target.closest(INPUT_SCOPE_SELECTOR) ||
    (orBody && (target === document.body || target === document.documentElement))
  );
}

/** Whether a key event's target is a text field (a key typed there is never an editing key). */
export function isTyping(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null;
  return (
    !!element &&
    (element.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(element.tagName))
  );
}

const NON_TEXT_INPUT_TYPES = new Set([
  'button',
  'checkbox',
  'color',
  'file',
  'image',
  'radio',
  'range',
  'reset',
  'submit',
]);

/**
 * Whether global `Space` playback should yield to `target`: true ONLY when the target is a field in
 * text entry (human 2026-12-01: "SPACEBAR SHOULD ALWAYS PLAY AND STOP PLAYBACK"; UI-RULES §3): a
 * writable text-like `<input>`, a `<textarea>`, or contenteditable. Everything else does NOT yield:
 * buttons, toggles, checkboxes, `ScrubNumber` / `PositionScrub` spinbuttons, selects, comboboxes,
 * read-only inputs, canvases, rows, and any open menu or dialog.
 */
export function shouldYieldSpaceToControl(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) {
    return false;
  }
  if ((target as HTMLElement).isContentEditable) {
    return true;
  }
  const tag = target.tagName;
  if (tag === 'TEXTAREA') {
    return !(target as HTMLTextAreaElement).readOnly;
  }
  if (tag === 'INPUT') {
    const input = target as HTMLInputElement;
    const type = (input.type || 'text').toLowerCase();
    return !input.readOnly && !NON_TEXT_INPUT_TYPES.has(type);
  }
  return false;
}

/** Controls that act on click and never need the keyboard: a click on them must not take focus. */
const CLICK_ONLY_CONTROLS = [
  'button',
  '[role="button"]',
  '[role="switch"]',
  '[role="checkbox"]',
  '[role="radio"]',
  '[role="tab"]',
  '[role="slider"]',
  '[role="spinbutton"]',
  'input[type="checkbox"]',
  'input[type="radio"]',
  'input[type="range"]',
  'input[type="button"]',
  'input[type="submit"]',
].join(', ');

/**
 * A mouse click on a button, toggle, slider or number field never takes keyboard focus (human
 * 2026-12-01: "if you let shit have focus from clicking it - it will swallow the space bar"; W-129).
 * Text fields still take focus; a click on such a control while a text field is in text entry ends
 * the entry (blur), as a click elsewhere would. Draggable elements keep their default so native
 * drag still starts. Keyboard focus by Tab is unchanged.
 */
export function installNoPointerFocus(win: Window): { terminate(): void } {
  const onMouseDown = (event: MouseEvent) => {
    const target = event.target;
    if (!(target instanceof Element) || shouldYieldSpaceToControl(target)) {
      return;
    }
    const control = target.closest(CLICK_ONLY_CONTROLS);
    if (!control || control.closest('[draggable="true"]')) {
      return;
    }
    event.preventDefault();
    const active = win.document.activeElement;
    const typingElsewhere =
      active instanceof HTMLElement &&
      shouldYieldSpaceToControl(active) &&
      !control.contains(active);
    if (typingElsewhere) {
      active.blur();
    }
  };
  win.addEventListener('mousedown', onMouseDown, true);
  return { terminate: () => win.removeEventListener('mousedown', onMouseDown, true) };
}

const ENTER_LEAVES_TYPES = new Set(['text', 'search', 'number', 'url', 'email', 'tel', 'password']);

/**
 * Enter or Escape in a single-line text field confirms or cancels and LEAVES it (fixes-2 M13; Blender:
 * "Press Return ... to apply the change"), so Space plays again. The field's own handlers run first
 * (the target is recorded at capture; the blur is one task later, so a handler's `stopPropagation`
 * cannot skip it). Not for textareas, contenteditable or IME composition. A field where Enter adds an
 * item and typing continues opts out with `data-keep-focus-on-enter`.
 */
export function installEnterLeavesField(win: Window): { terminate(): void } {
  const onKeyDown = (event: KeyboardEvent) => {
    if ((event.key !== 'Enter' && event.key !== 'Escape') || event.isComposing) {
      return;
    }
    const target = event.target;
    if (
      !(target instanceof HTMLInputElement) ||
      !ENTER_LEAVES_TYPES.has((target.type || 'text').toLowerCase()) ||
      target.hasAttribute('data-keep-focus-on-enter')
    ) {
      return;
    }
    win.setTimeout(() => {
      if (target.isConnected && win.document.activeElement === target) {
        target.blur();
      }
    }, 0);
  };
  return listen(win, 'keydown', onKeyDown as EventListener, true);
}

/**
 * The tracker. `pointerHeld` is whether a pointer button is down anywhere: any drag or lane gesture
 * is one, and the arrow keys must not edit under it (window listeners, so a release outside the roll
 * still counts). `pointerInside` is whether the pointer is over any scope element; it resets on window
 * blur and when the pointer leaves the document.
 */
export class InputScope {
  private held = false;
  private inside = false;

  get pointerHeld(): boolean {
    return this.held;
  }

  get pointerInside(): boolean {
    return this.inside;
  }

  private readonly down = () => {
    this.held = true;
  };
  private readonly up = () => {
    this.held = false;
  };
  private readonly move = (event: PointerEvent) => {
    // A button that is no longer down (its release was lost, such as to a context menu) ends it too.
    if (event.buttons === 0 && this.held) {
      this.held = false;
    }
  };
  private readonly over = (event: PointerEvent) => this.track(event.target);
  private readonly out = (event: PointerEvent) => {
    if (event.relatedTarget === null) {
      this.inside = false;
    }
  };
  private readonly blur = () => {
    this.held = false;
    this.inside = false;
  };

  private track(target: EventTarget | null) {
    this.inside = target instanceof Element && target.closest(INPUT_SCOPE_SELECTOR) !== null;
  }

  /** Installs the window listeners; returns the removal. */
  install(): () => void {
    window.addEventListener('pointerdown', this.down, true);
    window.addEventListener('pointerup', this.up, true);
    window.addEventListener('pointercancel', this.up, true);
    window.addEventListener('pointermove', this.move, true);
    window.addEventListener('pointerover', this.over, true);
    window.addEventListener('pointerout', this.out, true);
    window.addEventListener('lostpointercapture', this.up, true);
    window.addEventListener('blur', this.blur);
    return () => {
      window.removeEventListener('pointerdown', this.down, true);
      window.removeEventListener('pointerup', this.up, true);
      window.removeEventListener('pointercancel', this.up, true);
      window.removeEventListener('pointermove', this.move, true);
      window.removeEventListener('pointerover', this.over, true);
      window.removeEventListener('pointerout', this.out, true);
      window.removeEventListener('lostpointercapture', this.up, true);
      window.removeEventListener('blur', this.blur);
      this.held = false;
      this.inside = false;
    };
  }
}
