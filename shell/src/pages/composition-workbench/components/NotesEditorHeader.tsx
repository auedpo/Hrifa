import { Fragment, memo } from 'react';
import { Menu, Text, Title, VisuallyHidden } from '@mantine/core';
import {
  NOTATION_ROOTS,
  NOTATION_SYSTEMS,
  type NotationId,
  type NotationRoot,
} from '../../../lib/pitch-output/notation';
import { Button } from '../../../ui';
import { PITCH_SET_TYPE_ID } from '../dataBlocks/types/pitchSet';
import { useDeskSelector, type DeskSnapshot } from '../desk';
import { GRID_OPTIONS, useNoteEditorPreferences } from '../noteEditorPreferences';
import { MAX_RHYTHM_VOICE_COUNT, RATIO_GRID_PRESETS, parseRatioGrid } from '../rhythmRollModel';
import type { LabActiveFieldSnapshot } from '../tuningRows';
import { baseTools, pitchTools } from './notesEditorController';
import classes from './NotesEditor.module.css';

type DeskBlocks = DeskSnapshot['dataBlocks'];

const sameBlocks = (a: DeskBlocks, b: DeskBlocks) =>
  a.length === b.length && a.every((block, index) => block === b[index]);

/**
 * The "Desk Pitch sets" rows. Mounted only while the tuning menu is open, so the desk list is read
 * (and this redraws) only then: a closed header never follows a desk change.
 */
function DeskPitchSetItems({
  checkedId,
  onPick,
}: {
  checkedId: string | null;
  onPick(id: string): void;
}) {
  const pitchSetBlocks = useDeskSelector(
    (snapshot) => snapshot.dataBlocks.filter((block) => block.typeId === PITCH_SET_TYPE_ID),
    sameBlocks
  );
  if (pitchSetBlocks.length === 0) {
    return <Menu.Item disabled>No Pitch set blocks on desk</Menu.Item>;
  }
  return (
    <>
      {pitchSetBlocks.map((block) => (
        <Menu.Item
          key={block.id}
          leftSection={checkedId === block.id ? '✓' : undefined}
          onClick={() => onPick(block.id)}
        >
          {block.name}
        </Menu.Item>
      ))}
    </>
  );
}

export interface NotesEditorHeaderProps {
  name: string;
  itemCount: number;
  announcement: string;
  notice: string;
  isRhythmMode: boolean;
  rhythmVoiceCount: number;
  tuningSummary: string;
  tuningEffectiveFolded: boolean;
  hasTuningRows: boolean;
  edo: number;
  projectNotation: NotationId;
  projectNotationRoot: NotationRoot;
  preferences: ReturnType<typeof useNoteEditorPreferences>[0];
  labField: LabActiveFieldSnapshot | null;
  selectedDeskPitchSetId: string | null;
  activeRatioGridLabel: string | null;
  gridOption: (typeof GRID_OPTIONS)[number];
  customRatioText: string;
  tool: string;
  onModeChange: (mode: 'pitch' | 'rhythm') => void;
  onAddRhythmVoice: () => void;
  onRefreshLabField: () => void;
  onCustomRatioTextChange: (text: string) => void;
  onUpdatePreferences: ReturnType<typeof useNoteEditorPreferences>[1];
  onToolChange: (id: string) => void;
}

