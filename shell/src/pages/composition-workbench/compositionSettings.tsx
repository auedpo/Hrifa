import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { useStoreSelector } from '../../lib/core/react';
import { createStore, type ReadonlyStore } from '../../lib/core/store';
import {
  isNotationId,
  isNotationRoot,
  type NotationId,
  type NotationRoot,
} from '../../lib/pitch-output/notation';
import {
  makePitchSet,
  PITCH_SET_PRESETS,
  presetPitchSet,
  type PitchSet,
  type PitchSetPreset,
} from './chordInput/pitchSet';
import { recordChange, registerHistoryApplier } from './history';
import { useGatedStore } from './PanelParkGate';
import { isReloading } from './reloading';
import { defaultSoundSettings, sanitizeSoundSettings, type SoundSettings } from './sounds';
import {
  defaultTransportSettings,
  isValidMeter,
  isValidSubdivision,
  MAX_TEMPO,
  MIN_TEMPO,
  transportPulseOptions,
  type TransportSettings,
} from './transport';

// Global, workbench-wide settings — as opposed to per-node state (which lives in each
// node's own usePersistentState calls) or per-route treatments (routeTreatments.ts). A
// setting belongs here when several unrelated nodes need to agree on it without wiring it
// through every connection between them (EDO is the first case: Scale Construction, Scale
// Evolution, Pitch List, Arithmetic, and route treatments all need the same answer to "how many
// steps per octave").
//
// Adding a new setting touches exactly three things: a field on this interface, a default in
// defaultCompositionSettings, and one line in sanitizeCompositionSettings — plus a control in
// CompositionSettingsPanel.tsx. Nothing about the context, provider, or storage changes.
export interface CompositionSettings {
  // Steps per octave for pitch-CLASS material (Scale Construction, Scale Evolution, Pitch
  // List's "pitch classes" format, Arithmetic's pitchClass branch, and pitch route treatments'
  // pitch-class transpose/invert/voice-as-pitch step). Concrete MIDI/note-name pitch input and
  // display stay fixed at 12-EDO regardless of this setting — that's real MIDI, not abstract
  // pitch-class material, and has no other meaning to redefine.
  edo: number;
  // Tempo, meter, pulse length, metronome and count-in — the DAW-style transport in the header.
  // Every rhythm preview follows it, so rhythms sound at the same speed in every node and line
  // up with one shared beat. See transport.ts.
  transport: TransportSettings;
  // Primary/secondary/tertiary preview voices for rhythm and for the metronome. See sounds.ts.
  sounds: SoundSettings;
  // The note editor colours each note by its scale degree (from C, repeating every octave) instead
  // of one colour for all. Off by default. See scaleDegreeColor.ts.
  colorByScaleDegree: boolean;
  // The project's pitch set ("key") that chord input offers chords from. Always for `edo`.
  pitchSet: ProjectPitchSet;
  // Active note/pitch notation system for the project (viewer preferences can override locally).
  notation: NotationId;
  // Reference letter representing 1/1 (0c) in display notation.
  notationRoot: NotationRoot;
  // REAPER-style Solo in Front: Alt+click Solo dims non-soloed tracks instead of muting them.
  soloInFront: boolean;
  // Attenuation applied to non-soloed tracks when Solo in Front is active (dB, default -18).
  soloInFrontDimDb: number;
}

/**
 * The stored pitch set: the PitchSet (edo + absolute pcs) plus the preset and tonic that last
 * filled it, so the settings control can show them. `pcs` is authoritative: toggling a pitch
 * edits it and leaves preset and tonic as the last shortcut used.
 */
export interface ProjectPitchSet extends PitchSet {
  preset: PitchSetPreset;
  tonic: number;
}

/** Major (tonic C) at 12-EDO, chromatic at every other EDO (human decision 2026-11-13). */
export function defaultProjectPitchSet(edo: number): ProjectPitchSet {
  const preset: PitchSetPreset = edo === 12 ? 'major' : 'chromatic';
  return { ...presetPitchSet(preset, 0, edo), preset, tonic: 0 };
}

/**
 * Fill the set from a preset and tonic (the settings control's shortcut). Outside 12-EDO only
 * chromatic is defined, so the stored preset and tonic say chromatic and 0 rather than the
 * requested preset the pitches no longer follow.
 */
