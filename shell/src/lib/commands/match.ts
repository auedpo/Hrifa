import type { KeyChord, KeyEventLike } from './types';

export function matchesChord(event: KeyEventLike, chord: KeyChord): boolean {
  if (chord.code !== undefined && event.code !== chord.code) {
    return false;
  }
  if (chord.key !== undefined && event.key.toLowerCase() !== chord.key.toLowerCase()) {
    return false;
  }

  if (chord.mod === true) {
    if (!(event.ctrlKey || event.metaKey)) {
      return false;
    }
  } else if (chord.ctrl === undefined && chord.meta === undefined) {
    if (event.ctrlKey || event.metaKey) {
      return false;
    }
  }

  if (chord.ctrl !== undefined && event.ctrlKey !== chord.ctrl) {
    return false;
  }
  if (chord.meta !== undefined && event.metaKey !== chord.meta) {
    return false;
  }
  if (event.altKey !== (chord.alt ?? false)) {
    return false;
  }
  if (event.shiftKey !== (chord.shift ?? false)) {
    return false;
  }
  return true;
}

function keyLabel(chord: KeyChord): string {
  if (chord.code === 'Space' || chord.key === ' ') {
    return 'Space';
  }
  if (chord.key === 'Escape') {
    return 'Esc';
  }
  if (chord.key !== undefined) {
    return chord.key.length === 1 ? chord.key.toUpperCase() : chord.key;
  }
  return chord.code ?? '';
}

export function formatChord(chord: KeyChord, mac = false): string {
  const parts: string[] = [];
  if (chord.mod === true) {
    parts.push(mac ? '⌘' : 'Ctrl');
  } else {
    if (chord.ctrl === true) {
      parts.push(mac ? '⌃' : 'Ctrl');
    }
    if (chord.meta === true) {
      parts.push(mac ? '⌘' : 'Meta');
    }
  }
  if (chord.alt === true) {
    parts.push(mac ? '⌥' : 'Alt');
  }
  if (chord.shift === true) {
    parts.push(mac ? '⇧' : 'Shift');
  }
  const main = keyLabel(chord);
  if (main) {
    parts.push(main);
  }
  return mac ? parts.join('') : parts.join('+');
}
