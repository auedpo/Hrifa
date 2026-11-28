import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from 'react';
import type { PianoRollGhostNote, PianoRollNote } from '../../../components/PianoRoll';
import { listen, Terminator } from '../../../lib/core';
import type { Note as HarmonicNote } from '../../../lib/harmonic-field';
import type { Pitch } from '../../../lib/pitch-output/pitch';
import { isTyping } from '../inputScope';
import type { DataPacket } from '../model';
import type { NoteEditorPreferences } from '../noteEditorPreferences';
import { addNote, newNoteItemId, type NewNoteInput } from '../notesEdits';
import type { NoteSelection } from '../noteSelection';
import {
  RADIAL_DEADZONE_PX,
  computeRadialGeometry,
  computeUnfoldedLanding,
  formatAnchorPitch,
  hitTestRadialOffset,
  jumpPrimeRing,
  parseRadialTypedInput,
  placeRadialMenuBesideNote,
  ringGroupsFor,
  type RadialNoteBox,
  type RadialViewport,
} from '../radialRatioModel';
import { DEFAULT_RADIAL_VIEWPORT, type RadialSessionState } from './notesEditorController';

export interface UseRadialRatioSessionArgs {
  dataBlockId: string;
  isRhythmMode: boolean;
  hasTuningRows: boolean;
  tool: string;
  picking: boolean;
  notes: PianoRollNote[];
  preferences: NoteEditorPreferences;
  rollAreaRef: RefObject<HTMLDivElement | null>;
  setToolState: (next: string) => void;
  updatePreferences: (patch: Partial<NoteEditorPreferences>) => void;
  commit: (
    edit: (current: DataPacket) => DataPacket,
    after?: (next: DataPacket) => NoteSelection,
    lineage?: ReadonlyMap<string, string>
  ) => unknown;
}