export function projectPitchSetFromPreset(
  preset: PitchSetPreset,
  tonic: number,
  edo: number
): ProjectPitchSet {
  if (edo !== 12 && preset !== 'chromatic') {
    return projectPitchSetFromPreset('chromatic', 0, edo);
  }
  return { ...presetPitchSet(preset, tonic, edo), preset, tonic };
}

function sanitizePitchSet(raw: unknown, edo: number): ProjectPitchSet {
  const c = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : undefined;
  const inRange = (n: unknown): n is number =>
    typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < edo;
  if (
    !c ||
    c.edo !== edo ||
    !Array.isArray(c.pcs) ||
    !c.pcs.every(inRange) ||
    !PITCH_SET_PRESETS.includes(c.preset as PitchSetPreset) ||
    !inRange(c.tonic)
  ) {
    return defaultProjectPitchSet(edo);
  }
  return {
    ...makePitchSet(edo, c.pcs as number[]),
    preset: c.preset as PitchSetPreset,
    tonic: c.tonic,
  };
}

export const defaultCompositionSettings: CompositionSettings = {
  edo: 12,
  transport: defaultTransportSettings,
  sounds: defaultSoundSettings,
  colorByScaleDegree: false,
  pitchSet: defaultProjectPitchSet(12),
  notation: 'default',
  notationRoot: 'C',
  soloInFront: false,
  soloInFrontDimDb: -18,
};

// Each field is read and validated independently, then merged over the defaults. A stored blob
// from before a field existed just gets that field's default rather than failing validation and
// discarding the whole object; one field failing validation doesn't take the rest down with it.
function sanitizeCompositionSettings(raw: unknown): CompositionSettings {
  const candidate = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const edo =
    typeof candidate.edo === 'number' && Number.isInteger(candidate.edo) && candidate.edo >= 1
      ? candidate.edo
      : defaultCompositionSettings.edo;
  return {
    edo,
    transport: sanitizeTransport(candidate.transport),
    sounds: sanitizeSoundSettings(candidate.sounds),
    colorByScaleDegree: candidate.colorByScaleDegree === true,
    // An EDO change leaves the old set's edo mismatched, so it resets to the new EDO's default.
    pitchSet: sanitizePitchSet(candidate.pitchSet, edo),
    notation: isNotationId(candidate.notation)
      ? candidate.notation
      : defaultCompositionSettings.notation,
    notationRoot: isNotationRoot(candidate.notationRoot)
      ? candidate.notationRoot
      : defaultCompositionSettings.notationRoot,
    soloInFront: candidate.soloInFront === true,
    soloInFrontDimDb:
      typeof candidate.soloInFrontDimDb === 'number' && Number.isFinite(candidate.soloInFrontDimDb)
        ? Math.max(-48, Math.min(0, candidate.soloInFrontDimDb))
        : defaultCompositionSettings.soloInFrontDimDb,
  };
}

/** Structural equality of plain settings data (numbers, strings, booleans, arrays, plain objects). */
function sameSettingsData(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) {
    return true;
  }
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) {
    return false;
  }
  if (Array.isArray(a) !== Array.isArray(b)) {
    return false;
  }
  const keysA = Object.keys(a);
  const recordA = a as Record<string, unknown>;
  const recordB = b as Record<string, unknown>;
  return (
    keysA.length === Object.keys(b).length &&
    keysA.every((key) => Object.hasOwn(b, key) && sameSettingsData(recordA[key], recordB[key]))
  );
}

/**
 * The next settings, but every field whose value did not change keeps the previous object (the transport,
 * the sounds, the pitch set), and the whole previous object when nothing changed. A write that touches one
 * field therefore leaves every other sub-object's identity alone, so a reader (or the scene evaluator)
 * that compares by identity sees only what really changed.
 */
export function keepSettingsIdentity(
  previous: CompositionSettings,
  next: CompositionSettings
): CompositionSettings {
  const kept: Record<string, unknown> = { ...next };
  let changed = false;
  for (const key of Object.keys(next) as (keyof CompositionSettings)[]) {
    if (sameSettingsData(previous[key], next[key])) {
      kept[key] = previous[key];
    } else {
      changed = true;
    }
  }
  return changed ? (kept as unknown as CompositionSettings) : previous;
}

