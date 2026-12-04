import { Fragment, memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Menu, Text, Title } from '@mantine/core';
import type { EditorTool } from '../../../components/EditorPalette';
import {
  PianoRoll,
  VelocityLane,
  VelocityLaneToggle,
  defaultPianoRollView,
  formatGridLevel,
  gridLevel,
  type PianoRollNewNote,
  type PianoRollRange,
  type PianoRollViewState,
  type VelocityRamp,
} from '../../../components/PianoRoll';
import { Button } from '../../../ui';
import { useCompositionSettingsSelector } from '../compositionSettings';
import { DATA_BLOCK_SLOT } from '../dataBlockEditorSession';
import {
  DataBlockEditorSessionProvider,
  useDataBlockAttachment,
  useDataBlockEditorSession,
  useDataBlockSlot,
  useOptionalDataBlockEditorSession,
} from '../DataBlockEditorSessionProvider';
import { editRhythmProperties, readRhythmProperties } from '../dataBlocks/rhythmProperties';
import { rhythmFrameLength } from '../dataBlocks/types/rhythm';
import { registerDataBlockEditor, type DataBlockEditorProps } from '../dataBlockTypes';
import { useDeskActions, useDeskStatus } from '../desk';
import type { DataPacket } from '../model';
import { rationalToNumber, type Rational } from '../musicalTime';
import { publishEditorChannel, withdrawEditorChannel } from '../noteEditorChannel';
import { GRID_OPTIONS, useNoteEditorPreferences } from '../noteEditorPreferences';
import { newNoteItemId } from '../notesEdits';
import {
  DEFAULT_RHYTHM_VELOCITY,
  RHYTHM_EDIT_OPERATION,
  attacksToRhythmPacket,
  clampRhythmVelocity,
  rhythmBlockToNotesBlock,
  rhythmPacketToRoll,
  type RhythmAttackEntry,
  type RhythmLaneDef,
} from '../rhythmPacketEdits';
import {
  MAX_RHYTHM_VOICE_COUNT,
  RATIO_GRID_PRESETS,
  parseRatioGrid,
  ratioGridSourceFor,
  withRhythmVoiceProvenance,
} from '../rhythmRollModel';
import { useEditorPlayhead } from '../scene/useEditorPlayhead';
import { parseMeter, transportPulse } from '../transport';
import { gridSourceFor, NOTE_EDITOR_TIME_ZOOM } from './NotesEditor';
import { useLoopBandEdit, type LoopFields } from './useLoopBandEdit';
import classes from './NotesEditor.module.css';

/** Editor id bound by `rhythm` data-blocks (`dataBlocks/types/rhythm.ts`). */
export const RHYTHM_EDITOR_ID = 'rhythm-roll';

const RHYTHM_TOOLS: EditorTool[] = [
  { id: 'pointer', label: 'Pointer', shortcut: '1' },
  { id: 'time', label: 'Time', shortcut: '2' },
  { id: 'pencil', label: 'Pencil', shortcut: '3' },
  { id: 'paint', label: 'Paint', shortcut: '4' },
  { id: 'knife', label: 'Knife', shortcut: '5' },
  { id: 'eraser', label: 'Eraser', shortcut: '6' },
];

type CommitTransform = (
  entries: RhythmAttackEntry[],
  lanes: RhythmLaneDef[]
) => { entries: RhythmAttackEntry[]; lanes?: RhythmLaneDef[] } | RhythmAttackEntry[];

