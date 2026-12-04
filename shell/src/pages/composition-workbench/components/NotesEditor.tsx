import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { EditorAction } from '../../../components/EditorPalette';
import {
  formatGridLevel,
  gridLevel,
  PianoRoll,
  VelocityLane,
  VelocityLaneToggle,
  type PianoRollNewNote,
  type PianoRollRange,
  type VelocityRamp,
} from '../../../components/PianoRoll';
import { commandRouter, type KeyEventLike } from '../../../lib/commands';
import { listen } from '../../../lib/core';
import type { NotationId, NotationRoot } from '../../../lib/pitch-output/notation';
import { pitchFromMidicents, type Pitch } from '../../../lib/pitch-output/pitch';
import { useLiveAudition } from '../audio/liveAudition';
import { PREVIEW_BUS_ID } from '../audio/types';
import type {
  ChordCell,
  ChordClaim,
  ChordInsertRequest,
  ChordNoteHit,
  ChordTarget,
} from '../chordInput/chordSession';
import {
  ChordSessionProvider,
  useChordSession,
  useOptionalChordSession,
} from '../chordInput/ChordSessionProvider';
import { mergeChordInserts } from '../chordInput/placeChords';
import { useChordGhosts, useSelectionGhosts } from '../chordInput/useChordGhosts';
import { useCompositionSettingsSelector } from '../compositionSettings';
import { jsonEqual } from '../dataBlock';
import { DATA_BLOCK_SLOT, nextReveal, type RevealRequest } from '../dataBlockEditorSession';
import {
  DataBlockEditorSessionProvider,
  useDataBlockAttachment,
  useDataBlockEditorSession,
  useDataBlockSlot,
  useCommand,
  useOptionalDataBlockEditorSession,
} from '../DataBlockEditorSessionProvider';
import { PITCH_SET_TYPE_ID } from '../dataBlocks/types/pitchSet';
import { registerDataBlockEditor, type DataBlockEditorProps } from '../dataBlockTypes';
import { useDeskActions, useDeskSelector, useDeskStatus } from '../desk';
import { inInputScope, isTyping } from '../inputScope';
import { useInputScope } from '../InputScopeProvider';
import type { DataPacket } from '../model';
import { rationalToNumber } from '../musicalTime';
import { publishNoteEditor, withdrawNoteEditor, type PickPitchRequest } from '../noteEditorChannel';
import { GRID_OPTIONS, useNoteEditorPreferences } from '../noteEditorPreferences';
import {
  addNote,
  addNotes,
  changeVelocity,
  copyNotesOnRows,
  copyNotesOnRhythmRows,
  notesExtent,
  notesRollDuration,
  deleteNotes,
  mapMergedIds,
  moveNotes,
  moveNotesOnRows,
  moveNotesOnRhythmRows,
  copyNotes,
  type NewNoteInput,
  newNoteItemId,
  NOTE_EDIT_OPERATION,
  notesOverlapping,
  packetRollNotes,
  resizeNotes,
  resizeNotesStart,
  resolveSamePitchOverlaps,
  setVelocities,
  splitNote,
  timeMoveDelta,
  timeMoveResult,
  type TimeMoveOptions,
} from '../notesEdits';
import {
  clearTimeSelection,
  emptyNoteSelection,
  extendRange,
  followEdit,
  itemsBand,
  pruneSelection,
  selectIds,
  selectTime,
  type NoteSelection,
} from '../noteSelection';
import { freezeNotesProperties, readNotesProperties } from '../notesProperties';
import { jumpPrimeRing } from '../radialRatioModel';
import {
  buildRhythmRollRows,
  defaultEditorModeForPacket,
  parseRatioGrid,
  ratioGridSourceFor,
  withRhythmVoiceProvenance,
} from '../rhythmRollModel';
import { selectionKeyOf } from '../rotationSession';
import { scaleDegreeColor } from '../scaleDegreeColor';
import { useEditorPlayhead } from '../scene/useEditorPlayhead';
import { parseMeter } from '../transport';
import {
  LAB_TABS_STORAGE_KEY,
  buildTuningRollRows,
  formatTuningPitchLabel,
  readLabActiveField,
  type LabActiveFieldSnapshot,
} from '../tuningRows';
import {
  baseTools,
  currentSelection,
  gridSourceFor,
  MAX_BAND_MOVES,
  mergedSelection,
  NOTE_EDITOR_ID,
  NOTE_EDITOR_TIME_ZOOM,
  noteAtCell,
  openingView,
  pitchTools,
  VELOCITY_STEP,
  type ActiveRamp,
  type ActiveRotation,
  type BandMove,
  type SelectionState,
} from './notesEditorController';
import { NotesEditorHeader } from './NotesEditorHeader';
import { RadialRatioMenu } from './RadialRatioMenu';
import { useNotesEditorKeyboard } from './useNotesEditorKeyboard';
import { useNotesLoopBand } from './useNotesLoopBand';
import { useRadialRatioSession } from './useRadialRatioSession';
import classes from './NotesEditor.module.css';

export { gridSourceFor, NOTE_EDITOR_ID, NOTE_EDITOR_TIME_ZOOM, noteAtCell };

/**
 * Whether a press on `pressed` (the roll, ruler or lane element it landed in) starts moving the time
 * band's content: it is on the roll, inside the drawn band, with the Time tool, or the Pointer tool
 * on empty space (a note is its own press). Decided from the press x against the drawn band, so the
 * window origin of a huge data-block is already accounted for.
 */
function startsBandMove(pressed: Element, target: Element, clientX: number, tool: string): boolean {
  if (!pressed.hasAttribute('data-tool')) {
    // The lane: only the Time tool moves the band from here, and only from the track's own area
    // (the header sits left of the track and must not be tested against the scrolled band).
    if (tool !== 'time' || !target.closest('[data-tool]')) {
      return false;
    }
    const laneBand = pressed.querySelector<HTMLElement>('[data-testid="velocity-range"]');
    const content = laneBand?.parentElement;
    if (!laneBand || !content) {
      return false;
    }
    const at = clientX - content.getBoundingClientRect().left;
    const from = parseFloat(laneBand.style.left);
    return at >= from && at <= from + parseFloat(laneBand.style.width);
  }
  if (tool !== 'time' && tool !== 'pointer') {
    return false;
  }
  if (tool === 'pointer' && target.closest('[data-info]')) {
    return false;
  }
  const band = pressed.querySelector<HTMLElement>('[data-testid="roll-range"]');
  if (!band) {
    return false;
  }
  const x = clientX - pressed.getBoundingClientRect().left;
  const left = parseFloat(band.style.left);
  return x >= left && x <= left + parseFloat(band.style.width);
}

