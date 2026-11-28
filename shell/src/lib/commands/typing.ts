interface ElementLike {
  tagName?: string;
  isContentEditable?: boolean;
  closest?: (selector: string) => unknown;
}

function asElementLike(target: EventTarget | null): ElementLike | null {
  if (target === null || typeof target !== 'object') {
    return null;
  }
  if ('tagName' in target || 'isContentEditable' in target || 'closest' in target) {
    return target as ElementLike;
  }
  return null;
}

const INPUT_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT']);

export function isEditableTarget(target: EventTarget | null): boolean {
  const el = asElementLike(target);
  if (!el) {
    return false;
  }
  if (typeof el.tagName === 'string' && INPUT_TAGS.has(el.tagName.toUpperCase())) {
    return true;
  }
  if (el.isContentEditable === true) {
    return true;
  }
  if (typeof el.closest === 'function') {
    return (
      el.closest('[contenteditable="true"], [role="textbox"], [role="combobox"]') !== null &&
      el.closest('[contenteditable="true"], [role="textbox"], [role="combobox"]') !== undefined
    );
  }
  return false;
}

export function hasOpenOverlay(doc?: Document): boolean {
  const targetDoc =
    doc ?? (typeof globalThis.document !== 'undefined' ? globalThis.document : null);
  if (!targetDoc || typeof targetDoc.querySelector !== 'function') {
    return false;
  }
  return targetDoc.querySelector('[role="menu"], [role="dialog"]') !== null;
}