function RhythmRollEditorBody({ dataBlock }: DataBlockEditorProps) {
  const { addDataBlock, commitDataBlockEditById, latestDataBlockById } = useDeskActions();
  const { loading, locked } = useDeskStatus();
  const settingsMeter = useCompositionSettingsSelector((settings) => settings.transport.meter);
  const settingsSubdivision = useCompositionSettingsSelector(
    (settings) => settings.transport.subdivision ?? null
  );
  const settingsPulse = useCompositionSettingsSelector((settings) => settings.transport.pulse);
  const { packet } = dataBlock.payload;
  const session = useDataBlockEditorSession();
  useDataBlockAttachment(session, dataBlock.id);
  const [preferences, updatePreferences] = useNoteEditorPreferences();
  const gridOption =
    GRID_OPTIONS.find((option) => option.id === preferences.grid) ?? GRID_OPTIONS[0];
  const [customRatioText, setCustomRatioText] = useState(preferences.ratioGrid ?? '');
  const [tool, setTool] = useDataBlockSlot<string>(
    session,
    dataBlock.id,
    DATA_BLOCK_SLOT.tool,
    () => 'pointer'
  );
  const [selectedIds, setSelectedIds] = useDataBlockSlot<string[]>(
    session,
    dataBlock.id,
    DATA_BLOCK_SLOT.selection,
    () => []
  );
  const [notice, setNotice] = useState<string | null>(null);
  const [selectedRange, setSelectedRange] = useState<PianoRollRange | null>(null);
  const [activeRamp, setActiveRamp] = useState<VelocityRamp | null>(null);
  const [view, setView] = useDataBlockSlot<PianoRollViewState>(
    session,
    dataBlock.id,
    DATA_BLOCK_SLOT.view,
    () => ({
      ...defaultPianoRollView,
      framed: true,
      scrollTop: 0,
    })
  );

  const selectedRef = useRef(selectedIds);
  selectedRef.current = selectedIds;
  const setSelectedRef = useRef(setSelectedIds);
  setSelectedRef.current = setSelectedIds;
  const autoGridSpacing = gridLevel(
    parseMeter(settingsMeter),
    undefined,
    view.pixelsPerQuarter
  ).spacing;
  const gridUnitForChannel = ratioGridUnit(preferences.ratioGrid, gridOption.quarters ?? undefined);
  const snapUnit = gridUnitForChannel ?? autoGridSpacing;
  const snapUnitRef = useRef(snapUnit);
  snapUnitRef.current = snapUnit;

  useEffect(() => {
    publishEditorChannel(dataBlock.id, {
      selection: { ids: selectedIds, range: null },
      gridUnit: gridUnitForChannel,
      get snapUnit() {
        return snapUnitRef.current;
      },
      itemLabel: { singular: 'attack', plural: 'attacks' },
      adopt(result, committed) {
        const valid = new Set(committed.items.map((item) => item.id));
        const candidate = result.selection?.ids ?? selectedRef.current;
        setSelectedRef.current(candidate.filter((id) => valid.has(id)));
      },
    });
  }, [dataBlock.id, selectedIds, gridUnitForChannel]);

  useEffect(() => () => withdrawEditorChannel(dataBlock.id), [dataBlock.id]);

  const fallbackPulse = useMemo(
    () => transportPulse({ pulse: settingsPulse }).duration,
    [settingsPulse]
  );
  const rolled = useMemo(
    () => rhythmPacketToRoll(packet, fallbackPulse, { minLanes: 1 }),
    [packet, fallbackPulse]
  );
  // The Notes editor's own roll props (NotesEditor.tsx:551-561): `endMarker` draws the end line and the dimmed
  // area after the length, `loopBand` the loop brace on the ruler (only while Looping is on).
  const frameLength = useMemo(
    () => rhythmFrameLength(packet, fallbackPulse),
    [packet, fallbackPulse]
  );
  const endMarker = frameLength === null ? undefined : rationalToNumber(frameLength);
  const loopBand = useMemo(() => {
    if (frameLength === null) {
      return undefined;
    }
    const properties = readRhythmProperties(packet, frameLength);
    return properties.loopOn
      ? {
          start: rationalToNumber(properties.loopStart),
          end: rationalToNumber(properties.loopEnd),
        }
      : undefined;
  }, [packet, frameLength]);

  // A drag of the brace writes the loop through the Properties panel's edit (one undo step per drag).
  const readLoop = useCallback(
    (p: DataPacket): LoopFields | null => {
      const length = rhythmFrameLength(p, fallbackPulse);
      if (length === null) {
        return null;
      }
      const { loopStart, loopEnd } = readRhythmProperties(p, length);
      return { length, loopStart, loopEnd };
    },
    [fallbackPulse]
  );
  const writeLoop = useCallback(
    (p: DataPacket, fields: LoopFields, loop: { start: Rational; end: Rational }) =>
      editRhythmProperties(p, fields.length, fallbackPulse, {
        loopStart: loop.start,
        loopEnd: loop.end,
      }),
    [fallbackPulse]
  );
  const onLoopChange = useLoopBandEdit(dataBlock.id, readLoop, writeLoop);

  const activeRatioGrid = useMemo(
    () => parseRatioGrid(preferences.ratioGrid),
    [preferences.ratioGrid]
  );
  const ratioGrid = useMemo(
    () =>
      activeRatioGrid
        ? ratioGridSourceFor(settingsMeter, activeRatioGrid, preferences.ratioGridScope)
        : null,
    [settingsMeter, activeRatioGrid, preferences.ratioGridScope]
  );
  const gridUnit = ratioGrid ? ratioGrid.gridUnit : (gridOption.quarters ?? undefined);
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
  const gridLines = useMemo(
    () =>
      ratioGrid
        ? ratioGrid.gridLines
        : gridSourceFor(settingsMeter, gridOption.quarters ?? undefined),
    [ratioGrid, settingsMeter, gridOption.quarters]
  );

  function commitEntries(transform: CommitTransform) {
    if (loading || locked) {
      setNotice('The desk cannot be edited right now.');
      return;
    }
    const current = latestDataBlockById(dataBlock.id)?.payload.packet ?? packet;
    const baseView = rhythmPacketToRoll(current, fallbackPulse, { minLanes: 1 });
    const baseLanes: RhythmLaneDef[] = baseView.voices.map((v) => ({
      id: v.id,
      label: v.label,
      order: v.order,
    }));
    const outcome = transform(baseView.entries, baseLanes);
    const nextEntries = Array.isArray(outcome) ? outcome : outcome.entries;
    const nextLanes = Array.isArray(outcome) ? baseLanes : (outcome.lanes ?? baseLanes);
    const nextPacket = attacksToRhythmPacket(current, nextEntries, baseView.pulseQuarters, {
      lanes: nextLanes,
    });
    const result = commitDataBlockEditById(dataBlock.id, nextPacket, RHYTHM_EDIT_OPERATION, {
      handEdit: true,
    });
    if (!result.ok) {
      setNotice(result.error);
    } else {
      setNotice(null);
    }
  }

  function handleAddNote(note: PianoRollNewNote) {
    const id = newNoteItemId(dataBlock.id);
    const voice =
      (note.rowId ? rolled.voiceByRowId.get(note.rowId) : undefined) ?? rolled.voices[0];
    const durationQuarters =
      Number.isFinite(note.duration) && note.duration > 0 ? note.duration : rolled.pulseQuarters;
    const velocity = clampRhythmVelocity(
      note.velocity ?? preferences.entryVelocity ?? DEFAULT_RHYTHM_VELOCITY
    );
    commitEntries((entries) => [
      ...entries,
      {
        id,
        rowId: voice.id,
        startQuarters: Math.max(0, note.start),
        durationQuarters,
        velocity,
        explicitDuration: true,
        provenance: withRhythmVoiceProvenance([], voice),
      },
    ]);
    setSelectedIds([id]);
  }

  function handleResizeNotes(ids: readonly string[], deltaDuration: number) {
    const chosen = new Set(ids);
    const minDur = Math.max(1 / 64, rolled.pulseQuarters * 0.25);
    commitEntries((entries) =>
      entries.map((entry) =>
        chosen.has(entry.id)
          ? {
              ...entry,
              durationQuarters: Math.max(minDur, entry.durationQuarters + deltaDuration),
              explicitDuration: true,
            }
          : entry
      )
    );
  }

  function handleResizeNotesStart(ids: readonly string[], deltaStart: number) {
    const chosen = new Set(ids);
    const minDur = Math.max(1 / 64, rolled.pulseQuarters * 0.25);
    commitEntries((entries) =>
      entries.map((entry) => {
        if (!chosen.has(entry.id)) {
          return entry;
        }
        const maxShift = entry.durationQuarters - minDur;
        const clampedDelta = Math.max(-entry.startQuarters, Math.min(maxShift, deltaStart));
        return {
          ...entry,
          startQuarters: Math.max(0, entry.startQuarters + clampedDelta),
          durationQuarters: Math.max(minDur, entry.durationQuarters - clampedDelta),
          explicitDuration: true,
        };
      })
    );
  }

  function handleMoveNotes(
    ids: readonly string[],
    delta: { start: number; pitchMidicents: number; deltaRows?: number },
    options?: { copy?: boolean }
  ) {
    const chosen = new Set(ids);
    commitEntries((entries) => {
      const movedEntries = entries.map((entry) => {
        if (!chosen.has(entry.id)) {
          return entry;
        }
        let nextRowId = entry.rowId;
        let nextProv = entry.provenance;
        if (delta.deltaRows && delta.deltaRows !== 0 && rolled.rows.moveNote) {
          const movedRow = rolled.rows.moveNote(
            { pitchMidicents: 6000, rowId: entry.rowId, label: '' },
            delta.deltaRows
          );
          if (movedRow.rowId) {
            nextRowId = movedRow.rowId;
            const voice = rolled.voiceByRowId.get(movedRow.rowId);
            if (voice) {
              nextProv = withRhythmVoiceProvenance(entry.provenance, voice);
            }
          }
        }
        return {
          ...entry,
          id: options?.copy ? newNoteItemId(dataBlock.id) : entry.id,
          rowId: nextRowId,
          startQuarters: Math.max(0, entry.startQuarters + delta.start),
          provenance: nextProv,
        };
      });
      return options?.copy
        ? [...entries, ...movedEntries.filter((_, i) => chosen.has(entries[i].id))]
        : movedEntries;
    });
  }

  function handleDeleteNotes(ids: readonly string[]) {
    const doomed = new Set(ids);
    commitEntries((entries) => entries.filter((entry) => !doomed.has(entry.id)));
    setSelectedIds([]);
  }

  function handleAddLane() {
    commitEntries((entries, lanes) => {
      if (lanes.length >= MAX_RHYTHM_VOICE_COUNT) {
        return { entries, lanes };
      }
      const usedIds = new Set(lanes.map((lane) => lane.id));
      const usedLabels = new Set(lanes.map((lane) => lane.label));
      let slot = 1;
      while (usedIds.has(`voice:${slot}`) || usedLabels.has(String(slot))) {
        slot += 1;
      }
      const nextLane: RhythmLaneDef = {
        id: `voice:${slot}`,
        label: String(slot),
        order: 1000 + slot,
      };
      return { entries, lanes: [...lanes, nextLane] };
    });
  }

  function handleRemoveEmptyLane() {
    commitEntries((entries, lanes) => {
      if (lanes.length <= 1) {
        return { entries, lanes };
      }
      const populated = new Set(entries.map((entry) => entry.rowId));
      const removeIdx = [...lanes].reverse().findIndex((lane) => !populated.has(lane.id));
      if (removeIdx < 0) {
        return { entries, lanes };
      }
      const targetIndex = lanes.length - 1 - removeIdx;
      return {
        entries,
        lanes: lanes.filter((_, index) => index !== targetIndex),
      };
    });
  }

  function handleVelocityChange(ids: string[], delta: number) {
    const chosen = new Set(ids);
    commitEntries((entries) =>
      entries.map((entry) =>
        chosen.has(entry.id)
          ? { ...entry, velocity: clampRhythmVelocity(entry.velocity + delta) }
          : entry
      )
    );
  }

  function handleSetVelocities(values: Record<string, number>) {
    commitEntries((entries) =>
      entries.map((entry) =>
        entry.id in values ? { ...entry, velocity: clampRhythmVelocity(values[entry.id]) } : entry
      )
    );
  }

  function handlePaintNotes(notes: PianoRollNewNote[]) {
    if (notes.length === 0) {
      return;
    }
    const addedIds: string[] = [];
    commitEntries((entries) => {
      const additions: RhythmAttackEntry[] = notes.map((note) => {
        const id = newNoteItemId(dataBlock.id);
        addedIds.push(id);
        const voice =
          (note.rowId ? rolled.voiceByRowId.get(note.rowId) : undefined) ?? rolled.voices[0];
        const durationQuarters =
          Number.isFinite(note.duration) && note.duration > 0
            ? note.duration
            : rolled.pulseQuarters;
        const velocity = clampRhythmVelocity(
          note.velocity ?? preferences.entryVelocity ?? DEFAULT_RHYTHM_VELOCITY
        );
        return {
          id,
          rowId: voice.id,
          startQuarters: Math.max(0, note.start),
          durationQuarters,
          velocity,
          explicitDuration: true,
          provenance: withRhythmVoiceProvenance([], voice),
        };
      });
      return [...entries, ...additions];
    });
    if (addedIds.length > 0) {
      setSelectedIds(addedIds);
    }
  }

  function handleSplitNote(id: string, at: number) {
    const minDur = Math.max(1 / 64, rolled.pulseQuarters * 0.25);
    let rightId: string | null = null;
    commitEntries((entries) => {
      const target = entries.find((entry) => entry.id === id);
      if (
        !target ||
        at <= target.startQuarters + minDur ||
        at >= target.startQuarters + target.durationQuarters - minDur
      ) {
        return entries;
      }
      rightId = newNoteItemId(dataBlock.id);
      const leftDur = at - target.startQuarters;
      const rightDur = target.startQuarters + target.durationQuarters - at;
      return entries.flatMap((entry) =>
        entry.id === id
          ? [
              { ...entry, durationQuarters: leftDur, explicitDuration: true },
              {
                ...entry,
                id: rightId!,
                startQuarters: at,
                durationQuarters: rightDur,
                explicitDuration: true,
              },
            ]
          : [entry]
      );
    });
    if (rightId) {
      setSelectedIds([id, rightId]);
    }
  }

  const handleToolChange = useCallback(
    (nextTool: string) => {
      setActiveRamp(null);
      setTool(nextTool);
    },
    [setTool]
  );

  const handleSelectionChange = useCallback(
    (ids: string[]) => {
      setSelectedIds(ids);
      if (ids.length === 0 && tool !== 'time') {
        setSelectedRange(null);
      }
    },
    [setSelectedIds, tool]
  );

  const handleMarqueeRange = useCallback(
    (range: PianoRollRange, timeOnly: boolean, additive?: boolean) => {
      const nextRange: PianoRollRange =
        additive && selectedRange
          ? {
              start: Math.min(selectedRange.start, range.start),
              end: Math.max(selectedRange.end, range.end),
            }
          : range;
      setSelectedRange(nextRange);
      if (!timeOnly) {
        return;
      }
      const overlapping = rolled.entries
        .filter(
          (entry) =>
            entry.startQuarters + entry.durationQuarters > nextRange.start + 1e-6 &&
            entry.startQuarters < nextRange.end - 1e-6
        )
        .map((entry) => entry.id);
      setSelectedIds(additive ? [...new Set([...selectedIds, ...overlapping])] : overlapping);
    },
    [rolled.entries, selectedIds, selectedRange, setSelectedIds]
  );

  function handleMoveTimeRange(
    range: PianoRollRange,
    delta: number,
    options?: { copy?: boolean; merge?: boolean }
  ) {
    const shift = Math.max(-range.start, delta);
    if (Math.abs(shift) < 1e-9) {
      return;
    }
    const nextRange: PianoRollRange = { start: range.start + shift, end: range.end + shift };
    const copiedIds: string[] = [];
    commitEntries((entries) => {
      const inRange = (entry: RhythmAttackEntry) =>
        entry.startQuarters >= range.start - 1e-6 && entry.startQuarters < range.end - 1e-6;
      if (options?.copy) {
        const copies = entries.filter(inRange).map((entry) => {
          const id = newNoteItemId(dataBlock.id);
          copiedIds.push(id);
          return { ...entry, id, startQuarters: Math.max(0, entry.startQuarters + shift) };
        });
        return [...entries, ...copies];
      }
      return entries.map((entry) =>
        inRange(entry)
          ? { ...entry, startQuarters: Math.max(0, entry.startQuarters + shift) }
          : entry
      );
    });
    setSelectedRange(nextRange);
    if (options?.copy && copiedIds.length > 0) {
      setSelectedIds(copiedIds);
    }
  }

  function handleRamp(ramp: VelocityRamp, values: Record<string, number>) {
    setActiveRamp(ramp);
    handleSetVelocities(values);
  }

  function handleConvertToNotes() {
    const createdName = `${dataBlock.name} (Notes)`;
    const notesBlock = rhythmBlockToNotesBlock(dataBlock, fallbackPulse, settingsMeter, {
      id: `${dataBlock.id}:notes:${Date.now().toString(36)}`,
      name: createdName,
      createdAt: new Date().toISOString(),
      subdivision: settingsSubdivision,
    });
    addDataBlock(notesBlock);
    setNotice(`Created Notes block "${createdName}" on the desk.`);
  }

  const onLaneCollapsedChange = useCallback(
    (velocityLaneCollapsed: boolean) => updatePreferences({ velocityLaneCollapsed }),
    [updatePreferences]
  );
  const onLaneHeightChange = useCallback(
    (laneHeight: number | null) => updatePreferences({ laneHeight }),
    [updatePreferences]
  );

  const parsedMeter = useMemo(() => parseMeter(settingsMeter), [settingsMeter]);
  const gridGuide = useMemo(
    () =>
      activeRatioGrid
        ? `Ratio ${activeRatioGrid.label}`
        : gridOption.quarters !== null
          ? gridOption.guide
          : formatGridLevel(gridLevel(parsedMeter, undefined, view.pixelsPerQuarter)),
    [activeRatioGrid, parsedMeter, gridOption, view.pixelsPerQuarter]
  );
  const fluidNavigationOption = useMemo(
    () => ({ invertZoomDrag: preferences.invertZoomDrag }),
    [preferences.invertZoomDrag]
  );
  const { playheadSource, isPlaying, onSeek } = useEditorPlayhead(
    dataBlock.id,
    rolled.durationQuarters
  );

  const populatedLaneIds = new Set(rolled.entries.map((entry) => entry.rowId));
  const hasEmptyLane = rolled.voices.some((voice) => !populatedLaneIds.has(voice.id));

  return (
    <div className={classes.editor} data-note-editor-scope="">
      <RhythmRollHeader
        name={dataBlock.name}
        entryCount={rolled.entries.length}
        laneCount={rolled.voices.length}
        hasEmptyLane={hasEmptyLane}
        notice={notice}
        tool={tool}
        activeRatioGridLabel={activeRatioGrid?.label ?? null}
        ratioGridScope={preferences.ratioGridScope}
        gridOption={gridOption}
        customRatioText={customRatioText}
        onAddLane={handleAddLane}
        onRemoveEmptyLane={handleRemoveEmptyLane}
        onConvertToNotes={handleConvertToNotes}
        onToolChange={handleToolChange}
        onCustomRatioTextChange={setCustomRatioText}
        onUpdatePreferences={updatePreferences}
      />
      <div className={classes.work}>
        <PianoRoll
          ariaLabel="Rhythm block roll"
          fill
          detachedScroll
          velocityFill
          ghostDrag
          toolCursors
          wheelZoom
          fluidNavigation={fluidNavigationOption}
          timeZoomRange={NOTE_EDITOR_TIME_ZOOM}
          pitchZoomRange={{ min: 16, max: 64 }}
          rows={rolled.rows}
          gridUnit={gridUnit}
          gridGuide={gridGuide}
          snapQuarters={effectiveSnapQuarters}
          snapSteps={ratioGrid?.snapSteps ?? [gridUnit ?? autoGridSpacing]}
          entryVelocity={preferences.entryVelocity ?? DEFAULT_RHYTHM_VELOCITY}
          onEntryVelocityChange={(velocity) => updatePreferences({ entryVelocity: velocity })}
          playheadSource={playheadSource}
          isPlaying={isPlaying}
          onSeek={onSeek}
          notes={rolled.notes}
          duration={rolled.durationQuarters}
          endMarker={endMarker}
          loopBand={loopBand}
          onLoopChange={onLoopChange}
          gridLines={gridLines}
          view={view}
          onViewChange={setView}
          selectedIds={selectedIds}
          onSelectionChange={handleSelectionChange}
          onMarqueeRange={handleMarqueeRange}
          onMoveTimeRange={handleMoveTimeRange}
          selectedRange={selectedRange}
          tools={RHYTHM_TOOLS}
          activeTool={tool}
          onToolChange={handleToolChange}
          onAddNote={handleAddNote}
          onPaintNotes={handlePaintNotes}
          onSplitNote={handleSplitNote}
          onMoveNotes={handleMoveNotes}
          onResizeNotes={handleResizeNotes}
          onResizeNotesStart={handleResizeNotesStart}
          onDeleteNotes={handleDeleteNotes}
          lane={(metrics) =>
            preferences.velocityLaneCollapsed ? null : (
              <VelocityLane
                notes={rolled.notes}
                pixelsPerQuarter={view.pixelsPerQuarter}
                scrollLeft={view.scrollLeft}
                duration={rolled.durationQuarters}
                selectedIds={selectedIds}
                selectedRange={selectedRange}
                onCollapsedChange={onLaneCollapsedChange}
                onVelocityChange={handleVelocityChange}
                tool={tool}
                onSelectionChange={handleSelectionChange}
                onMarqueeRange={handleMarqueeRange}
                onMoveTimeRange={handleMoveTimeRange}
                onSetVelocities={handleSetVelocities}
                ramp={activeRamp}
                onRamp={handleRamp}
                onRampStart={() => setActiveRamp(null)}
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
        />
      </div>
    </div>
  );
}

interface RhythmRollHeaderProps {
  name: string;
  entryCount: number;
  laneCount: number;
  hasEmptyLane: boolean;
  notice: string | null;
  tool: string;
  activeRatioGridLabel: string | null;
  ratioGridScope: 'bar' | 'beat';
  gridOption: (typeof GRID_OPTIONS)[number];
  customRatioText: string;
  onAddLane: () => void;
  onRemoveEmptyLane: () => void;
  onConvertToNotes: () => void;
  onToolChange: (id: string) => void;
  onCustomRatioTextChange: (text: string) => void;
  onUpdatePreferences: ReturnType<typeof useNoteEditorPreferences>[1];
}

const RhythmRollHeader = memo(function RhythmRollHeader({
  name,
  entryCount,
  laneCount,
  hasEmptyLane,
  notice,
  tool,
  activeRatioGridLabel,
  ratioGridScope,
  gridOption,
  customRatioText,
  onAddLane,
  onRemoveEmptyLane,
  onConvertToNotes,
  onToolChange,
  onCustomRatioTextChange,
  onUpdatePreferences,
}: RhythmRollHeaderProps) {
  const canAddLane = laneCount < MAX_RHYTHM_VOICE_COUNT;
  const canRemoveLane = laneCount > 1 && hasEmptyLane;
  const removeLaneTitle =
    laneCount <= 1
      ? 'Keep at least one lane.'
      : hasEmptyLane
        ? 'Remove the last empty lane'
        : 'Clear hits from a lane before removing it.';

  return (
    <div className={classes.header}>
      <div className={classes.title}>
        <Title order={2} size="md">
          {name}
        </Title>
        <span className={classes.count}>{entryCount} hits</span>
      </div>
      <Text className={classes.notice} c="dimmed" aria-live="polite">
        {notice ?? 'Multi-lane rhythm composer (composited stream, plays on C4).'}
      </Text>
      <div className={classes.controls}>
        <Button
          variant="default"
          disabled={!canAddLane}
          title={canAddLane ? 'Add a rhythm lane' : 'Maximum 16 rhythm lanes.'}
          onClick={onAddLane}
        >
          + Lane
        </Button>
        <Button
          variant="default"
          disabled={!canRemoveLane}
          title={removeLaneTitle}
          onClick={onRemoveEmptyLane}
        >
          - Lane
        </Button>
        <Button variant="default" onClick={onConvertToNotes}>
          Convert to Notes
        </Button>
        <Menu position="bottom-end" withinPortal>
          <Menu.Target>
            <Button variant="default">
              Tool: {RHYTHM_TOOLS.find((entry) => entry.id === tool)?.label}
            </Button>
          </Menu.Target>
          <Menu.Dropdown>
            {RHYTHM_TOOLS.map((entry) => (
              <Menu.Item
                key={entry.id}
                leftSection={entry.id === tool ? '✓' : undefined}
                rightSection={entry.shortcut}
                onClick={() => onToolChange(entry.id)}
              >
                {entry.label}
              </Menu.Item>
            ))}
          </Menu.Dropdown>
        </Menu>
        <Menu position="bottom-end" withinPortal>
          <Menu.Target>
            <Button variant="default">
              Grid:{' '}
              {activeRatioGridLabel
                ? `${activeRatioGridLabel} (${ratioGridScope})`
                : gridOption.label}
            </Button>
          </Menu.Target>
          <Menu.Dropdown>
            {GRID_OPTIONS.map((option, index) => (
              <Fragment key={option.id}>
                {(index === 1 || option.id === '1/2T') && <Menu.Divider />}
                <Menu.Item
                  leftSection={
                    !activeRatioGridLabel && option.id === gridOption.id ? '✓' : undefined
                  }
                  onClick={() => onUpdatePreferences({ grid: option.id, ratioGrid: null })}
                >
                  {option.label}
                </Menu.Item>
              </Fragment>
            ))}
            <Menu.Divider />
            <Menu.Label>Polyrhythm ratio</Menu.Label>
            {RATIO_GRID_PRESETS.map((preset) => (
              <Menu.Item
                key={preset.label}
                leftSection={activeRatioGridLabel === preset.label ? '✓' : undefined}
                onClick={() => {
                  onCustomRatioTextChange(preset.label);
                  onUpdatePreferences({ ratioGrid: preset.label });
                }}
              >
                Ratio {preset.label}
              </Menu.Item>
            ))}
            <Menu.Item
              closeMenuOnClick={false}
              onClick={() =>
                onUpdatePreferences({
                  ratioGridScope: ratioGridScope === 'bar' ? 'beat' : 'bar',
                })
              }
            >
              Ratio scope: {ratioGridScope === 'bar' ? 'Per bar' : 'Per beat'}
            </Menu.Item>
            <div
              className={classes.ratioForm}
              role="presentation"
              onClick={(event) => event.stopPropagation()}
              onKeyDown={(event) => event.stopPropagation()}
            >
              <input
                type="text"
                className={classes.ratioInput}
                aria-label="Custom ratio grid"
                placeholder="P:Q (e.g. 7:4)"
                value={customRatioText}
                onChange={(event) => onCustomRatioTextChange(event.currentTarget.value)}
              />
              <Button
                size="xs"
                variant="default"
                disabled={parseRatioGrid(customRatioText) === null}
                onClick={() => {
                  const parsed = parseRatioGrid(customRatioText);
                  if (parsed) {
                    onUpdatePreferences({ ratioGrid: parsed.label });
                  }
                }}
              >
                Apply
              </Button>
            </div>
          </Menu.Dropdown>
        </Menu>
      </div>
    </div>
  );
});

/** Editor for `rhythm` data-blocks; binds a private session when mounted outside `WorkbenchSessions`. */
export function RhythmRollEditor({ dataBlock }: DataBlockEditorProps) {
  const sharedSession = useOptionalDataBlockEditorSession();
  const body = <RhythmRollEditorBody key={dataBlock.id} dataBlock={dataBlock} />;
  return sharedSession ? (
    body
  ) : (
    <DataBlockEditorSessionProvider>{body}</DataBlockEditorSessionProvider>
  );
}

function ratioGridUnit(ratioText: string | null, optionQuarters: number | undefined) {
  return parseRatioGrid(ratioText) ? undefined : optionQuarters;
}

registerDataBlockEditor(RHYTHM_EDITOR_ID, RhythmRollEditor);
