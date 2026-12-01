import { useCallback } from 'react';
import { createPersistedStore } from '../../lib/core';
import { useStore } from '../../lib/core/react';
import { applyUiFont, DEFAULT_UI_FONT, isUiFontId, type UiFontId } from '../../theme/uiFonts';
import { useGatedStore } from './PanelParkGate';

/**
 * Per-viewer developer options. They live under a key outside the workbench prefix
 * (`hrifa.composition-workbench.`), so a saved project never captures them, and they are never
 * recorded in history.
 */
export const DEVELOPER_OPTIONS_KEY = 'hrifa.developer-options.v1';

export interface DeveloperOptions {
  /** Whether opening a project also replaces transport and sounds (tempo, metronome, voices). */
  openIncludesSettings: boolean;
  /** Whether opening a project also replaces the workspace/panel screen layout. */
  openIncludesLayout: boolean;
  /**
   * Where the Chords tool shows the clicked note's name on the roll: on the anchor note itself
   * (the default) or beside it, to the right.
   */
  chordAnchorLabel: 'on-note' | 'side';
  /**
   * What sounds the Chords tool's audition: a plain click on a chord, inversion or spread (the
   * default), or only Ctrl+click (Cmd+click on macOS). Hover never sounds in either mode.
   */
  chordPreviewGate: 'click' | 'ctrl-click';
  /** Active self-hosted hinted UI font family for live visual comparison. */
  uiFont: UiFontId;
}

const defaults: DeveloperOptions = {
  openIncludesSettings: true,
  openIncludesLayout: false,
  chordAnchorLabel: 'on-note',
  chordPreviewGate: 'click',
  uiFont: DEFAULT_UI_FONT,
};

function sanitizeDeveloperOptions(raw: unknown): DeveloperOptions {
  if (typeof raw !== 'object' || raw === null) {
    return defaults;
  }
  const parsed = raw as Record<string, unknown>;
  return {
    openIncludesSettings:
      typeof parsed.openIncludesSettings === 'boolean'
        ? parsed.openIncludesSettings
        : defaults.openIncludesSettings,
    openIncludesLayout:
      typeof parsed.openIncludesLayout === 'boolean'
        ? parsed.openIncludesLayout
        : defaults.openIncludesLayout,
    chordAnchorLabel: parsed.chordAnchorLabel === 'side' ? 'side' : 'on-note',
    chordPreviewGate: parsed.chordPreviewGate === 'ctrl-click' ? 'ctrl-click' : 'click',
    uiFont: isUiFontId(parsed.uiFont) ? parsed.uiFont : defaults.uiFont,
  };
}

const developerOptionsStore = createPersistedStore<DeveloperOptions>({
  key: DEVELOPER_OPTIONS_KEY,
  defaultValue: defaults,
  parse: sanitizeDeveloperOptions,
});

// Apply any persisted UI font preference immediately on load.
applyUiFont(developerOptionsStore.get().uiFont);

export function readDeveloperOptions(): DeveloperOptions {
  return developerOptionsStore.get();
}

export function writeDeveloperOptions(patch: Partial<DeveloperOptions>) {
  developerOptionsStore.set((prev) => {
    const next = sanitizeDeveloperOptions({ ...prev, ...patch });
    if (next.uiFont !== prev.uiFont) {
      applyUiFont(next.uiFont);
    }
    return next;
  });
}

/** The developer options, shared live between every component that uses them. */
export function useDeveloperOptions() {
  const options = useStore(useGatedStore(developerOptionsStore));
  const update = useCallback(
    (patch: Partial<DeveloperOptions>) => writeDeveloperOptions(patch),
    []
  );
  return [options, update] as const;
}
