// Hand-made controls ratchet (W-155): counts native control tags and widget roles in a .tsx file.
// Pure functions, no I/O: used by check-boundaries.mjs and tested in src/theme/uiControlsGuard.test.ts.
// The human is the only authority for new controls (Mantine Button/ActionIcon, src/ui MuteButton/SoloButton/ScrubNumber exist).
const NATIVE_TAG_RE = /<(?:button|input|select|textarea)(?![\w-])/g;
const ROLE_RE = /\brole=(["'])(button|switch|tab|checkbox|radio|slider|menuitem)\1/g;
const NATIVE_TAGS = new Set(['button', 'input', 'select', 'textarea']);
export const UI_CONTROLS_EXEMPT_PREFIX = 'src/ui/';
const TEST_OR_STORY_RE = /\.(test|stories)\.(ts|tsx)$/;

/**
 * Blanks comments and string/template contents (so `'<button'` and `// <button` never count), keeping
 * the value of a JSX `role="..."` attribute and every newline.
 */
export function maskNonCode(source) {
  let out = '';
  let i = 0;
  const n = source.length;
  while (i < n) {
    const ch = source[i];
    const next = source[i + 1];
    if (ch === '/' && next === '/') {
      while (i < n && source[i] !== '\n') {
        i += 1;
      }
    } else if (ch === '/' && next === '*') {
      i += 2;
      while (i < n && !(source[i] === '*' && source[i + 1] === '/')) {
        out += source[i] === '\n' ? '\n' : ' ';
        i += 1;
      }
      i += 2;
    } else if (ch === '"' || ch === "'" || ch === '`') {
      const keep = /\brole=$/.test(out);
      out += ch;
      i += 1;
      while (i < n && source[i] !== ch) {
        if (source[i] === '\\' && i + 1 < n) {
          out += keep ? source[i] + source[i + 1] : '  ';
          i += 2;
          continue;
        }
        if (ch !== '`' && source[i] === '\n') {
          break;
        }
        out += keep || source[i] === '\n' ? source[i] : ' ';
        i += 1;
      }
      if (i < n && source[i] === ch) {
        out += ch;
        i += 1;
      }
    } else {
      out += ch;
      i += 1;
    }
  }
  return out;
}

/** Number of hand-made controls in a source text (native tags plus widget roles on other lowercase tags). */
export function countHandMadeControls(source) {
  const code = maskNonCode(source);
  let count = [...code.matchAll(NATIVE_TAG_RE)].length;
  for (const m of code.matchAll(ROLE_RE)) {
    const open = code.lastIndexOf('<', m.index);
    const tag = open >= 0 ? code.slice(open + 1).match(/^[a-z][a-z0-9]*(?![\w.-])/)?.[0] : undefined;
    if (tag && !NATIVE_TAGS.has(tag)) {
      count += 1;
    }
  }
  return count;
}

export function isControlsScoped(rel) {
  return rel.endsWith('.tsx') && !rel.startsWith(UI_CONTROLS_EXEMPT_PREFIX) && !TEST_OR_STORY_RE.test(rel);
}

/** Ratchet for one file against `baseline` (`{ [rel]: { count, reason } }`). Returns { violations, warnings }. */
export function checkHandMadeControls(rel, source, baseline) {
  const none = { violations: [], warnings: [] };
  if (!isControlsScoped(rel)) {
    return none;
  }
  const count = countHandMadeControls(source);
  const entry = Object.hasOwn(baseline, rel) ? baseline[rel] : undefined;
  const allowed = entry && Number.isInteger(entry.count) ? entry.count : 0;
  if (count > allowed) {
    return {
      violations: [
        `[hand-made-control] ${rel} -> ${count} hand-made control(s) (native <button>/<input>/<select>/<textarea> or a widget role), baseline ${allowed}. Reuse the sibling control (Mantine Button/ActionIcon, src/ui MuteButton/SoloButton/ScrubNumber) or ask the human to approve a new control. Never add a baseline entry yourself (W-155)`,
      ],
      warnings: [],
    };
  }
  if (count < allowed) {
    return {
      violations: [],
      warnings: [
        `NOTICE [hand-made-control] ${rel} -> ${count} control(s), baseline ${allowed}: lower the count in scripts/ui-controls-baseline.json (needs the human's yes, W-155)`,
      ],
    };
  }
  return none;
}