function sanitizeTransport(raw: unknown): TransportSettings {
  const candidate = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const fallback = defaultTransportSettings;
  const tempo =
    typeof candidate.tempo === 'number' && Number.isFinite(candidate.tempo)
      ? Math.min(MAX_TEMPO, Math.max(MIN_TEMPO, candidate.tempo))
      : fallback.tempo;
  const volume =
    typeof candidate.metronomeVolume === 'number' && Number.isFinite(candidate.metronomeVolume)
      ? Math.min(100, Math.max(0, candidate.metronomeVolume))
      : fallback.metronomeVolume;
  return {
    tempo,
    meter: isValidMeter(candidate.meter) ? candidate.meter : fallback.meter,
    subdivision: isValidSubdivision(candidate.subdivision) ? candidate.subdivision : null,
    pulse: transportPulseOptions.some((option) => option.value === candidate.pulse)
      ? (candidate.pulse as string)
      : fallback.pulse,
    metronome: typeof candidate.metronome === 'boolean' ? candidate.metronome : fallback.metronome,
    metronomeVolume: volume,
    countIn: typeof candidate.countIn === 'boolean' ? candidate.countIn : fallback.countIn,
  };
}

export const STORAGE_KEY = 'hrifa.composition-workbench.settings.v1';

/**
 * History key for the settings. Virtual: it is never written to storage, which keeps holding the
 * whole settings object. Every persisted setting (EDO, tempo, meter, pulse, metronome, count-in,
 * metronome volume, voices, pitch set) is a user choice, so the step holds the whole object.
 */
const SETTINGS_HISTORY_KEY = `${STORAGE_KEY}#settings`;

function readStoredSettings(): CompositionSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? sanitizeCompositionSettings(JSON.parse(raw)) : defaultCompositionSettings;
  } catch {
    return defaultCompositionSettings;
  }
}

interface CompositionSettingsActions {
  updateSettings(patch: Partial<CompositionSettings>): void;
  updateTransport(patch: Partial<TransportSettings>): void;
}

interface CompositionSettingsContextValue extends CompositionSettingsActions {
  settings: CompositionSettings;
}

/** The writers only. Stable for the provider's life, so a reader of it never redraws on a settings change. */
const CompositionSettingsActionsContext = createContext<CompositionSettingsActions | null>(null);
const emptySettingsStore: ReadonlyStore<CompositionSettings> = createStore(
  defaultCompositionSettings
);

const CompositionSettingsStoreContext = createContext<ReadonlyStore<CompositionSettings> | null>(
  null
);

/**
 * The settings store itself, for a derived store (the scene evaluation) that must read the settings
 * synchronously and never from a render. Throws outside a provider, like `useCompositionSettings`.
 */
export function useCompositionSettingsStore(): ReadonlyStore<CompositionSettings> {
  const store = useContext(CompositionSettingsStoreContext);
  if (!store) {
    throw new Error(
      'useCompositionSettingsStore must be used within a CompositionSettingsProvider.'
    );
  }
  return store;
}

export function CompositionSettingsProvider({ children }: { children: ReactNode }) {
  // The store is the single source of truth: every change (update, undo or redo) writes it at once,
  // and this provider's `settings` derives from it, so no reader sees an older value in any commit.
  const [store] = useState(() => createStore<CompositionSettings>(() => readStoredSettings()));

  // The provider does not read the settings in a render, so a settings write redraws no child through it:
  // each reader subscribes to the store itself (and a parked panel's reader is held back by its gate).
  useEffect(() => {
    const save = (settings: CompositionSettings) => {
      if (isReloading()) {
        return;
      }
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
      } catch {
        // Settings remain usable in memory for this session when persistence is unavailable.
      }
    };
    save(store.get());
    return store.subscribeReact(() => save(store.get()));
  }, [store]);

  // Settings live outside usePersistentState, so they record through the shared history here.
  // Reading the store (not render state) lets several updates in one event build on each other.
  const commit = useCallback(
    (compute: (current: CompositionSettings) => CompositionSettings) => {
      const previous = store.get();
      const next = keepSettingsIdentity(previous, compute(previous));
      store.set(next);
      recordChange({
        key: SETTINGS_HISTORY_KEY,
        previous: JSON.stringify(previous),
        next: JSON.stringify(next),
        virtual: true,
      });
    },
    [store]
  );

  // Undo and redo write their target back through here.
  useEffect(
    () =>
      registerHistoryApplier(SETTINGS_HISTORY_KEY, (raw) => {
        try {
          const restored = sanitizeCompositionSettings(JSON.parse(raw));
          store.set((current) => keepSettingsIdentity(current, restored));
          return true;
        } catch {
          return false;
        }
      }),
    [store]
  );

  const updateSettings = useCallback(
    (patch: Partial<CompositionSettings>) =>
      commit((current) => sanitizeCompositionSettings({ ...current, ...patch })),
    [commit]
  );

  const updateTransport = useCallback(
    (patch: Partial<TransportSettings>) =>
      commit((current) =>
        sanitizeCompositionSettings({ ...current, transport: { ...current.transport, ...patch } })
      ),
    [commit]
  );

  const actions = useMemo(
    () => ({ updateSettings, updateTransport }),
    [updateSettings, updateTransport]
  );

  return (
    <CompositionSettingsStoreContext.Provider value={store}>
      <CompositionSettingsActionsContext.Provider value={actions}>
        {children}
      </CompositionSettingsActionsContext.Provider>
    </CompositionSettingsStoreContext.Provider>
  );
}