function NotesEditorBody({ dataBlock, onChordAnchor }: DataBlockEditorProps) {
  const { commitDataBlockEditById, latestDataBlockById } = useDeskActions();
  const { loading, locked } = useDeskStatus();
  const colorByScaleDegree = useCompositionSettingsSelector((c) => c.colorByScaleDegree);
  const edo = useCompositionSettingsSelector((c) => c.edo);
  const projectNotation = useCompositionSettingsSelector((c) => c.notation);
  const projectNotationRoot = useCompositionSettingsSelector((c) => c.notationRoot);
  const pitchSet = useCompositionSettingsSelector((c) => c.pitchSet);
  const settingsMeter = useCompositionSettingsSelector((c) => c.transport.meter);
  const { packet } = dataBlock.payload;
  // Transient view state: tool, selection (events and the time they occupy), zoom and scroll live in
  // this component only. They are never recorded in the history and never written to the packet.
  const dataBlockSession = useDataBlockEditorSession();
  const dataBlockId = dataBlock.id;
  useDataBlockAttachment(dataBlockSession, dataBlockId);
  const [view, setView] = useDataBlockSlot(
    dataBlockSession,
    dataBlockId,
    DATA_BLOCK_SLOT.view,
    () => openingView(packet)
  );
  // Default every new editor instance to the pointer (cursor) tool.
  const [tool, setToolState] = useDataBlockSlot<string>(
    dataBlockSession,
    dataBlockId,
    DATA_BLOCK_SLOT.tool,
    () => 'pointer'
  );
  // The tool to go back to when the picker's Stage strip closes it (that is leaving the Chords tool).
  const toolBeforeChords = useMemo(
    () => dataBlockSession.peek(dataBlockId, DATA_BLOCK_SLOT.toolBeforeChords, () => 'pointer'),
    [dataBlockSession, dataBlockId]
  );
  const [rampState, setRampState] = useDataBlockSlot<ActiveRamp | null>(
    dataBlockSession,
    dataBlockId,
    DATA_BLOCK_SLOT.ramp,
    () => null
  );
  // The pick-pitch mode the inspector's Invert / Make equal > Pitch put the editor in (the second part
  // of a two-part action). Editor-side only, like the selection: never in the packet or the history.
  const [pick, setPick] = useDataBlockSlot<PickPitchRequest | null>(
    dataBlockSession,
    dataBlockId,
    DATA_BLOCK_SLOT.pick,
    () => null
  );
  const [rotationState, setRotationState] = useDataBlockSlot<ActiveRotation | null>(
    dataBlockSession,
    dataBlockId,
    DATA_BLOCK_SLOT.rotation,
    () => null
  );
  const session = useChordSession();
  const clearRadialSessionRef = useRef<() => void>(() => undefined);
  // The chord session (page level, or private when no WorkbenchSessions is above): the anchor, the
  // picker's values, the hover cell and the W-20 keys live there. This editor is a HOST of it: it
  // claims it while this data-block is open (below) and reads the anchor, hover cell and ghosts.
  // Any tool change ends the ramp (it is a Paint-tool secondary selection) and a waiting pick.
  function setTool(next: string) {
    if (next === 'chords' && tool !== 'chords') {
      toolBeforeChords.current = tool;
    }
    setToolState(next);
    setRampState(null);
    setPick(null);
    if (next !== 'ratio') {
      clearRadialSessionRef.current();
    }
    session.leaveTool();
  }
  // Per-viewer: the remembered entry length and the grid. Neither is history or part of a project.
  const [preferences, updatePreferences] = useNoteEditorPreferences();
  const gridOption =
    GRID_OPTIONS.find((option) => option.id === preferences.grid) ?? GRID_OPTIONS[0];
  // The selection remembers the packet it was last computed against (`basis`). When the packet is
  // something else (an undo of a move, another tab's change), the range falls back to the time the
  // selected notes now occupy instead of showing a stale band.
  const [selectionState, setSelectionState] = useDataBlockSlot<SelectionState>(
    dataBlockSession,
    dataBlockId,
    DATA_BLOCK_SLOT.selection,
    () => ({
      selection: emptyNoteSelection,
      basis: packet,
      moves: [],
    })
  );
  const [notice, setNotice] = useState<string | null>(null);
  // Keyboard selection moves ask the roll to scroll the new note into view (token: once per press).
  const [reveal, setReveal] = useDataBlockSlot<RevealRequest | null>(
    dataBlockSession,
    dataBlockId,
    DATA_BLOCK_SLOT.reveal,
    () => null
  );
  const editorRoot = useRef<HTMLDivElement | null>(null);
  // Panel commands (design 7.3): the session routes a reveal (once per press; a repeat counts), a
  // clear of the chord anchor and a focus of the roll here.
  useCommand(dataBlockSession, 'reveal', (command) =>
    setReveal((current) => nextReveal(current, command.target))
  );
  useCommand(dataBlockSession, 'clearAnchor', () => session.closePicker());
  useCommand(dataBlockSession, 'focus', () => {
    editorRoot.current?.querySelector<HTMLElement>('[data-tool]')?.focus();
  });
  // The pointer tracker and the pointer-inside test are the input scope's (inputScope.ts), installed
  // by WorkbenchSessions or privately here when none is above.
  const inputScope = useInputScope();
  const selection = useMemo(
    () => currentSelection(selectionState, packet),
    [selectionState, packet]
  );
  // The latest selection, kept in step synchronously by every writer (commit, adopt, navigation), so
  // a key press under auto-repeat that lands before the next render never reads a stale one.
  const selectionRef = useRef(selection);
  selectionRef.current = selection;
  // Published for the page's read-only selection chain, which must show what this editor shows (the
  // pruned, derived selection), not the raw stored slot. `selection` is memoized, so this only fires
  // on a real change.
  useEffect(() => {
    dataBlockSession.write(
      dataBlockId,
      DATA_BLOCK_SLOT.shownSelection,
      () => emptyNoteSelection,
      selection
    );
  }, [dataBlockSession, dataBlockId, selection]);
  // What assistive technology hears when Alt+arrow moves the selection.
  const [announcement, setAnnouncement] = useDataBlockSlot(
    dataBlockSession,
    dataBlockId,
    DATA_BLOCK_SLOT.announcement,
    () => ''
  );

  const selectionKey = selection.ids.join('\u0000');
  // The ramp stays active until another edit (the packet's notes are no longer the ones it wrote), a
  // tool change, a selection change or Escape.
  const activeRamp = useMemo(
    () =>
      rampState &&
      tool === 'paint' &&
      rampState.selectionKey === selectionKey &&
      (rampState.items === packet.items || jsonEqual(rampState.items, packet.items))
        ? rampState.ramp
        : null,
    [rampState, tool, selectionKey, packet.items]
  );
  const rampActive = activeRamp !== null;
  const picking = pick !== null;
  const modalRouterRef = useRef({ inputScope, pick, setRampState, setPick });
  modalRouterRef.current = { inputScope, pick, setRampState, setPick };

  // While a velocity ramp or pitch pick waits, register modal bindings via commandRouter.
  useEffect(() => {
    if (!rampActive && !picking) {
      return undefined;
    }
    const detach = commandRouter.attach(window);
    const regs = commandRouter.registerAll([
      ...(rampActive
        ? [
            {
              id: 'notes-editor.ramp-escape',
              label: 'Cancel velocity ramp',
              scope: 'modal' as const,
              chords: [{ key: 'Escape' }],
              when: (event: KeyEventLike) => {
                const target = event.target as HTMLElement | null;
                return (
                  !isTyping(target) &&
                  (modalRouterRef.current.inputScope.pointerInside || inInputScope(target))
                );
              },
              run: () => {
                modalRouterRef.current.setRampState(null);
              },
            },
          ]
        : []),
      ...(picking
        ? [
            {
              id: 'notes-editor.pick-escape',
              label: 'Cancel pitch pick',
              scope: 'modal' as const,
              chords: [{ key: 'Escape' }],
              when: (event: KeyEventLike) => !isTyping(event.target as HTMLElement | null),
              run: () => {
                modalRouterRef.current.setPick(null);
              },
            },
            {
              id: 'notes-editor.pick-enter',
              label: 'Confirm default pitch pick',
              scope: 'modal' as const,
              chords: [{ key: 'Enter' }],
              when: (event: KeyEventLike) => {
                const target = event.target as HTMLElement | null;
                return (
                  !isTyping(target) &&
                  Boolean(modalRouterRef.current.pick?.onDefault) &&
                  inInputScope(target, true)
                );
              },
              run: () => {
                const applyDefault = modalRouterRef.current.pick?.onDefault;
                modalRouterRef.current.setPick(null);
                applyDefault?.();
              },
            },
          ]
        : []),
    ]);
    return () => {
      regs.terminate();
      detach.terminate();
    };
  }, [rampActive, picking]);

  // The rotation session is live while the notes and the selection are exactly what the last press
  // left; anything else (another edit, a selection change, an undo or redo) ends it for good.
  const currentSelectionKey = selectionKeyOf(selection);
  const rotation = useMemo(
    () =>
      rotationState &&
      rotationState.selectionKey === currentSelectionKey &&
      (rotationState.items === packet.items || jsonEqual(rotationState.items, packet.items))
        ? rotationState.core
        : null,
    [rotationState, currentSelectionKey, packet.items]
  );
  const rotationEnded = rotationState !== null && rotation === null;
  useEffect(() => {
    if (rotationEnded) {
      setRotationState(null);
    }
  }, [rotationEnded]);

  // One band at a time: the cyan time band for a time selection, otherwise the faint neutral band
  // over the span the selected notes occupy.
  const timeBand = selection.kind === 'time' ? selection.range : null;
  const notesBand = useMemo(() => itemsBand(selection), [selection]);

  // Functional, because one roll event can change the selection twice (a marquee sets the ids, then
  // widens the range).
  function setSelection(change: (current: NoteSelection) => NoteSelection) {
    const next = change(selectionRef.current);
    selectionRef.current = next;
    setSelectionState((state) => ({
      selection: next,
      basis: packet,
      moves: state.moves,
    }));
  }

  const [extraRhythmVoices, setExtraRhythmVoices] = useState(0);
  const [customRatioText, setCustomRatioText] = useState(preferences.ratioGrid ?? '');
  const rollAreaRef = useRef<HTMLDivElement | null>(null);
  const liveAudition = useLiveAudition(PREVIEW_BUS_ID);
  const smartDefaultMode = useMemo(() => defaultEditorModeForPacket(packet), [packet]);
  const editorMode = preferences.editorModeByBlockId[dataBlock.id] ?? smartDefaultMode;
  const isRhythmMode = editorMode === 'rhythm';
  const editorTools = isRhythmMode ? baseTools : pitchTools;

  // Optionally coloured by scale degree (a setting); otherwise the roll's single note color.
  const activeNotation: NotationId = preferences.notationOverride ?? projectNotation;
  const activeNotationRoot: NotationRoot = preferences.notationRootOverride ?? projectNotationRoot;
  const [labField, setLabField] = useState<LabActiveFieldSnapshot | null>(() =>
    readLabActiveField()
  );
  useEffect(() => {
    setLabField(readLabActiveField());
    const sub = listen(window, 'storage', (event) => {
      const storageEvent = event as StorageEvent;
      if (storageEvent.key === null || storageEvent.key === LAB_TABS_STORAGE_KEY) {
        setLabField(readLabActiveField());
      }
    });
    return () => sub.terminate();
  }, [preferences.tuningRowSource]);
  // The linked pitch set only (the one picked, else the first on the desk): this editor redraws when
  // that block changes, not for any other desk edit. The header's picker reads the list while open.
  const tuningDeskBlockId = preferences.tuningDeskBlockId;
  const selectedDeskPitchSet = useDeskSelector((snapshot) => {
    const pitchSets = snapshot.dataBlocks.filter((block) => block.typeId === PITCH_SET_TYPE_ID);
    return pitchSets.find((block) => block.id === tuningDeskBlockId) ?? pitchSets[0] ?? null;
  });
  const tuning = useMemo(
    () =>
      buildTuningRollRows({
        source: preferences.tuningRowSource,
        folded: preferences.tuningFolded,
        unfoldedRatioLabels: preferences.unfoldedRatioLabels,
        notation: activeNotation,
        notationRoot: activeNotationRoot,
        projectEdo: edo,
        projectPitchSetPcs: pitchSet.pcs,
        labField,
        deskPitchSetBlock: selectedDeskPitchSet
          ? {
              id: selectedDeskPitchSet.id,
              name: selectedDeskPitchSet.name,
              packet: selectedDeskPitchSet.payload.packet,
            }
          : null,
      }),
    [
      preferences.tuningRowSource,
      preferences.tuningFolded,
      preferences.unfoldedRatioLabels,
      activeNotation,
      activeNotationRoot,
      edo,
      pitchSet.pcs,
      labField,
      selectedDeskPitchSet,
    ]
  );
  const rhythm = useMemo(
    () =>
      isRhythmMode
        ? buildRhythmRollRows(packet, {
            extraVoices: extraRhythmVoices,
            tuningRows: tuning.rows,
            unfoldedRatioLabels: preferences.unfoldedRatioLabels,
            notation: activeNotation,
            notationRoot: activeNotationRoot,
          })
        : null,
    [
      isRhythmMode,
      packet,
      extraRhythmVoices,
      tuning.rows,
      preferences.unfoldedRatioLabels,
      activeNotation,
      activeNotationRoot,
    ]
  );
  const tuningRows = isRhythmMode ? undefined : tuning.rows;
  const activeRows = rhythm ? rhythm.rows : tuningRows;
  const notes = useMemo(() => {
    const labelFormatter =
      tuningRows || activeNotation !== 'default'
        ? (pitch: Parameters<typeof formatTuningPitchLabel>[0]) =>
            formatTuningPitchLabel(pitch, {
              unfoldedRatio: preferences.unfoldedRatioLabels,
              notation: activeNotation,
              notationRoot: activeNotationRoot,
            })
        : undefined;
    const rowIdFor = rhythm
      ? (item: { id: string }) => rhythm.rowIdByItemId.get(item.id)
      : undefined;
    const plain = packetRollNotes(packet, labelFormatter, rowIdFor);
    return colorByScaleDegree
      ? plain.map((note) => ({ ...note, color: scaleDegreeColor(note.pitchMidicents, edo) }))
      : plain;
  }, [
    packet,
    colorByScaleDegree,
    edo,
    tuningRows,
    rhythm,
    preferences.unfoldedRatioLabels,
    activeNotation,
    activeNotationRoot,
  ]);
  // Previews (entry, paint, ghosts) wear the color of the pitch under the pointer, same function.
  const pitchColor = useCallback(
    (pitchMidicents: number) =>
      colorByScaleDegree ? scaleDegreeColor(pitchMidicents, edo) : undefined,
    [colorByScaleDegree, edo]
  );
  const notesProperties = useMemo(() => readNotesProperties(packet), [packet]);
  const extent = useMemo(() => notesExtent(packet), [packet]);
  const loopBand = useMemo(
    () =>
      notesProperties.loopOn
        ? {
            start: rationalToNumber(notesProperties.loopStart),
            end: rationalToNumber(notesProperties.loopEnd),
          }
        : undefined,
    [notesProperties]
  );
  const onLoopChange = useNotesLoopBand(dataBlock.id);
  const blockMeter = notesProperties.timeSignature;
  const { numerator, denominator } = parseMeter(blockMeter);
  const barLength = (numerator * 4) / denominator;
  // The roll shows the data-block and any note past its end, plus a bar of room to draw into.
  const duration = useMemo(() => notesRollDuration(packet) + barLength, [packet, barLength]);
  const { playheadSource, isPlaying, onSeek } = useEditorPlayhead(
    dataBlock.id,
    extent > 0 ? extent : duration
  );
  const activeRatioGrid = useMemo(
    () => parseRatioGrid(preferences.ratioGrid),
    [preferences.ratioGrid]
  );
  const ratioGrid = useMemo(
    () =>
      activeRatioGrid
        ? ratioGridSourceFor(blockMeter, activeRatioGrid, preferences.ratioGridScope)
        : null,
    [blockMeter, activeRatioGrid, preferences.ratioGridScope]
  );
  const gridUnit = ratioGrid ? ratioGrid.gridUnit : (gridOption.quarters ?? undefined);
  const autoGridSpacing = gridLevel(
    parseMeter(blockMeter),
    undefined,
    view.pixelsPerQuarter
  ).spacing;
  const snapUnit = gridUnit ?? autoGridSpacing;
  const effectiveSnapQuarters = useMemo(() => {
    if (ratioGrid) {
      return ratioGrid.snapQuarters;
    }
    if (gridUnit !== undefined) {
      return undefined;
    }
    return (q: number, mode: 'nearest' | 'floor' = 'nearest') =>
      mode === 'floor'
        ? Math.floor(q / autoGridSpacing + 1e-9) * autoGridSpacing
        : Math.round(q / autoGridSpacing) * autoGridSpacing;
  }, [ratioGrid, gridUnit, autoGridSpacing]);
  const snapUnitRef = useRef(snapUnit);
  snapUnitRef.current = snapUnit;
  const gridLines = useMemo(
    () =>
      ratioGrid ? ratioGrid.gridLines : gridSourceFor(blockMeter, gridOption.quarters ?? undefined),
    [ratioGrid, blockMeter, gridOption.quarters]
  );
  // The inspector's actions panel reads the selection and grid from here when a button is pressed
  // (noteEditorChannel.ts), and hands back the selection a transform leaves (`adopt`).
  // `snapUnit` is exposed via a getter backed by `snapUnitRef` so zooming across subdivision thresholds
  // never triggers a channel broadcast to unrelated panels mid-zoom.
  useEffect(() => {
    publishNoteEditor(dataBlock.id, {
      selection,
      gridUnit,
      get snapUnit() {
        return snapUnitRef.current;
      },
      rotation,
      picking: pick?.actionId ?? null,
      beginPick: setPick,
      cancelPick: () => setPick(null),
      adopt: (result, committed, survivorOf) => {
        const wanted = result.selection;
        // A note merged away as a duplicate hands its selection to the note that absorbed it, and a
        // note an overwrite covered completely is no longer there to select.
        const present = new Set(committed.items.map((item) => item.id));
        const survivors = (ids: readonly string[]) =>
          (survivorOf?.size ? [...mapMergedIds(ids, survivorOf)] : [...ids]).filter((id) =>
            present.has(id)
          );
        const adopted: NoteSelection = wanted
          ? {
              ids: survivors(wanted.ids),
              range: wanted.range,
              ...(wanted.kind ? { kind: wanted.kind } : {}),
            }
          : selection.kind === 'time' && selection.range
            ? {
                ids: notesOverlapping(committed, selection.range),
                range: selection.range,
                kind: 'time',
              }
            : selectIds(committed, survivors(selection.ids));
        selectionRef.current = adopted;
        setSelectionState((state) => ({
          selection: adopted,
          basis: committed,
          moves: state.moves,
        }));
        setRotationState(
          result.rotation
            ? {
                core: result.rotation,
                items: committed.items,
                selectionKey: selectionKeyOf(adopted),
              }
            : null
        );
      },
    });
  }, [dataBlock.id, selection, gridUnit, pick?.actionId, rotation]);
  useEffect(() => () => withdrawNoteEditor(dataBlock.id), [dataBlock.id]);
  const refusal = loading
    ? 'The desk is still loading, so the data-block cannot be edited yet.'
    : locked
      ? 'The saved desk could not be read, so changes to it are turned off.'
      : null;

  /**
   * Applies one edit through the desk as a hand edit: the data-block keeps its id, a run of edits is one
   * version, and each call is one undo step (the roll reports a drag once, on release).
   */
  function commit(
    edit: (current: DataPacket) => DataPacket,
    after?: (next: DataPacket) => NoteSelection,
    lineage?: ReadonlyMap<string, string>
  ): { base: DataPacket; committed: DataPacket; selection: NoteSelection } | null {
    if (refusal) {
      setNotice(refusal);
      return null;
    }
    // The single choke point for note edits: an old data-block with no stored properties gets its full
    // default set written as part of its FIRST edit (length from the content as it is now), in the
    // same packet, so one version and one undo step, and its length never drifts as notes move.
    // Built from the desk's packet as it is now (not the last render), so an edit that landed
    // since, such as a property change from the inspector, is never reverted.
    const current = latestDataBlockById(dataBlock.id)?.payload.packet ?? packet;
    const base = freezeNotesProperties(current);
    const edited = edit(base);
    if (edited === base) {
      return null;
    }
    // Same-pitch overlaps: a touched note overwrites the span it overlaps on a note of the same pitch
    // (identical notes merge), inside this same version and undo step, and only when something
    // changed. A merged-away note's selection goes to its survivor; split pieces are not selected.
    const resolved = resolveSamePitchOverlaps(
      edited,
      base,
      () => newNoteItemId(dataBlock.id),
      lineage
    );
    const next = resolved.packet;
    const survivorOf = resolved.survivorOf;
    const resolvedChange = next !== edited;
    if (resolvedChange && jsonEqual(next.items, base.items)) {
      // Everything the edit added was absorbed by notes that were already there.
      return null;
    }
    const result = commitDataBlockEditById(dataBlock.id, next, NOTE_EDIT_OPERATION, {
      handEdit: true,
    });
    if (!result.ok) {
      setNotice(result.error);
      return null;
    }
    setNotice(null);
    const wanted = after ? after(edited) : followEdit(selectionRef.current, current, edited);
    const nextSelection = resolvedChange ? mergedSelection(wanted, next, survivorOf) : wanted;
    selectionRef.current = nextSelection;
    setSelectionState((state) => ({
      selection: nextSelection,
      basis: result.dataBlock.payload.packet,
      moves: state.moves,
    }));
    return { base, committed: result.dataBlock.payload.packet, selection: nextSelection };
  }

  function enrichRhythmInput(note: PianoRollNewNote): NewNoteInput {
    if (!rhythm) {
      return note;
    }
    const voice =
      (note.rowId ? rhythm.voiceByRowId.get(note.rowId) : undefined) ??
      rhythm.voices.find(
        (entry) => Math.abs(entry.defaultMidicents - note.pitchMidicents) <= 0.5
      ) ??
      rhythm.voices[0];
    if (!voice) {
      return note;
    }
    return {
      ...note,
      pitchMidicents: voice.defaultMidicents,
      pitch: voice.defaultPitch,
      provenance: withRhythmVoiceProvenance([], voice),
    };
  }

  function draw(note: PianoRollNewNote) {
    const id = newNoteItemId(dataBlock.id);
    const enriched = enrichRhythmInput(note);
    commit(
      (current) => addNote(current, enriched, id, enriched.velocity),
      (next) => selectIds(next, [id])
    );
    liveAudition.audition(
      'notes-editor-draw',
      [enriched.pitch ?? pitchFromMidicents(Math.round(enriched.pitchMidicents))],
      { velocity: enriched.velocity ?? 0.8 }
    );
  }

  function paint(painted: PianoRollNewNote[]) {
    const ids = painted.map(() => newNoteItemId(dataBlock.id));
    const enriched = painted.map(enrichRhythmInput);
    commit(
      (current) => addNotes(current, enriched, ids),
      (next) => selectIds(next, ids)
    );
  }

  function split(id: string, at: number) {
    const right = newNoteItemId(dataBlock.id);
    commit((current) => splitNote(current, id, at, right), undefined, new Map([[right, id]]));
  }

  /**
   * Moves (or, with Ctrl/Cmd, copies) the content of the time selection by `delta` quarter notes: one
   * hand edit, one undo step, notes cut at the span's edges and, unless Alt (merge) was held, the
   * destination overwritten (notesEdits.timeMoveResult). The band moves with it and holds exactly
   * the pieces that were moved or copied. An empty span just moves the band (nothing to edit, and
   * the notes now under it are selected). `delta` is the roll's, already snapped to the grid and held
   * at 0, so it is not rounded again here (the ghost and the commit must agree for an off-grid span).
   */
  function moveTime(
    range: { start: number; end: number },
    delta: number,
    options: TimeMoveOptions = {}
  ) {
    const shift = timeMoveDelta(range, delta);
    if (shift === 0) {
      return;
    }
    const moved = { start: range.start + shift, end: range.end + shift };
    const current = latestDataBlockById(dataBlock.id)?.payload.packet ?? packet;
    if (timeMoveResult(current, range, delta, () => '', undefined, options).packet === current) {
      setSelection(() => ({ ids: notesOverlapping(current, moved), range: moved, kind: 'time' }));
      return;
    }
    let movedIds: string[] = [];
    const lineage = new Map<string, string>();
    const done = commit(
      (base) => {
        const result = timeMoveResult(
          base,
          range,
          delta,
          () => newNoteItemId(dataBlock.id),
          undefined,
          options
        );
        movedIds = result.movedIds;
        result.pieceOf.forEach((source, piece) => lineage.set(piece, source));
        return result.packet;
      },
      () => ({ ids: movedIds, range: moved, kind: 'time' }),
      lineage
    );
    if (done) {
      const record: BandMove = {
        beforeItems: done.base.items,
        afterItems: done.committed.items,
        before: { ...range },
        after: moved,
      };
      setSelectionState((state) => ({
        ...state,
        moves: [...state.moves, record].slice(-MAX_BAND_MOVES),
      }));
    }
  }

  /** Ctrl/Cmd-drag of notes: copies land at the destination, the originals stay, the copies are selected. */
  function copySelection(
    ids: string[],
    delta: { start: number; pitchMidicents: number; deltaRows?: number }
  ) {
    let copyIds: string[] = [];
    commit(
      (base) => {
        const result =
          rhythm && delta.deltaRows !== undefined
            ? copyNotesOnRhythmRows(
                base,
                ids,
                { start: delta.start, deltaRows: delta.deltaRows },
                rhythm,
                () => newNoteItemId(dataBlock.id)
              )
            : tuningRows && delta.deltaRows !== undefined
              ? copyNotesOnRows(
                  base,
                  ids,
                  { start: delta.start, deltaRows: delta.deltaRows },
                  tuningRows,
                  () => newNoteItemId(dataBlock.id)
                )
              : copyNotes(base, ids, delta, () => newNoteItemId(dataBlock.id));
        copyIds = result.copyIds;
        return result.packet;
      },
      (next) => selectIds(next, copyIds)
    );
  }

  function remove(ids: string[]) {
    commit(
      (current) => deleteNotes(current, ids),
      (next) => pruneSelection(selection, next)
    );
  }

  /** Pencil in the lane: absolute velocities by note id, one hand edit and one undo step. */
  function drawVelocities(values: Record<string, number>) {
    commit((current) => setVelocities(current, values));
  }

  /**
   * Paint can in the lane: writes the ramp's values (a new ramp, or the same ramp re-applied with a
   * new curve from its original endpoints and heads) as one edit, then keeps the ramp active as a
   * secondary selection on the notes it wrote.
   */
  function applyRamp(ramp: VelocityRamp, values: Record<string, number>) {
    const latest = latestDataBlockById(dataBlock.id)?.payload.packet ?? packet;
    // Painting values the notes already hold writes nothing but is still a ramp worth keeping.
    const unchanged = setVelocities(latest, values) === latest;
    const done = commit((current) => setVelocities(current, values));
    if (!done && (!unchanged || refusal)) {
      // A refused or failed commit wrote nothing, so there is no ramp to keep active.
      return;
    }
    // The key of the selection the edit LEFT (not the one it began with), so the ramp is still valid
    // against the very next render.
    setRampState({
      ramp,
      items: done ? done.committed.items : latest.items,
      selectionKey: done ? done.selection.ids.join('\u0000') : selectionKey,
    });
  }

  function marqueeRange(range: PianoRollRange, timeOnly: boolean, additive?: boolean) {
    setSelection((current) => {
      if (!timeOnly) {
        return extendRange(current, range);
      }
      // Every note overlapping the span (an edge touch included), whichever tool dragged it.
      const next = selectTime(current, range, additive);
      return next.range && next.kind === 'time'
        ? { ...next, ids: notesOverlapping(packet, next.range) }
        : next;
    });
  }

  /** One offset for every id, each clamped on its own; a roll or lane drag reports it once. */
  function changeSelectionVelocity(ids: string[], delta: number) {
    commit((current) => changeVelocity(current, ids, delta));
  }

  const { onRollFocusCapture, onRollBlurCapture, onRollKeyUp, onRollKeyDown } =
    useNotesEditorKeyboard({
      dataBlock,
      packet,
      snapUnit,
      picking: pick !== null,
      inputScope,
      selectionRef,
      rhythm,
      tuningRows,
      blockMeter,
      activeNotation,
      activeNotationRoot,
      commitDataBlockEditById,
      latestDataBlockById,
      commit,
      setSelection,
      setAnnouncement,
      setNotice,
      onRevealNote: (chosen) =>
        dataBlockSession.dispatch({ type: 'reveal', target: { id: chosen } }),
    });

  const actionsRef = useRef({
    remove,
    commit,
    updatePreferences,
    changeSelectionVelocity,
    marqueeRange,
    moveTime,
    drawVelocities,
    applyRamp,
    selectIdsByList: (ids: string[]) => setSelection(() => selectIds(packet, ids)),
    clearRamp: () => setRampState(null),
  });
  actionsRef.current = {
    remove,
    commit,
    updatePreferences,
    changeSelectionVelocity,
    marqueeRange,
    moveTime,
    drawVelocities,
    applyRamp,
    selectIdsByList: (ids: string[]) => setSelection(() => selectIds(packet, ids)),
    clearRamp: () => setRampState(null),
  };

  const actions = useMemo<EditorAction[]>(
    () => [
      {
        id: 'delete',
        label: 'Delete',
        shortcut: 'Delete',
        run: ({ selectedIds }) => actionsRef.current.remove(selectedIds),
      },
      {
        id: 'louder',
        label: 'Louder',
        shortcut: ']',
        run: ({ selectedIds }) =>
          actionsRef.current.commit((current) =>
            changeVelocity(current, selectedIds, VELOCITY_STEP)
          ),
      },
      {
        id: 'softer',
        label: 'Softer',
        shortcut: '[',
        run: ({ selectedIds }) =>
          actionsRef.current.commit((current) =>
            changeVelocity(current, selectedIds, -VELOCITY_STEP)
          ),
      },
    ],
    []
  );

  const keyActions = useMemo(
    () => [
      {
        shortcut: 'v',
        run: () =>
          actionsRef.current.updatePreferences({
            velocityLaneCollapsed: !preferences.velocityLaneCollapsed,
          }),
      },
    ],
    [preferences.velocityLaneCollapsed]
  );

  const fluidNavigationOption = useMemo(
    () => ({ invertZoomDrag: preferences.invertZoomDrag }),
    [preferences.invertZoomDrag]
  );

  const parsedSettingsMeter = useMemo(() => parseMeter(settingsMeter), [settingsMeter]);
  const gridGuide = useMemo(
    () =>
      activeRatioGrid
        ? `Ratio ${activeRatioGrid.label}`
        : gridOption.quarters !== null
          ? gridOption.guide
          : formatGridLevel(gridLevel(parsedSettingsMeter, undefined, view.pixelsPerQuarter)),
    [activeRatioGrid, parsedSettingsMeter, gridOption, view.pixelsPerQuarter]
  );

  const onLaneCollapsedChange = useCallback(
    (velocityLaneCollapsed: boolean) =>
      actionsRef.current.updatePreferences({ velocityLaneCollapsed }),
    []
  );
  const onLaneVelocityChange = useCallback(
    (ids: string[], delta: number) => actionsRef.current.changeSelectionVelocity(ids, delta),
    []
  );
  const onLaneSelectionChange = useCallback(
    (ids: string[]) => actionsRef.current.selectIdsByList(ids),
    []
  );
  const onLaneMarqueeRange = useCallback(
    (range: PianoRollRange, timeOnly: boolean, additive?: boolean) =>
      actionsRef.current.marqueeRange(range, timeOnly, additive),
    []
  );
  const onLaneMoveTimeRange = useCallback(
    (range: { start: number; end: number }, delta: number, options?: TimeMoveOptions) =>
      actionsRef.current.moveTime(range, delta, options),
    []
  );
  const onLaneSetVelocities = useCallback(
    (values: Record<string, number>) => actionsRef.current.drawVelocities(values),
    []
  );
  const onLaneRamp = useCallback(
    (ramp: VelocityRamp, values: Record<string, number>) =>
      actionsRef.current.applyRamp(ramp, values),
    []
  );
  const onLaneRampStart = useCallback(() => actionsRef.current.clearRamp(), []);
  const onLaneHeightChange = useCallback(
    (laneHeight: number | null) => actionsRef.current.updatePreferences({ laneHeight }),
    []
  );

  const chordsActive = tool === 'chords';
  const chordGhosts = useChordGhosts(
    chordsActive,
    edo,
    preferences.entryLength,
    activeNotation,
    activeNotationRoot
  );

  const {
    radialSession,
    setRadialSession,
    radialEffectiveDir,
    radialPreview,
    lastRadialRingStartRef,
    clearRadialSession,
    commitRadialStep,
    handleRadialPointerDownCapture,
  } = useRadialRatioSession({
    dataBlockId: dataBlock.id,
    isRhythmMode,
    hasTuningRows: tuningRows !== undefined,
    tool,
    picking: pick !== null,
    notes,
    preferences,
    rollAreaRef,
    setToolState,
    updatePreferences,
    commit,
  });
  clearRadialSessionRef.current = clearRadialSession;

  /**
   * Places a chord (the session's default notes, one per voice) in one commit, so one undo step and one
   * history entry. Stacking on a note never alters an existing note: a tone that would overlap any
   * existing note of the same pitch (same onset, an earlier longer note, a later one inside the span)
   * is dropped, so nothing is split, trimmed or deleted. The new ones take the note's velocity.
   * Returns false when nothing was placed (the session then keeps its anchor and ghosts).
   */
  function insertChord(request: ChordInsertRequest): boolean {
    return insertChords([request]);
  }

  /**
   * One or several chords (selection mode puts one on each selected note) in ONE commit: the stack rule per request and
   * no pitch entered twice across requests (`placeChords.ts`); a single request is exactly the Chords tool's insert.
   */
  function insertChords(requests: ChordInsertRequest[]): boolean {
    const placed: NewNoteInput[] = mergeChordInserts(requests, notes, edo);
    if (placed.length === 0) {
      return false;
    }
    const entryVelocity = requests[0]?.entryVelocity;
    const ids = placed.map(() => newNoteItemId(dataBlock.id));
    commit(
      (current) => addNotes(current, placed, ids, entryVelocity),
      // Chords tool: the inserted notes become the selection. Selection mode (B2): the person's selection (the anchors)
      // stays, so the next insert stacks on the same notes again.
      chordsActive ? (next) => selectIds(next, ids) : undefined
    );
    return true;
  }

  // What this host gives the chord session (the ChordTarget below reads it through a ref, so the
  // claim is one stable object for as long as the data-block is open).
  const chordHost = {
    pitchSet,
    edo,
    entryLength: preferences.entryLength,
    entryVelocity: preferences.entryVelocity,
    chordsActive,
    noteAt: (cell: ChordCell) => noteAtCell(notes, cell),
    insert: insertChord,
    insertMany: insertChords,
    // Selection mode: the notes of the selection this editor shows (pruned and derived, like the page's selection chain).
    selectedNotes: (): ChordNoteHit[] | null => {
      const shown = selectionRef.current;
      if (shown.ids.length === 0) {
        // A time selection with no notes is a range (a roll note needs a pitch): an empty list, not null.
        return shown.kind === 'time' && shown.range ? [] : null;
      }
      const ids = new Set(shown.ids);
      return notes.filter((note) => ids.has(note.sourceId ?? note.id));
    },
    onAnchor: (anchor: { pitchMidicents: number; onset: number }) => onChordAnchor?.(anchor),
    revealAnchor: (range: Parameters<NonNullable<ChordTarget['revealAnchor']>>[0]) =>
      dataBlockSession.dispatch({ type: 'reveal', target: range }),
    meter: blockMeter,
    onPickerClosed: () => setTool(toolBeforeChords.current),
  };
  const chordHostRef = useRef(chordHost);
  chordHostRef.current = chordHost;
  const [chordTarget] = useState<ChordTarget>(() => ({
    id: dataBlock.id,
    get pitchSet() {
      return chordHostRef.current.pitchSet;
    },
    get edo() {
      return chordHostRef.current.edo;
    },
    get entryLength() {
      return chordHostRef.current.entryLength;
    },
    get entryVelocity() {
      return chordHostRef.current.entryVelocity;
    },
    hint: "Click the roll where a chord should go. Its pitch becomes the chord's root; Ctrl/Cmd+click picks the role it plays in a chord. Click an existing note to stack a chord on it.",
    noteAt: (cell) => chordHostRef.current.noteAt(cell),
    insert: (request) => chordHostRef.current.insert(request),
    insertMany: (requests) => chordHostRef.current.insertMany(requests),
    selectedNotes: () => chordHostRef.current.selectedNotes(),
    onAnchor: (anchor) => chordHostRef.current.onAnchor(anchor),
    revealAnchor: (range) => chordHostRef.current.revealAnchor(range),
    // The pointer tracker and the scope helper are M4b: the session asks this editor for its root.
    scope: () => editorRoot.current,
    // The roll is hidden (another tab in front, a collapsed or other-workspace docker): the panel parks it
    // with `inert`, and the W-20 keys are not captured then (design 8.4).
    visible: () => !editorRoot.current?.closest('[inert]'),
    // The picker is a page panel (M6a): it is wanted while the Chords tool is on, and the page's
    // ChordPanelBridge shows the panel when that turns true.
    wantsPicker: () => chordHostRef.current.chordsActive,
    get meter() {
      return chordHostRef.current.meter;
    },
    onPickerClosed: () => chordHostRef.current.onPickerClosed(),
  }));
  // Selection mode: ghosts on every selected note, exactly what Insert would add (M6c).
  const selectionGhosts = useSelectionGhosts(chordTarget, edo, notes);
  // The claim lasts while this data-block is the open item (this body is keyed by data-block): it is taken on
  // mount and released on unmount, so another host's claim in between wins and a release here
  // hands the session back to it.
  const chordClaim = useRef<ChordClaim | null>(null);
  useEffect(() => {
    const claim = session.claimChordTarget(chordTarget);
    chordClaim.current = claim;
    return () => {
      chordClaim.current = null;
      claim();
    };
  }, [session, chordTarget]);
  useLayoutEffect(() => {
    chordClaim.current?.changed();
    // The selection is part of what the panel shows in selection mode (its ready line and the notes Insert acts on).
  }, [
    chordsActive,
    pitchSet,
    edo,
    preferences.entryLength,
    preferences.entryVelocity,
    selection,
    notes,
  ]);

  // One unified panel: the roll, the velocity lane and the single scrollbar, the palette beside all three.
  const rollNode = (
    <div
      ref={rollAreaRef}
      className={classes.rollArea}
      role="presentation"
      onFocusCapture={onRollFocusCapture}
      onBlurCapture={onRollBlurCapture}
      onKeyUp={onRollKeyUp}
      onKeyDown={onRollKeyDown}
      onPointerDownCapture={(event) => {
        if (handleRadialPointerDownCapture(event)) {
          return;
        }
        if (pick) {
          // A pick is waiting: the roll and the keys take the press as the pick itself, so the time
          // band (and the selection) stay; presses on the lane and ruler are swallowed rather than
          // drawing or selecting behind the pick. The palette and scrollbar work as usual.
          const pressed = (event.target as Element).closest('[data-band-press]');
          if (pressed && !pressed.hasAttribute('data-tool')) {
            event.stopPropagation();
          }
          return;
        }
        // The next press on the roll, the ruler or the lane clears a time selection before the new
        // gesture starts. Presses elsewhere (the scrollbar, the tool palette, the keys) leave it,
        // and so does a press inside the band that starts moving its content.
        if (selection.kind !== 'time') {
          return;
        }
        const target = event.target as Element;
        // Middle-mouse 2D pan and ruler X-zoom drags keep the active time selection.
        if (event.button === 1) {
          return;
        }
        const pressed = target.closest('[data-band-press]');
        if (
          !pressed ||
          pressed.getAttribute('data-testid') === 'roll-ruler' ||
          startsBandMove(pressed, target, event.clientX, tool)
        ) {
          return;
        }
        // A right button on an active ramp curves it (plain right drag): the band is not part of that gesture.
        if (event.button === 2 && activeRamp) {
          return;
        }
        setSelection(clearTimeSelection);
      }}
    >
      <PianoRoll
        ariaLabel="Notes piano roll"
        fill
        ghostDrag
        toolCursors
        wheelZoom
        fluidNavigation={fluidNavigationOption}
        timeZoomRange={NOTE_EDITOR_TIME_ZOOM}
        pitchZoomRange={{ min: 12, max: 96 }}
        rows={activeRows}
        gridUnit={gridUnit}
        gridGuide={gridGuide}
        snapQuarters={effectiveSnapQuarters}
        snapSteps={ratioGrid?.snapSteps ?? [snapUnit]}
        entryLength={preferences.entryLength ?? undefined}
        velocityFill
        detachedScroll
        pitchColor={pitchColor}
        lane={(metrics) =>
          preferences.velocityLaneCollapsed ? null : (
            <VelocityLane
              notes={notes}
              pixelsPerQuarter={view.pixelsPerQuarter}
              scrollLeft={view.scrollLeft}
              duration={duration}
              selectedIds={selection.ids}
              selectedRange={timeBand}
              onCollapsedChange={onLaneCollapsedChange}
              onVelocityChange={onLaneVelocityChange}
              tool={tool}
              onSelectionChange={onLaneSelectionChange}
              onMarqueeRange={onLaneMarqueeRange}
              onMoveTimeRange={onLaneMoveTimeRange}
              onSetVelocities={onLaneSetVelocities}
              ramp={activeRamp}
              onRamp={onLaneRamp}
              onRampStart={onLaneRampStart}
              height={preferences.laneHeight ?? undefined}
              onHeightChange={onLaneHeightChange}
              availableHeight={metrics.panelHeight}
              gutterWidth={metrics.gutterWidth}
              gridLines={gridLines}
              gridUnit={gridUnit}
              viewWidth={metrics.viewWidth}
              velocityFill
              toolCursors
            />
          )
        }
        barGutter={
          preferences.velocityLaneCollapsed ? (
            <VelocityLaneToggle collapsed onCollapsedChange={onLaneCollapsedChange} />
          ) : null
        }
        pickPitch={
          pick
            ? {
                hint: pick.hint,
                onPick: (midi, picked) => {
                  setPick(null);
                  pick.onPick(midi, picked);
                },
              }
            : null
        }
        reveal={reveal}
        ghostNotes={radialPreview?.ghosts ?? chordGhosts ?? selectionGhosts}
        onAnchorHover={session.hoverFromRoll}
        onAnchorClick={(anchor) => {
          // A plain click opens the stored mode; Ctrl (Cmd) opens common-tone mode for this click only.
          session.anchorFromRoll(anchor);
        }}
        keyActions={keyActions}
        onEntryLengthChange={(length) => updatePreferences({ entryLength: length })}
        entryVelocity={preferences.entryVelocity ?? undefined}
        onEntryVelocityChange={(velocity) => updatePreferences({ entryVelocity: velocity })}
        endMarker={extent > 0 ? extent : undefined}
        loopBand={loopBand}
        onLoopChange={onLoopChange}
        playheadSource={playheadSource}
        isPlaying={isPlaying}
        onSeek={onSeek}
        notes={notes}
        duration={duration}
        gridLines={gridLines}
        view={view}
        onViewChange={setView}
        selectedIds={selection.ids}
        onSelectionChange={onLaneSelectionChange}
        onMarqueeRange={marqueeRange}
        onMoveTimeRange={moveTime}
        selectedRange={timeBand}
        selectedItemsRange={notesBand}
        tools={editorTools}
        activeTool={tool}
        onToolChange={setTool}
        actions={actions}
        onAddNote={draw}
        onPaintNotes={paint}
        onSplitNote={split}
        onMoveNotes={(ids, delta, options) => {
          if (options?.copy) {
            copySelection(ids, delta);
            return;
          }
          const result = commit((current) =>
            rhythm && delta.deltaRows !== undefined
              ? moveNotesOnRhythmRows(
                  current,
                  ids,
                  { start: delta.start, deltaRows: delta.deltaRows },
                  rhythm
                )
              : tuningRows && delta.deltaRows !== undefined
                ? moveNotesOnRows(
                    current,
                    ids,
                    { start: delta.start, deltaRows: delta.deltaRows },
                    tuningRows
                  )
                : moveNotes(current, ids, delta)
          );
          if (
            result &&
            ids.length > 0 &&
            (delta.pitchMidicents !== 0 || (delta.deltaRows !== undefined && delta.deltaRows !== 0))
          ) {
            const movedItem = result.committed.items.find((item) => item.id === ids[0]);
            const movedValue = movedItem?.value as
              | { pitches?: Pitch[]; velocity?: number }
              | undefined;
            if (movedValue?.pitches && movedValue.pitches.length > 0) {
              liveAudition.audition('notes-editor-move', movedValue.pitches, {
                velocity: movedValue.velocity ?? 0.8,
              });
            }
          }
        }}
        onResizeNotes={(ids, delta) => commit((current) => resizeNotes(current, ids, delta))}
        onResizeNotesStart={(ids, delta) =>
          commit((current) => resizeNotesStart(current, ids, delta))
        }
        onDeleteNotes={remove}
        onVelocityChange={changeSelectionVelocity}
      />
      {radialSession && !isRhythmMode && (
        <RadialRatioMenu
          pinned={radialSession.pinned}
          flicking={radialSession.flicking}
          anchorPitch={radialSession.anchorPitch}
          anchorLabel={radialSession.anchorLabel}
          anchorBox={radialSession.anchorBox}
          viewport={radialSession.viewport}
          center={radialSession.center}
          direction={radialEffectiveDir}
          ringStart={radialSession.ringStart}
          keepLimit={preferences.radialKeepLimit}
          anchorAsUnison={preferences.radialAnchorAsUnison}
          hover={radialSession.hover}
          flickOffset={radialSession.flickOffset}
          typedRaw={radialSession.typedRaw}
          onHoverChange={(hover) => setRadialSession((prev) => (prev ? { ...prev, hover } : null))}
          onDirectionToggle={() =>
            setRadialSession((prev) =>
              prev ? { ...prev, baseDir: prev.baseDir === 'above' ? 'below' : 'above' } : null
            )
          }
          onKeepLimitToggle={() =>
            updatePreferences({ radialKeepLimit: !preferences.radialKeepLimit })
          }
          onAnchorAsUnisonToggle={() =>
            updatePreferences({ radialAnchorAsUnison: !preferences.radialAnchorAsUnison })
          }
          onRingStartStep={(delta, prime) =>
            setRadialSession((prev) => {
              if (!prev) {
                return null;
              }
              const dir: 1 | -1 = delta >= 0 ? 1 : -1;
              const nextRingStart = prime
                ? jumpPrimeRing(prev.ringStart, dir, Math.max(1, Math.abs(delta)))
                : Math.max(0, prev.ringStart + delta);
              lastRadialRingStartRef.current = nextRingStart;
              return { ...prev, ringStart: nextRingStart, hover: null };
            })
          }
          onCenterChange={(center) =>
            setRadialSession((prev) => (prev ? { ...prev, center, userMoved: true } : null))
          }
          onTypedRawChange={(typedRaw) =>
            setRadialSession((prev) => (prev ? { ...prev, typedRaw } : null))
          }
          onCommitStep={(step, keepOpen) => commitRadialStep(radialSession, step, keepOpen)}
          onClose={clearRadialSession}
        />
      )}
    </div>
  );
  return (
    <div className={classes.editor} ref={editorRoot} data-note-editor-scope="">
      <NotesEditorHeader
        name={dataBlock.name}
        itemCount={packet.items.length}
        announcement={announcement}
        notice={
          radialPreview?.readout ??
          notice ??
          (!isRhythmMode ? tuning.notice : null) ??
          (packet.items.length === 0
            ? 'Empty data-block. Enter notes on the grid with the Pencil tool.'
            : '')
        }
        isRhythmMode={isRhythmMode}
        rhythmVoiceCount={rhythm?.voices.length ?? 0}
        tuningSummary={tuning.summary}
        tuningEffectiveFolded={tuning.effectiveFolded}
        hasTuningRows={tuningRows !== undefined}
        edo={edo}
        projectNotation={projectNotation}
        projectNotationRoot={projectNotationRoot}
        preferences={preferences}
        labField={labField}
        selectedDeskPitchSetId={selectedDeskPitchSet?.id ?? null}
        activeRatioGridLabel={activeRatioGrid?.label ?? null}
        gridOption={gridOption}
        customRatioText={customRatioText}
        tool={tool}
        onModeChange={(nextMode) =>
          updatePreferences({
            editorModeByBlockId: {
              ...preferences.editorModeByBlockId,
              [dataBlock.id]: nextMode,
            },
          })
        }
        onAddRhythmVoice={() => setExtraRhythmVoices((count) => count + 1)}
        onRefreshLabField={() => setLabField(readLabActiveField())}
        onCustomRatioTextChange={setCustomRatioText}
        onUpdatePreferences={updatePreferences}
        onToolChange={setTool}
      />
      <div className={classes.work}>{rollNode}</div>
    </div>
  );
}

/** The piano-roll editor for notes data-blocks. Keyed by data-block, so switching data-blocks resets the view state. */
export function NotesEditor({ dataBlock, onChordAnchor }: DataBlockEditorProps) {
  // The chord session of WorkbenchSessions when one is above; otherwise a private one (tests and hosts
  // outside the page; the page mounts WorkbenchSessions since M4c), so the editor works either way.
  const shared = useOptionalChordSession();
  const sharedSession = useOptionalDataBlockEditorSession();
  let body = (
    <NotesEditorBody key={dataBlock.id} dataBlock={dataBlock} onChordAnchor={onChordAnchor} />
  );
  // The same for the Notes editor session: a private one without WorkbenchSessions above.
  if (!sharedSession) {
    body = <DataBlockEditorSessionProvider>{body}</DataBlockEditorSessionProvider>;
  }
  return shared ? body : <ChordSessionProvider>{body}</ChordSessionProvider>;
}

registerDataBlockEditor(NOTE_EDITOR_ID, NotesEditor);