export const NotesEditorHeader = memo(function NotesEditorHeader({
  name,
  itemCount,
  announcement,
  notice,
  isRhythmMode,
  rhythmVoiceCount,
  tuningSummary,
  tuningEffectiveFolded,
  hasTuningRows,
  edo,
  projectNotation,
  projectNotationRoot,
  preferences,
  labField,
  selectedDeskPitchSetId,
  activeRatioGridLabel,
  gridOption,
  customRatioText,
  tool,
  onModeChange,
  onAddRhythmVoice,
  onRefreshLabField,
  onCustomRatioTextChange,
  onUpdatePreferences,
  onToolChange,
}: NotesEditorHeaderProps) {
  return (
    <div className={classes.header}>
      <div className={classes.title}>
        <Title order={2} size="md">
          {name}
        </Title>
        <span className={classes.count}>{itemCount} notes</span>
      </div>
      <VisuallyHidden role="status" aria-live="polite" data-testid="note-announcement">
        {announcement}
      </VisuallyHidden>
      <Text className={classes.notice} c="dimmed" aria-live="polite">
        {notice}
      </Text>
      <div className={classes.controls}>
        <div className={classes.segmented} role="group" aria-label="Editor mode">
          <button
            type="button"
            className={classes.segmentedButton}
            aria-pressed={!isRhythmMode}
            onClick={() => onModeChange('pitch')}
          >
            Pitch
          </button>
          <button
            type="button"
            className={classes.segmentedButton}
            aria-pressed={isRhythmMode}
            onClick={() => onModeChange('rhythm')}
          >
            Rhythm
          </button>
        </div>
        {isRhythmMode ? (
          <Button
            variant="default"
            disabled={rhythmVoiceCount >= MAX_RHYTHM_VOICE_COUNT}
            onClick={onAddRhythmVoice}
          >
            + Voice
          </Button>
        ) : (
          <>
            <Menu position="bottom-end" withinPortal>
              <Menu.Target>
                <Button variant="default">Rows: {tuningSummary}</Button>
              </Menu.Target>
              <Menu.Dropdown>
                <Menu.Item
                  leftSection={preferences.tuningRowSource === '12-edo' ? '✓' : undefined}
                  onClick={() => onUpdatePreferences({ tuningRowSource: '12-edo' })}
                >
                  12-EDO (default)
                </Menu.Item>
                <Menu.Item
                  leftSection={preferences.tuningRowSource === 'project-edo' ? '✓' : undefined}
                  onClick={() => onUpdatePreferences({ tuningRowSource: 'project-edo' })}
                >
                  Project EDO ({edo}-EDO)
                </Menu.Item>
                <Menu.Item
                  leftSection={preferences.tuningRowSource === 'lab-field' ? '✓' : undefined}
                  rightSection={labField ? labField.tabName : undefined}
                  onClick={() => {
                    onRefreshLabField();
                    onUpdatePreferences({ tuningRowSource: 'lab-field' });
                  }}
                >
                  Lab Active Field
                </Menu.Item>
                <Menu.Divider />
                <Menu.Label>Desk Pitch sets</Menu.Label>
                <DeskPitchSetItems
                  checkedId={
                    preferences.tuningRowSource === 'desk-pitch-set' ? selectedDeskPitchSetId : null
                  }
                  onPick={(id) =>
                    onUpdatePreferences({
                      tuningRowSource: 'desk-pitch-set',
                      tuningDeskBlockId: id,
                    })
                  }
                />
              </Menu.Dropdown>
            </Menu>
            {hasTuningRows && (
              <div className={classes.segmented} role="group" aria-label="Tuning row scope">
                <button
                  type="button"
                  className={classes.segmentedButton}
                  aria-pressed={!tuningEffectiveFolded}
                  onClick={() => onUpdatePreferences({ tuningFolded: false })}
                >
                  Full
                </button>
                <button
                  type="button"
                  className={classes.segmentedButton}
                  aria-pressed={tuningEffectiveFolded}
                  onClick={() => onUpdatePreferences({ tuningFolded: true })}
                >
                  Folded
                </button>
              </div>
            )}
          </>
        )}
        <Menu position="bottom-end" withinPortal>
          <Menu.Target>
            <Button variant="default">
              Tool:{' '}
              {(isRhythmMode ? baseTools : pitchTools).find((entry) => entry.id === tool)?.label}
            </Button>
          </Menu.Target>
          <Menu.Dropdown>
            {(isRhythmMode ? baseTools : pitchTools).map((entry) => (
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
                ? `${activeRatioGridLabel} (${preferences.ratioGridScope})`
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
                  ratioGridScope: preferences.ratioGridScope === 'bar' ? 'beat' : 'bar',
                })
              }
            >
              Ratio scope: {preferences.ratioGridScope === 'bar' ? 'Per bar' : 'Per beat'}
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
        <Menu position="bottom-end" withinPortal>
          <Menu.Target>
            <Button variant="default">View</Button>
          </Menu.Target>
          <Menu.Dropdown>
            <Menu.Item
              leftSection={preferences.invertZoomDrag ? '✓' : undefined}
              onClick={() => onUpdatePreferences({ invertZoomDrag: !preferences.invertZoomDrag })}
            >
              Invert zoom drag
            </Menu.Item>
            <Menu.Item
              leftSection={preferences.unfoldedRatioLabels ? '✓' : undefined}
              onClick={() =>
                onUpdatePreferences({ unfoldedRatioLabels: !preferences.unfoldedRatioLabels })
              }
            >
              Unfolded ratio labels
            </Menu.Item>
            <Menu.Divider />
            <Menu.Label>Notation</Menu.Label>
            <Menu.Item
              leftSection={preferences.notationOverride === null ? '✓' : undefined}
              onClick={() => onUpdatePreferences({ notationOverride: null })}
            >
              Follow project (
              {NOTATION_SYSTEMS.find((s) => s.id === projectNotation)?.label ?? 'Default'})
            </Menu.Item>
            {NOTATION_SYSTEMS.map((sys) => (
              <Menu.Item
                key={sys.id}
                leftSection={preferences.notationOverride === sys.id ? '✓' : undefined}
                onClick={() => onUpdatePreferences({ notationOverride: sys.id })}
              >
                {sys.label}
              </Menu.Item>
            ))}
            <Menu.Divider />
            <Menu.Label>1/1 root</Menu.Label>
            <Menu.Item
              leftSection={preferences.notationRootOverride === null ? '✓' : undefined}
              onClick={() => onUpdatePreferences({ notationRootOverride: null })}
            >
              Follow project ({projectNotationRoot})
            </Menu.Item>
            {NOTATION_ROOTS.map((root) => (
              <Menu.Item
                key={root}
                leftSection={preferences.notationRootOverride === root ? '✓' : undefined}
                onClick={() => onUpdatePreferences({ notationRootOverride: root })}
              >
                {root}
              </Menu.Item>
            ))}
          </Menu.Dropdown>
        </Menu>
      </div>
    </div>
  );
});