export function useRadialRatioSession({
  dataBlockId,
  isRhythmMode,
  hasTuningRows,
  tool,
  picking,
  notes,
  preferences,
  rollAreaRef,
  setToolState,
  updatePreferences,
  commit,
}: UseRadialRatioSessionArgs) {
  const [radialSession, setRadialSession] = useState<RadialSessionState | null>(null);
  const [radialAltHeld, setRadialAltHeld] = useState(false);
  const lastRadialRingStartRef = useRef(0);
  const rHeldRef = useRef(false);

  const clearRadialSession = useCallback(() => {
    setRadialSession(null);
    setRadialAltHeld(false);
  }, []);

  // Close the radial ratio menu and leave the Ratio tool if the editor switches to Rhythm mode or its anchor note disappears.
  useEffect(() => {
    if (!isRhythmMode) {
      return;
    }
    setRadialSession(null);
    setRadialAltHeld(false);
    if (tool === 'ratio') {
      setToolState('pointer');
    }
  }, [isRhythmMode, tool, setToolState]);

  useEffect(() => {
    if (!radialSession) {
      return;
    }
    if (!notes.some((entry) => entry.id === radialSession.noteId)) {
      setRadialSession(null);
      setRadialAltHeld(false);
    }
  }, [notes, radialSession]);

  // Track R hold for R+pointerdown opening in Pitch mode.
  useEffect(() => {
    if (isRhythmMode) {
      rHeldRef.current = false;
      return undefined;
    }
    const life = new Terminator();
    life.ownAll(
      listen(window, 'keydown', (event) => {
        const keyboardEvent = event as KeyboardEvent;
        if (
          isTyping(keyboardEvent.target) ||
          keyboardEvent.ctrlKey ||
          keyboardEvent.metaKey ||
          keyboardEvent.altKey
        ) {
          return;
        }
        if (keyboardEvent.key === 'r' || keyboardEvent.key === 'R') {
          rHeldRef.current = true;
        }
      }),
      listen(window, 'keyup', (event) => {
        const keyboardEvent = event as KeyboardEvent;
        if (keyboardEvent.key === 'r' || keyboardEvent.key === 'R') {
          rHeldRef.current = false;
        }
      }),
      listen(window, 'blur', () => {
        rHeldRef.current = false;
      })
    );
    return () => life.terminate();
  }, [isRhythmMode]);

  const radialEffectiveDir: 'above' | 'below' = radialSession
    ? radialAltHeld
      ? radialSession.baseDir === 'above'
        ? 'below'
        : 'above'
      : radialSession.baseDir
    : 'above';

  const commitRadialStep = useCallback(
    (anchor: RadialSessionState, step: HarmonicNote, keepOpen: boolean) => {
      const dir: 'above' | 'below' = radialAltHeld
        ? anchor.baseDir === 'above'
          ? 'below'
          : 'above'
        : anchor.baseDir;
      const landing = computeUnfoldedLanding(anchor.anchorPitch, step, dir);
      const id = newNoteItemId(dataBlockId);
      const nextNote: NewNoteInput = {
        start: anchor.start,
        duration: anchor.duration,
        pitchMidicents: landing.pitchMidicents,
        pitch: landing.pitch,
        velocity: anchor.velocity,
      };
      commit((current) => addNote(current, nextNote, id, anchor.velocity));
      if (!keepOpen) {
        setRadialSession(null);
        setRadialAltHeld(false);
      }
    },
    [commit, dataBlockId, radialAltHeld]
  );

  const radialOpen = radialSession !== null;
  const radialSessionRef = useRef(radialSession);
  radialSessionRef.current = radialSession;
  const commitRadialRef = useRef(commitRadialStep);
  commitRadialRef.current = commitRadialStep;

  // Capture Esc, Alt Above/Below flip, and 2/3 odd-limit stepping while the radial ratio menu is open.
  useEffect(() => {
    if (!radialOpen) {
      setRadialAltHeld(false);
      return undefined;
    }
    const life = new Terminator();
    life.ownAll(
      listen(
        window,
        'keydown',
        (event) => {
          const keyboardEvent = event as KeyboardEvent;
          if (keyboardEvent.key === 'Alt') {
            keyboardEvent.preventDefault();
            setRadialAltHeld(true);
            return;
          }
          if (keyboardEvent.key === 'Escape') {
            keyboardEvent.preventDefault();
            keyboardEvent.stopPropagation();
            setRadialSession(null);
            setRadialAltHeld(false);
            return;
          }
          if (
            isTyping(keyboardEvent.target) ||
            keyboardEvent.ctrlKey ||
            keyboardEvent.metaKey ||
            keyboardEvent.altKey
          ) {
            return;
          }
          if (keyboardEvent.code === 'Digit2' || keyboardEvent.code === 'Digit3') {
            keyboardEvent.preventDefault();
            keyboardEvent.stopPropagation();
            const dir = keyboardEvent.code === 'Digit3' ? 1 : -1;
            setRadialSession((prev) => {
              if (!prev) {
                return null;
              }
              const nextRingStart = keyboardEvent.shiftKey
                ? jumpPrimeRing(prev.ringStart, dir)
                : Math.max(0, prev.ringStart + dir);
              lastRadialRingStartRef.current = nextRingStart;
              return {
                ...prev,
                ringStart: nextRingStart,
                hover: null,
              };
            });
          }
        },
        true
      ),
      listen(
        window,
        'keyup',
        (event) => {
          const keyboardEvent = event as KeyboardEvent;
          if (keyboardEvent.key === 'Alt') {
            keyboardEvent.preventDefault();
            setRadialAltHeld(false);
          }
        },
        true
      ),
      listen(window, 'blur', () => setRadialAltHeld(false))
    );
    return () => life.terminate();
  }, [radialOpen]);

  // Offset flick pointermove / pointerup while dragging from an anchor note press.
  const radialFlicking = Boolean(radialSession?.flicking);
  useEffect(() => {
    if (!radialFlicking) {
      return undefined;
    }
    const life = new Terminator();
    life.ownAll(
      listen(window, 'pointermove', (event) => {
        const pointerEvent = event as PointerEvent;
        const current = radialSessionRef.current;
        if (!current || !current.flicking) {
          return;
        }
        const dx = pointerEvent.clientX - current.anchorClientX;
        const dy = pointerEvent.clientY - current.anchorClientY;
        const geo = computeRadialGeometry(current.viewport);
        const groups = ringGroupsFor(current.ringStart, geo.ringCount);
        const hit = hitTestRadialOffset(dx, dy, geo.bands, groups, geo.scale, RADIAL_DEADZONE_PX);
        setRadialSession((prev) =>
          prev
            ? {
                ...prev,
                flickOffset: { dx, dy },
                hover: hit,
              }
            : null
        );
      }),
      listen(window, 'pointerup', (event) => {
        const pointerEvent = event as PointerEvent;
        const current = radialSessionRef.current;
        if (!current || !current.flicking) {
          return;
        }
        const dx = pointerEvent.clientX - current.anchorClientX;
        const dy = pointerEvent.clientY - current.anchorClientY;
        const dist = Math.hypot(dx, dy);
        if (dist <= RADIAL_DEADZONE_PX) {
          setRadialSession((prev) =>
            prev ? { ...prev, pinned: true, flicking: false, flickOffset: null, hover: null } : null
          );
          return;
        }
        const geo = computeRadialGeometry(current.viewport);
        const groups = ringGroupsFor(current.ringStart, geo.ringCount);
        const hit = hitTestRadialOffset(dx, dy, geo.bands, groups, geo.scale, RADIAL_DEADZONE_PX);
        if (hit) {
          commitRadialRef.current(current, hit.ratio.note, false);
        } else {
          setRadialSession(null);
        }
      })
    );
    return () => life.terminate();
  }, [radialFlicking]);

  const radialPreview = useMemo(() => {
    if (!radialSession || isRhythmMode) {
      return null;
    }
    const parsedTyped = parseRadialTypedInput(radialSession.typedRaw);
    const activeStep =
      radialSession.hover?.ratio.note ?? (parsedTyped.status === 'ok' ? parsedTyped.note : null);
    if (!activeStep) {
      return null;
    }
    const stepLabel =
      radialSession.hover?.ratio.text ?? (parsedTyped.status === 'ok' ? parsedTyped.label : '');
    const landing = computeUnfoldedLanding(
      radialSession.anchorPitch,
      activeStep,
      radialEffectiveDir,
      { anchorAsUnison: preferences.radialAnchorAsUnison }
    );
    const anchorDisplay = preferences.radialAnchorAsUnison ? '1/1' : radialSession.anchorLabel;
    const ghost: PianoRollGhostNote = {
      pitchMidicents: landing.pitchMidicents,
      pitch: landing.pitch,
      start: radialSession.start,
      duration: radialSession.duration,
      variant: radialSession.pinned ? 'pinned' : 'hover',
      label: preferences.radialAnchorAsUnison ? landing.relativeLabel : landing.label,
      labelPlacement: 'side',
    };
    const readout = preferences.radialAnchorAsUnison
      ? `${stepLabel} ${radialEffectiveDir} 1/1 = ${landing.relativeLabel} (${landing.pitchMidicents.toFixed(1)} c · ${landing.monzoText})`
      : `${stepLabel} ${radialEffectiveDir} ${anchorDisplay} = ${landing.label} (${landing.pitchMidicents.toFixed(1)} c · ${landing.monzoText})`;
    return { ghosts: [ghost], readout };
  }, [radialSession, isRhythmMode, radialEffectiveDir, preferences.radialAnchorAsUnison]);

  function handleRadialPointerDownCapture(event: ReactPointerEvent<HTMLDivElement>): boolean {
    if (isRhythmMode || picking || event.button !== 0 || (tool !== 'ratio' && !rHeldRef.current)) {
      return false;
    }
    const targetEl = event.target as Element;
    if (targetEl.closest('[data-radial-menu]')) {
      return false;
    }
    const noteEl = targetEl.closest<HTMLElement>('[data-note-id]');
    const noteId = noteEl?.dataset.noteId;
    const clickedNote = noteId ? notes.find((entry) => entry.id === noteId) : undefined;
    if (!clickedNote || !noteEl) {
      return false;
    }
    event.preventDefault();
    event.stopPropagation();
    const areaRect = rollAreaRef.current?.getBoundingClientRect();
    const viewport: RadialViewport =
      areaRect && areaRect.width > 0 && areaRect.height > 0
        ? { width: areaRect.width, height: areaRect.height }
        : DEFAULT_RADIAL_VIEWPORT;
    const noteRect = noteEl.getBoundingClientRect();
    const anchorBox: RadialNoteBox =
      areaRect && areaRect.width > 0 && noteRect.width > 0
        ? {
            left: noteRect.left - areaRect.left,
            top: noteRect.top - areaRect.top,
            width: noteRect.width,
            height: noteRect.height,
          }
        : { left: 100, top: 200, width: 64, height: 18 };
    const anchorPitch: Pitch = clickedNote.pitch ?? {
      kind: 'cents',
      cents: clickedNote.pitchMidicents - 6000,
    };
    const anchorLabel = hasTuningRows ? clickedNote.label : formatAnchorPitch(anchorPitch);
    const geo = computeRadialGeometry(viewport);
    const placed = placeRadialMenuBesideNote(anchorBox, viewport, geo.outerR * geo.scale);
    setRadialSession((prev) => ({
      noteId: clickedNote.id,
      anchorPitch,
      anchorLabel,
      start: clickedNote.start,
      duration: clickedNote.duration,
      velocity: clickedNote.velocity,
      pinned: false,
      flicking: true,
      anchorClientX: event.clientX,
      anchorClientY: event.clientY,
      anchorBox,
      viewport,
      center: prev?.userMoved ? prev.center : placed,
      userMoved: prev?.userMoved ?? false,
      baseDir: prev?.baseDir ?? 'above',
      ringStart:
        prev?.ringStart ?? (preferences.radialKeepLimit ? lastRadialRingStartRef.current : 0),
      hover: null,
      flickOffset: { dx: 0, dy: 0 },
      typedRaw: prev?.typedRaw ?? '',
    }));
    return true;
  }

  return {
    radialSession,
    setRadialSession,
    radialEffectiveDir,
    radialPreview,
    lastRadialRingStartRef,
    clearRadialSession,
    commitRadialStep,
    updatePreferences,
    handleRadialPointerDownCapture,
  };
}