/** The writers (`updateSettings`, `updateTransport`): stable, never redraws the caller. */
export function useCompositionSettingsActions(): CompositionSettingsActions {
  const actions = useContext(CompositionSettingsActionsContext);
  if (!actions) {
    throw new Error(
      'useCompositionSettingsActions must be used within a CompositionSettingsProvider.'
    );
  }
  return actions;
}

/** The writers when inside a provider, or null for isolated views. */
export function useOptionalCompositionSettingsActions(): CompositionSettingsActions | null {
  return useContext(CompositionSettingsActionsContext);
}

/**
 * One slice of the settings, read through the park gate: the reader redraws only when the slice changes
 * (`Object.is` unless `isEqual` is given) and not at all while its panel is parked. Select a field or an
 * identity-kept sub-object (`transport`, `sounds`, `pitchSet`), never a fresh object.
 */
export function useCompositionSettingsSelector<S>(
  selector: (settings: CompositionSettings) => S,
  isEqual?: (prev: S, next: S) => boolean
): S {
  const store = useGatedStore(useContext(CompositionSettingsStoreContext) ?? emptySettingsStore);
  return useStoreSelector(store, selector, isEqual);
}

const selectSoloInFront = (settings: CompositionSettings) => settings.soloInFront;
const selectNever = () => false;
const selectMeter = (settings: CompositionSettings) => settings.transport.meter;

/** Solo in front, for the mixer-style panels (gated). */
export function useSoloInFront(): boolean {
  return useCompositionSettingsSelector(selectSoloInFront);
}

/** The settings the Arranger draws (the meter; Solo in front only while a Solo is pressed), gated. The tempo is not drawn: the playhead reads it when playback starts. */
export function useArrangerSettings(anySoloPressed: boolean) {
  const meter = useCompositionSettingsSelector(selectMeter);
  const soloInFront = useSoloInFrontWhen(anySoloPressed);
  const soloInFrontNow = useSoloInFrontNow();
  return { meter, soloInFront, soloInFrontNow };
}

/**
 * Solo in front as a pressed Solo button draws it (`data-solo-in-front`, styled only while pressed): it is read only
 * while a Solo is pressed in the reader (`anySoloPressed`); otherwise the reader subscribes to nothing and never redraws for it.
 */
export function useSoloInFrontWhen(anySoloPressed: boolean): boolean {
  return useCompositionSettingsSelector(anySoloPressed ? selectSoloInFront : selectNever);
}

/** Solo in front as it is at the moment of the call, for a click handler (never a subscription). */
export function useSoloInFrontNow(): () => boolean {
  const store = useContext(CompositionSettingsStoreContext) ?? emptySettingsStore;
  return useCallback(() => store.get().soloInFront, [store]);
}

const identitySettings = (settings: CompositionSettings) => settings;

function useSettingsContextValue(): CompositionSettingsContextValue | null {
  const present = useContext(CompositionSettingsStoreContext) !== null;
  const actions = useContext(CompositionSettingsActionsContext);
  const settings = useCompositionSettingsSelector(identitySettings);
  return useMemo(
    () => (present && actions ? { settings, ...actions } : null),
    [present, settings, actions]
  );
}

/** All the settings plus the writers. Memoized on the settings; held back while the enclosing panel is parked. Prefer the selector. */
export function useCompositionSettings() {
  const value = useSettingsContextValue();
  if (!value) {
    throw new Error('useCompositionSettings must be used within a CompositionSettingsProvider.');
  }
  return value;
}

/** Whether a settings provider is above (never redraws on a settings change). */
export function useHasCompositionSettings(): boolean {
  return useContext(CompositionSettingsStoreContext) !== null;
}

/** The composition settings when inside a provider, or null for isolated views. */
export function useOptionalCompositionSettings() {
  return useSettingsContextValue();
}
